import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen } from 'lucide-react';
import type { CourseLibrary as Library, CourseTip } from '../shared/campus';
import type { MeResponse } from '../shared/contracts';
import { API, post, request } from './api';
import './workbench-ui.css';

type View = { owner: boolean; library: Library };
type Form = Pick<CourseTip, 'signature' | 'reason' | 'guidance' | 'reference'> & { id?: string };
const empty: Form = { signature: '', reason: '', guidance: '', reference: 'instructions' };

export default function CourseLibrary({ me }: { me: MeResponse }) {
  const { id } = useParams(), path = `${API}/campus/tasks/${id}/troubleshooting`, client = useQueryClient();
  const key = ['course-library', me.user!.id, id];
  const [label, setLabel] = useState(''), [assistant, setAssistant] = useState(''), [form, setForm] = useState<Form>(empty);
  const signatureInput = useRef<HTMLInputElement>(null);
  const read = useQuery({ queryKey: key, queryFn: ({ signal }) => request<View>(path, signal), retry: false, staleTime: 0, gcTime: 0 });
  const write = useMutation({ mutationFn: (change: Record<string, unknown>) => post<View>(path, me.csrfToken, { ...change, revision: read.data!.library.revision, confirm: true }),
    onSuccess: (data, change) => { client.setQueryData(key, data); if (change.action === 'publish' || change.action === 'experiment') setForm(empty); if (change.action === 'grant') setAssistant(''); if (change.action === 'experiment') setLabel(''); },
    onError: () => { void client.invalidateQueries({ queryKey: key }); } });
  const run = (change: Record<string, unknown>, confirmation: string) => { if (window.confirm(confirmation)) write.mutate(change); };
  const data = read.data;
  return <div className="course-library"><Link className="back-link" to="/teaching"><ArrowLeft size={16} aria-hidden="true" />返回课程作业</Link>
    <header className="workbench-heading"><span className="campus-kicker"><BookOpen size={16} aria-hidden="true" />课程作业 · 协作工作台</span><h1>课程踩坑库</h1>
      <p>维护当前实验的排错提示。请勿录入个人信息、凭据或作业答案。</p>
      {data && !read.error && <span className="campus-state">当前实验版本：{data.library.label || '尚未设置'}</span>}
    </header>
    {read.isPending ? <p role="status">正在读取课程踩坑库…</p> : read.error || !data ? <p className="inline-error" role="alert">无法读取此作业的踩坑库管理页。请找发布教师核对授权。</p> : <>
    {data.owner && <div className="course-controls"><section className="campus-panel" aria-labelledby="course-version-heading"><h2 id="course-version-heading">实验版本</h2>
      <p className="campus-muted">切换版本会归档旧条目，学生需重新接收作业。</p>
      <form onSubmit={event => { event.preventDefault(); run({ action: 'experiment', label }, '启用新实验版本？旧版建议会归档，不再发给学生的 VS Code。'); }}>
        <label className="campus-field">新实验版本名称<input required maxLength={80} value={label} onChange={event => setLabel(event.target.value)} /></label>
        <button className="button secondary" disabled={write.isPending}>启用新版本</button>
      </form>
    </section><section className="campus-panel" aria-labelledby="course-ta-heading"><h2 id="course-ta-heading">助教权限</h2>
      <form onSubmit={event => { event.preventDefault(); run({ action: 'grant', login: assistant.trim() }, `授权 @${assistant.trim()} 编辑此作业的踩坑库？不会授予批阅或学生提交权限。`); }}>
        <label className="campus-field">助教平台用户名<input required maxLength={100} value={assistant} onChange={event => setAssistant(event.target.value)} /></label>
        <button className="button secondary" disabled={write.isPending}>授权助教</button>
      </form>
      {data.library.assistants.length ? <ul className="course-people">{data.library.assistants.map(user => <li key={user.id}>@{user.login} <button type="button" className="button small secondary" disabled={write.isPending} onClick={() => run({ action: 'revoke', id: user.id }, `撤销 @${user.login} 的踩坑库权限？`)}>撤销</button></li>)}</ul> : <p className="campus-muted">暂未授权助教。</p>}
      <p className="campus-muted">助教只可编辑提示。授权后，可把本页地址发给该助教。</p>
    </section></div>}
    {data.library.version ? <div className="course-content"><section className="campus-panel" aria-labelledby="course-editor-heading"><h2 id="course-editor-heading">{form.id ? '编辑踩坑条目' : '发布踩坑条目'}</h2>
      <form className="campus-form" onSubmit={event => { event.preventDefault(); run({ action: 'publish', ...form }, `确认向本作业的学生发布到「${data.library.label}」？`); }}>
        <label className="campus-field">错误特征（字面匹配）<input ref={signatureInput} required minLength={3} maxLength={200} value={form.signature} onChange={event => setForm({ ...form, signature: event.target.value })} /></label>
        <label className="campus-field">常见原因<textarea required maxLength={600} rows={2} value={form.reason} onChange={event => setForm({ ...form, reason: event.target.value })} /></label>
        <label className="campus-field">处理指引<textarea required maxLength={1400} rows={3} value={form.guidance} onChange={event => setForm({ ...form, guidance: event.target.value })} /></label>
        <label className="campus-field">课程参考<select value={form.reference} onChange={event => setForm({ ...form, reference: event.target.value === 'criteria' ? 'criteria' : 'instructions' })}><option value="instructions">作业说明</option><option value="criteria">验收标准</option></select></label>
        <div className="campus-actions"><button className="button primary" disabled={write.isPending}>确认发布</button>{form.id && <button type="button" className="button secondary" onClick={() => setForm(empty)}>取消编辑</button>}</div>
      </form>
    </section><section className="campus-panel" aria-labelledby="course-list-heading"><h2 id="course-list-heading">本版条目</h2>
      {data.library.tips.length ? <ul className="course-list">{data.library.tips.map(tip => <li key={tip.id} className="course-entry"><h3>{tip.signature}</h3><p>{tip.reason}</p><p>{tip.guidance}</p><div className="campus-muted"><span className={`campus-state${tip.withdrawn ? ' muted' : ''}`}>{tip.withdrawn ? '已撤下' : '已发布'}</span> · @{tip.author}</div>
        {!tip.withdrawn && <div className="campus-actions"><button type="button" className="button secondary small" disabled={write.isPending} onClick={() => { setForm({ id: tip.id, signature: tip.signature, reason: tip.reason, guidance: tip.guidance, reference: tip.reference }); signatureInput.current?.focus(); }}>编辑</button><button type="button" className="button secondary small" disabled={write.isPending} onClick={() => run({ action: 'withdraw', id: tip.id }, '撤下此条建议？已下载的副本无法远程收回。')}>撤下</button></div>}</li>)}</ul> : <p className="campus-muted">本实验版本暂无条目。发布后，已接收此版本的学生可在 VS Code 匹配。</p>}
    </section></div> : <p className="campus-muted">{data.owner ? '启用实验版本后，才能发布条目。' : '请等待发布教师启用实验版本。'}</p>}
    </>}
    {write.error && <p role="alert" className="inline-error">{write.error.message}</p>}
  </div>;
}
