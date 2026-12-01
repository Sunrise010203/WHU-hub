import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AccountProfile, AccountProfileUpdate } from '../shared/account';
import type { MeResponse } from '../shared/contracts';
import { API, ApiFailure, request } from './api';
import { accountRoot, isRevision, useAccountRead } from './account-reads';
import { AccountReadFeedback } from './AccountReadFeedback';
import { useWorkflowLeaveGuard, useWorkflowWrite, WorkflowRecovery } from './workflow-write';

type ProfileFields = Omit<AccountProfile, 'revision'>;
const profilePath = '/profile';
const textFields = [{ key: 'fullName', title: '显示名称', max: 100 }, { key: 'location', title: '所在地', max: 100 }, { key: 'website', title: '个人网站', max: 255 }, { key: 'description', title: '简介', max: 1024 }] as const;
const privacyFields = [{ key: 'hideEmail', title: '隐藏邮箱' }, { key: 'hideActivity', title: '隐藏活动' }] as const;
const fields = [...textFields.map(field => field.key), ...privacyFields.map(field => field.key)];
const validProfile = (data: AccountProfile) => !!data && isRevision(data.revision) && textFields.every(field => typeof data[field.key] === 'string') && privacyFields.every(field => typeof data[field.key] === 'boolean');
const compare = (baseline: ProfileFields, draft: ProfileFields) => Object.fromEntries(fields.flatMap(key => baseline[key] === draft[key] ? [] : [[key, draft[key]]])) as Partial<ProfileFields>;

function validWebsite(value: string) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !/\s/.test(value);
  } catch { return false; }
}

export default function AccountProfileSettings({ me }: { me: MeResponse }) {
  const result = useAccountRead(me, profilePath, validProfile);
  const client = useQueryClient();
  const denied = result.error instanceof ApiFailure && (result.error.status === 401 || result.error.status === 403 || result.error.code === 'ACCOUNT_DISABLED');
  return <section className="account-panel" aria-labelledby="account-profile-heading">
    <h2 id="account-profile-heading">个人资料</h2>
    {denied || !result.data ? <AccountReadFeedback error={result.error} retry={() => void result.refetch()} />
      : <ProfileForm me={me} current={result.data} refresh={async () => (await result.refetch({ throwOnError: true })).data} saved={value => {
        client.setQueryData(['account', me.user!.id, me.giteaUrl, profilePath], value);
        void client.invalidateQueries({ queryKey: ['me'], exact: true });
      }} />}
  </section>;
}

function ProfileForm({ me, current, refresh, saved }: { me: MeResponse; current: AccountProfile; refresh: () => Promise<AccountProfile | undefined>; saved: (data: AccountProfile) => void }) {
  const [baseline, setBaseline] = useState(current);
  const [draft, setDraft] = useState<ProfileFields>(current);
  const [confirmed, setConfirmed] = useState(false);
  const [status, setStatus] = useState('');
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState('');
  const [attempt, setAttempt] = useState('');
  const [latestValues, setLatestValues] = useState<Partial<ProfileFields>>({});
  const write = useWorkflowWrite(me, 0, 'account-profile', '资料保存');
  const changes = compare(baseline, draft);
  const changed = Object.keys(changes).length > 0;
  const conflict = current.revision !== baseline.revision || attempt === baseline.revision && write.failure instanceof ApiFailure && write.failure.code === 'ACCOUNT_CONFLICT';
  const locked = write.busy || !!write.pending || reading;
  const websiteValid = !('website' in changes) || validWebsite(draft.website);
  useWorkflowLeaveGuard(changed, write.busy);

  function change<Key extends keyof ProfileFields>(key: Key, value: ProfileFields[Key]) {
    setDraft(previous => ({ ...previous, [key]: value })); setConfirmed(false); setStatus('');
  }

  async function review() {
    setReading(true); setReadError(''); setConfirmed(false);
    try {
      const latest = await refresh();
      if (!latest) throw Error();
      setLatestValues(Object.fromEntries(fields.flatMap(key => key in changes && latest[key] !== baseline[key] && latest[key] !== draft[key] ? [[key, latest[key]]] : [])));
      setDraft({ ...latest, ...changes });
      setBaseline(latest); setAttempt(''); write.clearError(); setStatus('已经重新读取资料。请核对草稿中的改动再保存。');
    } catch { setReadError('暂时无法读取最新资料，请稍后再核对。'); }
    finally { setReading(false); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (locked || conflict || !confirmed || !changed || !websiteValid) return;
    setAttempt(baseline.revision); setStatus('');
    const body: AccountProfileUpdate = { expectedRevision: baseline.revision, changes, confirm: true };
    const value = await write.run<AccountProfile>(accountRoot + profilePath, body, { operation: 'update-profile', name: '个人资料' }, data =>
      validProfile(data) && fields.every(key => !(key in changes) || changes[key] === data[key]), 'PATCH');
    setConfirmed(false);
    if (value) { setBaseline(value); setDraft(value); setLatestValues({}); saved(value); setStatus('个人资料已保存。'); }
  }

  return <>
    {status && <p className="account-status" role="status">{status}</p>}
    {readError && <p className="inline-error" role="alert">{readError}</p>}
    {write.error && <p role="alert" className="inline-error">{write.error}</p>}
    <WorkflowRecovery write={write} noun="资料保存" read={async () => {
      const latest = await request<AccountProfile>(API + accountRoot + profilePath, undefined, { cache: 'no-store' });
      if (!validProfile(latest)) throw Error('无法核对个人资料。');
      return `当前显示名称为「${latest.fullName || me.user!.login}」。请核对当前资料及隐私设置。`;
    }} after={() => void review()} />
    <form className="collab-form account-form" onSubmit={event => void submit(event)}>
      <div className="account-profile-grid">{textFields.map(({ key, title, max }) => <label key={key}>{title}{key === 'description'
        ? <textarea rows={5} maxLength={max} value={draft[key]} readOnly={locked} onChange={event => change(key, event.target.value)} />
        : <input maxLength={max} value={draft[key]} readOnly={locked} inputMode={key === 'website' ? 'url' : undefined} aria-invalid={key === 'website' && !websiteValid} onChange={event => change(key, event.target.value)} />}</label>)}</div>
      {!websiteValid && <p className="inline-error">请输入不含账号和密码的 HTTP 或 HTTPS 网址。</p>}
      <fieldset className="account-privacy" disabled={locked}><legend>隐私</legend>{privacyFields.map(({ key, title }) =>
        <label className="collab-checkbox" key={key}><input type="checkbox" checked={draft[key]} onChange={event => change(key, event.target.checked)} />{title}</label>)}</fieldset>
      {conflict && <div className="collab-notice">资料版本已变化，草稿已保留。 <button type="button" className="text-link" disabled={locked} onClick={() => void review()}>重新读取并核对</button></div>}
      {Object.keys(latestValues).length > 0 && <div className="collab-notice">这些字段在服务器上也有改动
        <ul>{[...textFields, ...privacyFields].filter(({ key }) => key in latestValues).map(({ key, title }) => <li key={key}>{title}：{typeof latestValues[key] === 'boolean' ? latestValues[key] ? '已开启' : '已关闭' : latestValues[key] || '空白'}</li>)}</ul>
      </div>}
      <label className="collab-checkbox"><input type="checkbox" checked={confirmed} disabled={locked || !changed || conflict} onChange={event => setConfirmed(event.target.checked)} />确认保存资料改动</label>
      <button type="submit" className="button primary" disabled={locked || !confirmed || !changed || conflict || !websiteValid}>{write.busy ? '正在保存…' : '保存资料'}</button>
    </form>
  </>;
}
