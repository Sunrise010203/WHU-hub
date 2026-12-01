import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download } from 'lucide-react';
import type { MeResponse, ReleaseManagementSnapshot, Repository, RepositoryRelease } from '../shared/contracts';
import type { ReleaseAsset, ReleaseAssetDeleteManagement, ReleaseAssetDeleteResult, ReleaseAssetDirectory, ReleaseAssetRenameManagement, ReleaseAssetUploadManagement, ReleaseAssetUploadResult } from '../shared/release-assets';
import { releaseObservation } from '../shared/management';
import { API, ApiFailure, request } from './api';
import { usePrivateRead } from './admin-reads';
import { assetDirectory, assetLimit, assetSnapshot, downloadReleaseAsset, encodeReleaseUpload, managementSnapshot, releaseRevision, uploadSnapshot, validAsset, validAssetName, validRelease } from './release-client';
import { useWorkflowLeaveGuard, useWorkflowWrite, WorkflowRecovery, type WorkflowTarget } from './workflow-write';
import './release-operations.css';

type AssetAction = { kind: 'rename' | 'delete-asset'; asset: ReleaseAsset };
type Action = AssetAction | { kind: 'upload' | 'edit-release' | 'delete-release' };
type Operation = Action['kind'];
type Plan =
  | { kind: 'upload'; data: ReleaseAssetUploadManagement }
  | { kind: 'rename' | 'delete-asset'; data: ReleaseAssetRenameManagement }
  | { kind: 'edit-release' | 'delete-release'; data: ReleaseManagementSnapshot };
type ReleaseDelete = { deleted: true; releaseId: number; nonAtomic: true; assetsDeleted: true };
const labels: Record<Operation, string> = { upload: '上传附件', rename: '重命名附件', 'delete-asset': '删除附件', 'edit-release': '编辑版本说明', 'delete-release': '删除版本' };
const fetchFresh = <T,>(path: string, signal?: AbortSignal) => request<T>(API + path, signal, { cache: 'no-store' });
export const releaseManagementScope = (id: number) => 'release-management-' + id;
const bytes = (value: string) => new TextEncoder().encode(value).length;
const sizeLabel = (size: number) => size < 1024 ? size + ' B' : (size / 1024).toFixed(1) + ' KiB';
const failureText = (e: unknown) => e instanceof Error ? e.message : '操作暂时无法完成。';
const textValid = (name: string, body: string) => !!name && bytes(name) <= 256 && bytes(body) <= 32768 &&
  !/[\x00-\x1f\x7f-\x9f\uD800-\uDFFF]/u.test(name) && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\uD800-\uDFFF]/u.test(body);

export default function ReleaseOperations({ me, repo, release, edited, children }: {
  me: MeResponse; repo: Repository; release: RepositoryRelease; edited: (value: RepositoryRelease) => void; children: ReactNode;
}) {
  const root = '/repos/' + repo.id + '/releases/' + release.id, assetsPath = root + '/assets';
  const directory = usePrivateRead<ReleaseAssetDirectory>(me, assetsPath, assetDirectory);
  const write = useWorkflowWrite(me, repo.id, releaseManagementScope(release.id), '版本管理');
  const navigate = useNavigate();
  const [action, setAction] = useState<Action>();
  const [plan, setPlan] = useState<Plan>();
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [prerelease, setPrerelease] = useState(false);
  const [file, setFile] = useState<File>();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [downloadId, setDownloadId] = useState<number>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const reading = useRef<AbortController | null>(null);
  const downloading = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const committing = useRef(false);
  const prepared = useRef(false);
  const writable = repo.permissions.write && !repo.archived;
  const writing = busy || write.busy;
  const locked = writing || !!write.pending;
  useEffect(() => { alive.current = true; return () => {
    alive.current = false; reading.current?.abort(); downloading.current?.abort();
  }; }, []);
  const source = plan?.kind === 'edit-release' ? plan.data.release : null;
  const dirty = !!action && (!!file || (action.kind === 'rename' && name !== ('asset' in action ? action.asset.name : '')) ||
    (action.kind === 'edit-release' && !!source && (name !== source.name || body !== source.body || prerelease !== source.prerelease)));
  useWorkflowLeaveGuard(dirty, writing);

  function resetAction() {
    prepared.current = false;
    setPlan(undefined); setAction(undefined); setFile(undefined); setConfirm(false); setError(''); write.clearError();
  }

  async function prepare(next: Action, keepInput = false) {
    if (!writable || locked || committing.current || reading.current) return;
    const controller = new AbortController();
    reading.current = controller;
    setAction(next); setPlan(undefined); setConfirm(false); setError(''); setNotice(''); write.clearError(); setBusy(true);
    if (!keepInput) { setFile(undefined); setName(''); setBody(''); setPrerelease(false); }
    try {
      if (next.kind === 'upload') {
        const data = uploadSnapshot(await fetchFresh<ReleaseAssetUploadManagement>(assetsPath + '/upload/manage', controller.signal));
        if (alive.current) setPlan({ kind: next.kind, data });
      } else if ('asset' in next) {
        const path = assetsPath + '/' + next.asset.id + (next.kind === 'rename' ? '/rename/manage' : '/delete/manage');
        const data = await fetchFresh<ReleaseAssetDeleteManagement>(path, controller.signal);
        if (!assetSnapshot(data, next.asset.id) || next.kind === 'delete-asset' && data.irreversible !== true) throw Error('无法核对该附件。');
        if (alive.current) {
          setPlan({ kind: next.kind, data });
          if (!keepInput) setName(data.asset.name);
        }
      } else {
        const data = await fetchFresh<ReleaseManagementSnapshot>(root + '/management', controller.signal);
        if (!managementSnapshot(data, release.id) || data.release.tag.name !== release.tag.name) throw Error('无法核对该版本的管理快照。');
        if (alive.current) {
          setPlan({ kind: next.kind, data });
          if (!keepInput) { setName(data.release.name); setBody(data.release.body); setPrerelease(data.release.prerelease); }
        }
      }
      prepared.current = true;
    } catch (e) { if (alive.current) setError(failureText(e)); }
    finally { reading.current = null; if (alive.current) setBusy(false); }
  }

  async function download(asset: ReleaseAsset) {
    if (downloading.current || asset.size > assetLimit) return;
    const controller = new AbortController();
    downloading.current = controller; setDownloadId(asset.id); setError('');
    try { await downloadReleaseAsset(assetsPath, asset, controller.signal); }
    catch (e) { if (alive.current && !controller.signal.aborted) setError(failureText(e)); }
    finally { downloading.current = null; if (alive.current) setDownloadId(undefined); }
  }

  const valid = plan?.kind === 'upload' ? !!file && file.size <= plan.data.maxBytes && validAssetName(name) && plan.data.items.length < 100 && !plan.data.items.some(item => item.name === name) :
    plan?.kind === 'rename' ? validAssetName(name) && name !== plan.data.asset.name :
      plan?.kind === 'edit-release' ? textValid(name.trim(), body) : !!plan;

  async function commit() {
    if (!writable || locked || committing.current || !confirm || !valid || !plan) return;
    committing.current = true; setBusy(true); setError('');
    const base = { expectedRevision: plan.data.revision, confirm: true, nonAtomic: true };
    const target: WorkflowTarget = { operation: plan.kind, number: release.id, reference: release.tag.name };
    let succeeded = false;
    try {
      switch (plan.kind) {
        case 'upload': {
          const selected = file!;
          const { contentBase64, sha256 } = await encodeReleaseUpload(selected);
          if (!alive.current) return;
          const result = await write.run<ReleaseAssetUploadResult>(assetsPath + '/upload', { ...base, name, contentBase64 }, { ...target, name, assetSize: selected.size },
            value => value?.nonAtomic === true && validAsset(value.asset) && value.asset.name === name && value.asset.size === selected.size &&
              value.sha256 === sha256 && releaseRevision(value.revision) && !plan.data.items.some(item => item.id === value.asset.id));
          succeeded = !!result;
          break;
        }
        case 'rename': {
          const previous = plan.data.asset;
          succeeded = !!await write.run<ReleaseAssetRenameManagement>(assetsPath + '/' + previous.id + '/rename', { ...base, name }, { ...target, assetId: previous.id, name },
            value => assetSnapshot(value, previous.id) && value.asset.name === name && value.asset.size === previous.size && value.asset.createdAt === previous.createdAt);
          break;
        }
        case 'delete-asset': {
          const asset = plan.data.asset;
          succeeded = !!await write.run<ReleaseAssetDeleteResult>(assetsPath + '/' + asset.id + '/delete', { ...base, irreversible: true }, { ...target, assetId: asset.id, name: asset.name },
            value => value?.deleted === true && value.irreversible === true && value.nonAtomic === true && value.releaseId === release.id && value.assetId === asset.id);
          break;
        }
        case 'edit-release': {
          const changed = { name: name.trim(), body, prerelease };
          const value = await write.run<ReleaseManagementSnapshot>(root, { ...base, ...changed }, { ...target, name: changed.name },
            result => managementSnapshot(result, release.id) && result.assetCount === plan.data.assetCount &&
              releaseObservation(result.release) === releaseObservation({ ...plan.data.release, ...changed }), 'PATCH');
          if (value && alive.current) edited(value.release);
          succeeded = !!value;
          break;
        }
        case 'delete-release': {
          succeeded = !!await write.run<ReleaseDelete>(root + '/delete', { ...base, confirmDeleteAssets: true }, { ...target, name: plan.data.release.name },
            value => value?.deleted === true && value.assetsDeleted === true && value.nonAtomic === true && value.releaseId === release.id);
          if (succeeded && alive.current) navigate('/repo/' + repo.id + '/releases' + (release.draft ? '?view=drafts' : ''), { replace: true });
          break;
        }
      }
      if (alive.current && succeeded) {
        resetAction(); setNotice(labels[plan.kind] + '已完成。'); directory.refresh();
      } else if (alive.current) { setPlan(undefined); setConfirm(false); }
    } catch (e) { if (alive.current) { setError(failureText(e)); setConfirm(false); } }
    finally { committing.current = false; if (alive.current) setBusy(false); }
  }

  async function recover(target: WorkflowTarget) {
    if (target.number !== release.id || target.reference !== release.tag.name) throw Error('原版本记录无法匹配。');
    if (target.operation === 'edit-release' || target.operation === 'delete-release') {
      try {
        const value = await fetchFresh<RepositoryRelease>(root);
        if (!validRelease(value) || value.id !== release.id || value.tag.name !== target.reference) throw Error('无法匹配原版本。');
        edited(value);
        return '已读取版本 #' + value.id + '，当前名称为“' + value.name + '”。可在本页核对完整说明。';
      } catch (e) {
        if (target.operation !== 'delete-release' || !(e instanceof ApiFailure) || e.status !== 404) throw e;
        const currentRepo = await fetchFresh<Repository>('/repos/' + repo.id);
        if (currentRepo.id !== repo.id || !currentRepo.permissions?.write) throw Error('当前权限不足，无法核对删除。');
        return '当前账号可访问该仓库，原版本详情返回 404。请结合版本列表核对。';
      }
    }
    const data = assetDirectory(await fetchFresh<ReleaseAssetDirectory>(assetsPath));
    const item = target.operation === 'upload' ? data.items.find(item => item.name === target.name && item.size === target.assetSize) :
      data.items.find(item => item.id === target.assetId);
    directory.refresh();
    return item ? '当前目录可见附件 #' + item.id + '“' + item.name + '”，大小 ' + sizeLabel(item.size) + '。请核对该附件。' : '当前目录无法找到对应附件。可在列表再次核对。';
  }

  return <div className="release-operations">
    <WorkflowRecovery noun="版本管理" write={write} read={recover} after={resetAction} />
    {write.error && <p role="alert" className="inline-error">{write.error}</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
    {notice && <p role="status" className="collab-notice">{notice}</p>}
    <section className="release-asset-panel" aria-label="版本附件">
      <div className="collab-toolbar"><h3>版本附件</h3>{directory.data && <div className="collab-actions">
        <button type="button" className="button secondary small" onClick={directory.refresh}>刷新附件</button>
        {writable && <button type="button" className="button primary small" disabled={!!action || locked} onClick={() => void prepare({ kind: 'upload' })}>上传附件</button>}
      </div>}</div>
      {directory.loading ? <p role="status">正在读取附件目录…</p> : directory.error ?
        <p className="muted">{failureText(directory.error)} <button type="button" className="text-link" onClick={directory.refresh}>重新读取附件</button></p> :
        directory.data?.items.length ? <ul className="release-asset-list">{directory.data.items.map(asset => <li key={asset.id}>
          <div><strong>{asset.name}</strong><small>{sizeLabel(asset.size)}{asset.size > assetLimit ? ' · 超出 1 MiB 下载上限' : ''}</small></div>
          <div className="collab-actions">
            <button type="button" className="button secondary small" aria-label={'下载 ' + asset.name} disabled={downloadId !== undefined || asset.size > assetLimit}
              onClick={() => void download(asset)}><Download size={14} aria-hidden="true" />{downloadId === asset.id ? '正在核对…' : '下载'}</button>
            {writable && <><button type="button" className="text-link" aria-label={'重命名 ' + asset.name} disabled={!!action || locked} onClick={() => void prepare({ kind: 'rename', asset })}>重命名</button>
              <button type="button" className="text-link" aria-label={'删除 ' + asset.name} disabled={!!action || locked} onClick={() => void prepare({ kind: 'delete-asset', asset })}>删除</button></>}
          </div>
        </li>)}</ul> : <p className="muted">此版本没有附件。</p>}
    </section>
    {writable && <div className="collab-actions release-operation-buttons">
      <button type="button" className="button secondary" disabled={!!action || locked} onClick={() => void prepare({ kind: 'edit-release' })}>编辑版本说明</button>
      <button type="button" className="text-link" disabled={!!action || locked} onClick={() => void prepare({ kind: 'delete-release' })}>删除版本</button>
    </div>}
    {action && writable && !write.pending && <section className="release-operation-editor" aria-label={labels[action.kind] + '确认'}>
      <div className="collab-toolbar"><h3>{labels[action.kind]}</h3><button type="button" className="text-link" disabled={writing} onClick={resetAction}>取消操作</button></div>
      {writing && !plan && <p role="status">正在核对当前记录…</p>}
      {!plan && !writing && <button type="button" className="button secondary" onClick={() => void prepare(action, prepared.current)}>重新核对操作</button>}
      {plan && <fieldset className="collab-form admin-fieldset" disabled={writing}>
        {plan.kind === 'upload' && <>
          <label>选择附件<input type="file" onChange={event => { const selected = event.target.files?.[0]; setFile(selected); setName(selected?.name ?? ''); setConfirm(false); }} /></label>
          <p className="muted">每次上传一个文件，最多 1 MiB。</p>
        </>}
        {plan.kind === 'rename' && <p>当前文件名 <strong>{plan.data.asset.name}</strong></p>}
        {(plan.kind === 'upload' || plan.kind === 'rename' || plan.kind === 'edit-release') &&
          <label>{plan.kind === 'edit-release' ? '版本名称' : '附件名称'}<input value={name} onChange={event => { setName(event.target.value); setConfirm(false); }} /></label>}
        {plan.kind === 'edit-release' && <>
          <p className="muted">当前版本 <strong>{plan.data.release.name || plan.data.release.tag.name}</strong> · <code>{plan.data.release.tag.name}</code></p>
          <label>版本说明<textarea rows={6} value={body} onChange={event => { setBody(event.target.value); setConfirm(false); }} /></label>
          <label className="workflow-confirm"><input type="checkbox" checked={prerelease} onChange={event => { setPrerelease(event.target.checked); setConfirm(false); }} />标记为预发布</label>
        </>}
        {plan.kind === 'delete-asset' && <p>将永久删除 <strong>{plan.data.asset.name}</strong>（{sizeLabel(plan.data.asset.size)}）。</p>}
        {plan.kind === 'delete-release' && <p>将永久删除版本 <strong>{plan.data.release.name || plan.data.release.tag.name}</strong> 和全部附件（当前 {plan.data.assetCount} 个）。Git 标签会保留。</p>}
        {!valid && <p className="muted">{plan.kind === 'upload' ? '请选择符合大小限制的文件。名称必须有效，且当前目录中没有同名附件。' :
          plan.kind === 'rename' ? '请填写有效的新名称，最多 255 字节。' : '版本名称最多 256 字节，说明最多 32 KiB。'}</p>}
        <label className="workflow-confirm"><input type="checkbox" checked={confirm} disabled={!valid} onChange={event => setConfirm(event.target.checked)} />
          {plan.kind === 'delete-release' ? '我确认永久删除版本及全部附件' : plan.kind === 'delete-asset' ? '我确认永久删除此附件' : '我已核对本次修改'}</label>
        <button type="button" className="button primary" disabled={!confirm || !valid} onClick={() => void commit()}>{writing ? '正在处理…' : '确认' + labels[plan.kind]}</button>
      </fieldset>}
    </section>}
    {!action && !write.pending && children}
  </div>;
}
