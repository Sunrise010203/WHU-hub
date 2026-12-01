import { useState, type FormEvent } from 'react';
import type { AccountKey, AccountKeyKind } from '../shared/account';
import type { MeResponse, PageResult } from '../shared/contracts';
import { accountRoot, findAccountItem, isRevision, useAccountRead, validAccountPage } from './account-reads';
import { AccountPagination, AccountReadFeedback } from './AccountReadFeedback';
import { useWorkflowLeaveGuard, useWorkflowWrite, WorkflowRecovery } from './workflow-write';

const identifiers = (key: AccountKey) => key.kind === 'ssh' ? key.sshFingerprint : key.keyId;
const validKey = (item: AccountKey, kind: AccountKeyKind) => !!item && item.kind === kind && Number.isSafeInteger(item.id) && item.id > 0 &&
  typeof item.title === 'string' && typeof item.publicKey === 'string' && isRevision(item.revision) && (kind === 'ssh'
    ? /^SHA256:[A-Za-z0-9+/]{43}$/.test(item.sshFingerprint ?? '') && !!item.publicKey
    : /^[A-F0-9]{16,40}$/.test(item.keyId ?? '') && item.publicKey === '');

function gpgPacket(bytes: Uint8Array) {
  const header = bytes[0];
  if ((header & 128) === 0 || (header & 64 ? header & 63 : (header >> 2) & 15) !== 6) throw Error();
  let start = 2, length = bytes[1];
  if (header & 64) {
    if (length >= 192 && length < 224) { length = ((length - 192) << 8) + bytes[2] + 192; start = 3; }
    else if (length === 255) { length = new DataView(bytes.buffer).getUint32(2); start = 6; }
    else if (length >= 224) throw Error();
  } else {
    const width = 1 << (header & 3);
    if (width > 4) throw Error();
    length = bytes.subarray(1, 1 + width).reduce((value, byte) => value * 256 + byte, 0);
    start = 1 + width;
  }
  if (!Number.isInteger(length) || length < 1 || length > 65535 || bytes[start] !== 4 || start + length > bytes.length) throw Error();
  const framed = new Uint8Array(length + 3);
  framed.set([0x99, length >> 8, length & 255]);
  framed.set(bytes.subarray(start, start + length), 3);
  return framed;
}

async function identifyPublicKey(kind: AccountKeyKind, input: string) {
  const value = input.trim().replaceAll('\r\n', '\n');
  if (kind === 'ssh') {
    const match = /^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(?:256|384|521)) ([A-Za-z0-9+/]+={0,2})(?: [^\r\n]*)?$/.exec(value);
    if (!match || value.length > 16384) throw Error();
    const binary = Uint8Array.from(atob(match[2]), byte => byte.charCodeAt(0));
    const digest = await crypto.subtle.digest('SHA-256', binary);
    return 'SHA256:' + btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/=+$/, '');
  }
  const match = /^-----BEGIN PGP PUBLIC KEY BLOCK-----\n(?:[A-Za-z-]+: [^\n]*\n)*\n([A-Za-z0-9+/=\n]+)\n-----END PGP PUBLIC KEY BLOCK-----$/.exec(value);
  if (!match || value.length > 49152) throw Error();
  const encoded = match[1].split('\n').filter(line => !line.startsWith('=')).join('');
  const framed = gpgPacket(Uint8Array.from(atob(encoded), byte => byte.charCodeAt(0)));
  const digest = await crypto.subtle.digest('SHA-1', framed);
  return Array.from(new Uint8Array(digest).slice(-8), byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export default function AccountKeys({ me }: { me: MeResponse }) {
  const [kind, setKind] = useState<AccountKeyKind>('ssh');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<'add' | AccountKey>();
  const [status, setStatus] = useState('');
  const path = `/keys/${kind}`;
  const result = useAccountRead<PageResult<AccountKey>>(me, `${path}?page=${page}`, value => validAccountPage(value, page, item => validKey(item, kind), item => item.id));
  const write = useWorkflowWrite(me, 0, 'account-keys', '公钥操作');
  const blocked = write.busy || !!write.pending;
  const finish = (text: string) => { setStatus(text); setForm(undefined); void result.refetch(); };
  useWorkflowLeaveGuard(false, write.busy);

  return <section className="account-panel" aria-labelledby="account-keys-heading">
    <div className="account-panel-heading"><h2 id="account-keys-heading">SSH / GPG 公钥</h2>{result.data && !result.error && !form &&
      <button type="button" className="button primary" disabled={blocked} onClick={() => { setStatus(''); write.clearError(); setForm('add'); }}>添加公钥</button>}</div>
    <div className="account-switch" role="group" aria-label="公钥类型">{(['ssh', 'gpg'] as const).map(option => <button type="button" className="button secondary small" key={option}
      aria-pressed={kind === option} disabled={blocked || !!form} onClick={() => { setKind(option); setPage(1); setStatus(''); write.clearError(); }}>{option.toUpperCase()}</button>)}</div>
    <p className="muted">{kind === 'ssh' ? 'SSH 公钥继承你的账户 Git 权限。' : 'GPG 公钥用于验证提交签名。'}</p>
    {status && <p className="account-status" role="status">{status}</p>}
    {write.error && <p className="inline-error" role="alert">{write.error}</p>}
    <WorkflowRecovery write={write} noun="公钥操作" read={async target => {
      const sourceKind = target.operation.endsWith(':ssh') ? 'ssh' : target.operation.endsWith(':gpg') ? 'gpg' : undefined;
      if (!sourceKind || !target.reference) throw Error('缺少原公钥标识，请在 Gitea 账户设置核对。');
      const item = await findAccountItem(`/keys/${sourceKind}`, (key: AccountKey) => validKey(key, sourceKind), key => key.id,
        key => target.number ? key.id === target.number : identifiers(key) === target.reference);
      return item ? `当前列表包含公钥 ${identifiers(item)}。请核对原操作的结果。` : `当前读取范围内未见原公钥 ${target.reference}。`;
    }} after={() => void result.refetch()} />
    {result.error || !result.data ? <AccountReadFeedback error={result.error} retry={() => void result.refetch()} /> : <>
      {form === 'add' && <KeyAdd key={kind} kind={kind} write={write} close={() => setForm(undefined)} done={() => finish('公钥已添加。')} />}
      {result.data.items.length === 0 ? <p className="muted">这一页没有 {kind.toUpperCase()} 公钥。</p> : <ul className="account-list">{result.data.items.map(item => <li key={item.id}>
        <div className="account-list-row"><div><strong>{item.title || 'GPG 公钥'}</strong><code>{identifiers(item)}</code></div>
          <button type="button" className="button secondary small" disabled={blocked || !!form} onClick={() => { write.clearError(); setStatus(''); setForm(item); }}>移除</button></div>
        {typeof form === 'object' && form.id === item.id && <KeyRemove key={item.revision} item={item} write={write} close={() => setForm(undefined)} done={() => finish('公钥已移除。')} />}
      </li>)}</ul>}
      <AccountPagination page={page} next={result.data.hasMore} change={setPage} locked={blocked || !!form} />
    </>}
  </section>;
}

type KeyFormProps = { write: ReturnType<typeof useWorkflowWrite>; close: () => void; done: () => void };

function KeyAdd({ kind, write, close, done }: KeyFormProps & { kind: AccountKeyKind }) {
  const [publicKey, setPublicKey] = useState('');
  const [title, setTitle] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [checking, setChecking] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const locked = write.busy || !!write.pending || checking;
  const ready = publicKey.trim() !== '' && (kind === 'gpg' || title.trim() !== '');
  useWorkflowLeaveGuard(!!(publicKey || title) && !write.busy, false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (locked || !ready || !confirmed) return;
    setChecking(true); setInvalid(false);
    try {
      const reference = await identifyPublicKey(kind, publicKey);
      const body = { publicKey, confirm: true, ...(kind === 'ssh' ? { title, access: 'account' } : {}) };
      const result = await write.run<AccountKey>(`${accountRoot}/keys/${kind}`, body, { operation: `add-key:${kind}`, name: reference, reference }, item => validKey(item, kind) && identifiers(item) === reference);
      setConfirmed(false);
      if (result) done();
    } catch { setInvalid(true); }
    finally { setChecking(false); }
  }
  return <form className="collab-form account-form" onSubmit={event => void submit(event)}>
    <h3>添加 {kind.toUpperCase()} 公钥</h3>
    {kind === 'ssh' && <label>名称<input required maxLength={100} readOnly={locked} value={title} onChange={event => { setTitle(event.target.value); setConfirmed(false); }} /></label>}
    <label>公钥正文<textarea className="account-key-input" required rows={5} maxLength={kind === 'ssh' ? 16384 : 49152} value={publicKey} readOnly={locked}
      onChange={event => { setPublicKey(event.target.value); setConfirmed(false); setInvalid(false); }} placeholder={kind === 'ssh' ? 'ssh-ed25519 …' : '-----BEGIN PGP PUBLIC KEY BLOCK-----'} /></label>
    {invalid && <p className="inline-error" role="alert">无法识别公钥格式。请粘贴受支持的公开密钥。</p>}
    <label className="collab-checkbox"><input type="checkbox" checked={confirmed} disabled={locked || !ready} onChange={event => setConfirmed(event.target.checked)} />{kind === 'ssh' ? '确认将此 SSH 公钥授予我的账户 Git 权限' : '确认添加此 GPG 公钥'}</label>
    <div className="collab-actions"><button type="submit" className="button primary" disabled={locked || !ready || !confirmed}>保存公钥</button><button type="button" className="button secondary" disabled={checking || write.busy} onClick={close}>取消</button></div>
  </form>;
}

function KeyRemove({ item, write, close, done }: KeyFormProps & { item: AccountKey }) {
  const [confirmed, setConfirmed] = useState(false);
  const blocked = write.busy || !!write.pending;
  async function remove(event: FormEvent) {
    event.preventDefault();
    if (!confirmed || blocked) return;
    const reference = identifiers(item);
    const result = await write.run<{ removed: true }>(`${accountRoot}/keys/${item.kind}/${item.id}`, { expectedRevision: item.revision, confirm: true },
      { operation: `remove-key:${item.kind}`, name: reference, reference, number: item.id }, value => value?.removed === true, 'DELETE');
    setConfirmed(false);
    if (result) done();
  }
  return <form className="collab-form account-form" onSubmit={event => void remove(event)}>
    <label className="collab-checkbox"><input type="checkbox" checked={confirmed} disabled={blocked} onChange={event => setConfirmed(event.target.checked)} />确认移除此公钥</label>
    <div className="collab-actions"><button type="submit" className="button primary" disabled={!confirmed || blocked}>移除公钥</button><button type="button" className="button secondary" disabled={write.busy} onClick={close}>取消</button></div>
  </form>;
}
