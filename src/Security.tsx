import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AuditEvent, AutomationHook, AutomationInfo, BranchProtection, CheckSummary, MeResponse, MergeGate, Repository, SecurityJob, TreeResponse } from '../shared/contracts';
import { API, request } from './api';
import './security.css';

const labels: Record<string, string> = { success: '通过', failure: '未通过', error: '无法完成', pending: '等待中', unknown: '未知 / 未运行', queued: '排队中', running: '扫描中', retry: '等待重试', done: '已完成（请核对检查结论）', failed: '任务失败' };
function Failure({ error }: { error: unknown }) { return error ? <p role="alert" className="inline-error">{error instanceof Error ? error.message : '请求失败，请重试。'}</p> : null; }
function useRead<T>(me: MeResponse, path: string, enabled = true, poll = false) {
  return useQuery({ queryKey: ['security', me.user!.id, path], enabled, queryFn: ({ signal }) => request<T>(`${API}${path}`, signal), refetchInterval: poll ? 5000 : false });
}
function useWrite(me: MeResponse, path: string, method: string) {
  const client = useQueryClient();
  return useMutation({ retry: false, mutationFn: (payload?: unknown) => request(`${API}${path}`, undefined, { method, headers: { 'X-CSRF-Token': me.csrfToken, ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) }), onSuccess: () => {
    for (const key of ['security', 'collaboration']) void client.invalidateQueries({ queryKey: [key] });
  } });
}
export function CheckList({ summary }: { summary: CheckSummary }) {
  return <div className="security-checks"><p><code>{summary.commitSha.slice(0, 12)}</code> · <strong>{labels[summary.state]}</strong></p>{!summary.checks.length && <p className="muted">此提交没有检查记录，不能认定 CI 已通过。</p>}{summary.checks.map(check => <article className="security-check" key={check.context}><div><strong>{check.context}</strong><small>{check.creator} · {check.updatedAt ? new Date(check.updatedAt).toLocaleString('zh-CN') : '—'}</small><p>{check.description}</p>{check.targetUrl && <a href={check.targetUrl} target="_blank" rel="noopener noreferrer">查看检查来源 ↗</a>}</div><span className={`security-state ${check.state}`}>{labels[check.state]}</span></article>)}{summary.limited && <p className="collab-notice">检查记录超出当前读取上限，不能把部分记录作为全部通过。</p>}</div>;
}
export function PullChecks({ gate, repoId }: { gate: MergeGate; repoId: number }) {
  return <section className="collab-section" aria-label="PR 检查门禁"><h3>提交检查与合并门禁</h3><CheckList summary={gate.summary} />{gate.required.length > 0 && <p>必需检查：{gate.required.join('、')}</p>}{gate.blocked && <p role="status" className="security-warning">尚未满足：{gate.missing.join('、') || '完整检查记录'}。当前不能合并。</p>}{gate.warnings.map(message => <p className="collab-notice" key={message}>{message}</p>)}<p className="muted">最终审核、冲突和分支保护仍由 Gitea 检查；AI 建议不等同于检查通过。</p><Link className="text-link" to={`/repo/${repoId}/security?commit=${gate.commitSha}`}>打开安全检查与自动化 →</Link></section>;
}
export default function SecurityPage({ me, repo }: { me: MeResponse; repo: Repository }) {
  const [params, setParams] = useSearchParams(), branch = params.get('ref') || repo.defaultBranch, pinned = params.get('commit') || '';
  const [consent, setConsent] = useState(false);
  const root = `/repos/${repo.id}/security`;
  const info = useRead<AutomationInfo>(me, `${root}/info`), branches = useRead<{ items: string[] }>(me, `/repos/${repo.id}/branches`);
  const tree = useRead<TreeResponse>(me, `/repos/${repo.id}/tree?ref=${encodeURIComponent(branch)}`, !pinned && !repo.empty);
  const sha = pinned || tree.data?.commitSha || '', valid = /^[a-f0-9]{40}$/.test(sha);
  const checks = useRead<CheckSummary>(me, `${root}/checks?commit=${sha}`, valid, true), jobs = useRead<{ items: SecurityJob[] }>(me, `${root}/jobs`, true, true);
  const scan = useWrite(me, `${root}/scan`, 'POST');
  return <><h2>安全检查与自动化</h2><p className="collab-notice">静态检查固定提交，不执行项目脚本或安装依赖。没有 CI 记录不代表通过；密钥扫描不保证发现全部秘密，也不会阻止 Git push 或清除历史。</p>
    {me.mode === 'demo' && <p className="collab-notice">本页提交状态与分支保护为内存演示，不代表真实 Git 服务已受保护。</p>}
    <Failure error={info.error || branches.error || tree.error} />
    {info.data && !info.data.persistent && <p className="security-warning">持久化审计未配置，当前记录重启后清空。请管理员配置 SECURITY_DB_PATH；自动 Webhook 不会在内存模式启用。</p>}
    <label className="collab-filter">检查分支<select value={branch} onChange={e => { setConsent(false); setParams({ ref: e.target.value }); }}>{[...new Set([branch, ...(branches.data?.items || [])])].map(value => <option key={value}>{value}</option>)}</select></label>
    <p className="security-sha">固定提交：<code>{sha || (repo.empty ? '仓库为空' : '正在读取…')}</code></p>{!pinned && <button className="button secondary small" onClick={() => { setConsent(false); void tree.refetch(); }}>刷新到最新提交</button>}
    {pinned && !valid && <p role="alert">请使用完整的 40 位提交编号。</p>}
    <section className="collab-section"><h3>CI 与静态检查状态</h3><Failure error={checks.error} />{checks.data && <CheckList summary={checks.data} />}
      {repo.permissions.write && <form className="collab-form" onSubmit={e => { e.preventDefault(); scan.mutate({ commit: sha, consentDependencies: consent }); }}><p className="muted">扫描器读取 .env 等文本文件检测常见凭据，但报告不包含秘密值。依赖支持 npm v2/v3 锁文件与固定 Python requirements；无法完整检查时不会发布通过。</p>
        {info.data?.dependencyQueries ? <label className="collab-checkbox"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} required />我同意将锁定依赖的包名、版本和生态发送至 OSV（不发送源码或锁文件全文）</label> : <p className="muted">OSV 外部依赖查询未启用。需要查询的依赖会标记为无法完成，而不是通过。</p>}
        <button className="button primary" disabled={!valid || info.isPending || !!info.error || scan.isPending || !!info.data?.dependencyQueries && !consent}>{scan.isPending ? '正在扫描…' : '扫描此提交'}</button><Failure error={scan.error} />
      </form>}
    </section>
    <section className="collab-section"><h3>最近扫描任务</h3><Failure error={jobs.error} />{jobs.data?.items.length === 0 && <p className="muted">暂无扫描记录。</p>}{jobs.data?.items.map(job => <details className="collab-card" key={job.id}><summary>#{job.id} · {job.commitSha.slice(0, 12)} · {labels[job.state]} · 尝试 {job.attempts}/3</summary><p className="muted">{new Date(job.createdAt).toLocaleString('zh-CN')}{job.finishedAt && ` → ${new Date(job.finishedAt).toLocaleString('zh-CN')}`}</p>{job.error && <p role="status" className="security-warning">{job.error}</p>}{job.report && <><p>读取 {job.report.scannedFiles} 个文件 / {job.report.scannedBytes} 字节。</p><h4>密钥扫描 · {labels[job.report.secrets.state]}</h4><ul>{job.report.secrets.findings.map((finding, i) => <li key={i}><Link to={`/repo/${repo.id}?${new URLSearchParams({ ref: job.commitSha, path: finding.path })}#L${finding.line}`}>{finding.path}:L{finding.line}</Link> · {finding.rule}（秘密值已隐藏）</li>)}</ul>{job.report.secrets.warnings.map(w => <p className="security-warning" key={w}>{w}</p>)}<h4>依赖检查 · {labels[job.report.dependencies.state]}</h4><p>锁定依赖 {job.report.dependencies.packages} 个。</p><ul>{job.report.dependencies.findings.map((finding, i) => <li key={i}>{finding.ecosystem}: {finding.name}@{finding.version} · {finding.ids.join('、')}</li>)}</ul>{job.report.dependencies.warnings.map(w => <p className="security-warning" key={w}>{w}</p>)}</>}</details>)}</section>
    {repo.permissions.admin && <><Protections me={me} repo={repo} branches={branches.data?.items || [repo.defaultBranch]} /><Hooks me={me} repo={repo} info={info.data} /><Audit me={me} repo={repo} /></>}
  </>;
}
function Protections({ me, repo, branches }: { me: MeResponse; repo: Repository; branches: string[] }) {
  const data = useRead<{ items: BranchProtection[] }>(me, `/repos/${repo.id}/security/protections`), [branch, setBranch] = useState(repo.defaultBranch);
  const rule = data.data?.items.find(rule => rule.branch === branch);
  return <section className="collab-section"><h3>受保护分支</h3><p className="muted">保存后禁止直接/强制推送与管理员合并绕过，并让指定检查成为合并条件。不会创建 CI Runner；请使用已有、隔离且受信任的 CI 发布真实检查。</p><Failure error={data.error} /><label className="collab-filter">保护分支<select value={branch} onChange={e => setBranch(e.target.value)}>{branches.map(value => <option key={value}>{value}</option>)}</select></label>{data.data && <ProtectionEditor key={`${branch}:${rule?.revision}`} me={me} repo={repo} branch={branch} rule={rule} />}<details><summary>全部原生规则 · {data.data?.items.length || 0}</summary><ul>{data.data?.items.map(rule => <li key={rule.branch}>{rule.branch} · {rule.contexts.join('、') || '无必需检查'}{rule.advanced && ' · 高级规则，请在 Gitea 中管理'}{!rule.enforced && ' · 未启用门户推荐的全部约束'}</li>)}</ul></details></section>;
}
function ProtectionEditor({ me, repo, branch, rule }: { me: MeResponse; repo: Repository; branch: string; rule?: BranchProtection }) {
  const [contexts, setContexts] = useState((rule?.contexts || ['ci/test', 'luojia/secrets', 'luojia/dependencies']).join('\n')), [approvals, setApprovals] = useState(rule?.approvals || 0), [confirm, setConfirm] = useState(false);
  const save = useWrite(me, `/repos/${repo.id}/security/protection`, 'PUT'), remove = useWrite(me, `/repos/${repo.id}/security/protection`, 'DELETE');
  const payload = { branch, contexts: contexts.split('\n').map(c => c.trim()).filter(Boolean), approvals, expected: rule?.revision || null };
  return <form className="collab-form" onSubmit={e => { e.preventDefault(); save.mutate(payload); }}><label>必需检查（每行一个精确名称）<textarea rows={4} value={contexts} disabled={rule?.advanced} onChange={e => setContexts(e.target.value)} required /></label><label>必需审核数<input type="number" min={0} max={6} value={approvals} disabled={rule?.advanced} onChange={e => setApprovals(Number(e.target.value))} /></label><label className="collab-checkbox"><input type="checkbox" checked={confirm} onChange={e => setConfirm(e.target.checked)} required />我确认更改或移除此分支保护，了解未满足检查会阻止合并</label><Failure error={save.error || remove.error} /><div className="collab-actions"><button className="button primary" disabled={!confirm || save.isPending || remove.isPending || rule?.advanced}>保存分支保护</button>{rule && <button type="button" className="button secondary" disabled={!confirm || save.isPending || remove.isPending || rule.advanced} onClick={() => remove.mutate(payload)}>移除分支保护</button>}</div>{rule?.advanced && <p className="security-warning">此规则包含高级设置，门户不会覆盖，请在 Gitea 中管理。</p>}</form>;
}
function Hooks({ me, repo, info }: { me: MeResponse; repo: Repository; info?: AutomationInfo }) {
  const data = useRead<{ items: AutomationHook[] }>(me, `/repos/${repo.id}/security/hooks`), [confirm, setConfirm] = useState(false), [consent, setConsent] = useState(false);
  const install = useWrite(me, `/repos/${repo.id}/security/hooks`, 'POST');
  return <section className="collab-section"><h3>扫描 Webhook</h3><p className="muted">已签名的 push / PR 事件进入审计与持久队列；最多并发 2、失败最多尝试 3 次，不执行仓库代码。只安装到本门户固定地址，不提供任意目标或系统 Git 钩子。</p><code className="security-sha">{info?.receiver}</code>{!info?.allowed && <p className="security-warning">自动扫描未配置或此项目不在允许列表。管理员需配置独立非管理员机器账号、持久数据库、签名主密钥和项目 ID；密钥不会显示在网页中。</p>}<Failure error={data.error || install.error} />{data.data?.items.map(hook => <HookRow key={hook.id} me={me} repo={repo} hook={hook} />)}<form className="collab-form" onSubmit={e => { e.preventDefault(); install.mutate({ confirm, consentDependencies: consent }); }}><label className="collab-checkbox"><input type="checkbox" checked={confirm} onChange={e => setConfirm(e.target.checked)} required />我确认安装自动扫描 Webhook，并已审核机器账号的项目权限</label>{info?.dependencyQueries && <label className="collab-checkbox"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} required />我同意自动扫描将锁定依赖的包名、版本和生态发送至 OSV</label>}<button className="button primary" disabled={!info?.allowed || !confirm || install.isPending || !!info?.dependencyQueries && !consent || !!data.data?.items.some(h => h.managed)}>安装扫描 Webhook</button></form></section>;
}
function HookRow({ me, repo, hook }: { me: MeResponse; repo: Repository; hook: AutomationHook }) {
  const remove = useWrite(me, `/repos/${repo.id}/security/hooks/${hook.id}`, 'DELETE'), [confirm, setConfirm] = useState(false);
  return <article className="collab-card"><p>#{hook.id} · {hook.managed ? '本门户扫描 Webhook' : '其他原生 Webhook（只读）'} · {hook.active ? '启用' : '停用'} · {hook.events.join('、')}</p>{hook.managed && <div className="collab-actions"><label><input type="checkbox" checked={confirm} onChange={e => setConfirm(e.target.checked)} /> 确认删除此 Webhook</label><button className="button secondary small" disabled={!confirm || remove.isPending} onClick={() => remove.mutate(undefined)}>删除扫描 Webhook</button></div>}<Failure error={remove.error} /></article>;
}
function Audit({ me, repo }: { me: MeResponse; repo: Repository }) {
  const [page, setPage] = useState(1), data = useRead<{ items: AuditEvent[]; hasMore: boolean }>(me, `/repos/${repo.id}/security/audit?page=${page}`, true, true);
  return <section className="collab-section"><h3>事件审计</h3><p className="muted">记录本门户接收的扫描事件、重试、检查结果和规则操作。不保存原始载荷、源码或秘密；Gitea 原生投递详情请在其仓库设置中查看。</p><Failure error={data.error} /><ol className="security-audit">{data.data?.items.map(event => <li key={event.id}><strong>{event.event}</strong> · {event.actor}<small>{new Date(event.createdAt).toLocaleString('zh-CN')} · {event.commitSha.slice(0, 12)}{event.jobId && ` · 任务 #${event.jobId}`}</small><p>{event.detail}</p></li>)}</ol>{!data.data?.items.length && <p className="muted">暂无事件。</p>}<div className="collab-actions"><button className="button secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页事件</button><span>第 {page} 页</span><button className="button secondary" disabled={!data.data?.hasMore} onClick={() => setPage(page + 1)}>下一页事件</button></div></section>;
}
