import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { MeResponse, Repository } from '../shared/contracts';
import type { ProjectCardPlacementManagement, ProjectCardPlacementResult, ProjectColumnDefaultResult, ProjectColumnOrderResult, ProjectColumnResult, ProjectColumnsManagement, ProjectCreationContext, ProjectManagement, RepositoryProject } from '../shared/projects';
import { positiveId } from './admin-reads';
import { API, request } from './api';
import { CompactSelect } from './CompactSelect';
import { boardChanged, boardFlagOff, checkCardContext, checkCatalogContext, checkColumn, checkColumnContext, checkProjectCard, checkProjectContext, invalidManagement, managementText, validVersion, type BoardAction, type CardAction } from './project-board-manage';
import { useWorkflowWrite, type WorkflowTarget } from './workflow-write';
import './project-board-management.css';

export type BoardWrite = ReturnType<typeof useWorkflowWrite>;
type EditorProps = { me: MeResponse; repo: Repository; write: BoardWrite; done: (message: string) => void; close: () => void };
const base = (repo: Repository, projectId?: number) => `/repos/${repo.id}/projects${projectId === undefined ? '' : '/' + projectId}`;
const observe = <T,>(path: string, signal?: AbortSignal) => request<T>(API + path, signal, { cache: 'no-store' });

function useBoardEditor<T extends { revision: string }>(props: EditorProps, key: string, load: (signal: AbortSignal) => Promise<T>) {
  const [confirmation, setConfirmation] = useState(''), [needsRefresh, setNeedsRefresh] = useState(false);
  const read = useQuery({
    queryKey: ['board-management', props.me.user!.id, props.me.user!.login, props.me.csrfToken, props.repo.id, key],
    queryFn: ({ signal }) => load(signal), retry: false, gcTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: false,
  });
  const { write } = props;
  useEffect(() => {
    if (boardChanged(write.failure) && !write.pending) setNeedsRefresh(true);
  }, [write.failure, write.pending]);
  const locked = read.isFetching || !!read.error || !read.data || write.busy || !!write.pending || needsRefresh;
  const confirmed = read.data?.revision === confirmation;
  function confirm(value: boolean) { setConfirmation(value ? read.data?.revision ?? '' : ''); }
  async function refresh() {
    confirm(false); write.clearError();
    const newest = await read.refetch();
    if (newest.isSuccess) setNeedsRefresh(false);
  }
  async function submit<R>(path: string, body: object, target: WorkflowTarget, validate: (value: R) => boolean, text: string, method: 'POST' | 'PATCH' = 'POST') {
    if (locked || !confirmed || !read.data) return;
    confirm(false);
    const saved = await write.run<R>(path, { ...body, expectedRevision: read.data.revision, confirm: true, nonAtomic: true }, target, validate, method);
    if (saved) props.done(text);
  }
  return { ...read, locked, confirmed, confirm, refresh, submit, needsRefresh };
}

function EditorFrame({ title, editor, close, write, children }: {
  title: string; editor: Pick<ReturnType<typeof useBoardEditor>, 'isFetching' | 'data' | 'error' | 'needsRefresh' | 'refresh' | 'locked' | 'confirmed' | 'confirm'>;
  close: () => void; write: BoardWrite; children: ReactNode;
}) {
  return <section className="board-manage-panel" aria-label={title}>
    <header><h3>{title}</h3><button type="button" className="text-link" disabled={write.busy || !!write.pending} onClick={close}>关闭操作</button></header>
    {editor.isFetching && <p role="status">正在核对当前看板状态…</p>}
    {editor.error && <p role="alert" className="inline-error">{editor.error instanceof Error ? editor.error.message : '读取失败。'}</p>}
    {editor.needsRefresh && <p role="status">看板状态已经变化。重新读取后可以核对草稿并再次确认。</p>}
    {(editor.error || editor.needsRefresh) && <button type="button" className="button secondary small" disabled={write.busy || editor.isFetching}
      onClick={() => void editor.refresh()}>重新读取当前状态</button>}
    {editor.data && !editor.error && <fieldset className="board-manage-fields" disabled={editor.locked}>{children}</fieldset>}
  </section>;
}
function Confirm({ editor, label, valid, submit }: { editor: { confirmed: boolean; confirm: (value: boolean) => void }; label: string; valid: boolean; submit: () => void }) {
  return <>
    <label className="workflow-confirm"><input type="checkbox" checked={editor.confirmed} disabled={!valid} onChange={event => editor.confirm(event.target.checked)} />我已核对并确认此次操作</label>
    <button type="button" className="button primary small" disabled={!valid || !editor.confirmed} onClick={submit}>{label}</button>
  </>;
}

export function ProjectDefinitionEditor(props: EditorProps & { project?: RepositoryProject }) {
  const { project, repo, write, close } = props, path = base(repo, project?.id);
  const editor = useBoardEditor(props, 'definition-' + (project?.id ?? 'new'), async signal => project
    ? checkProjectContext(await observe<ProjectManagement>(path + '/manage', signal), project.id)
    : checkCatalogContext(await observe<ProjectCreationContext>(path + '/manage', signal)));
  const [draft, setDraft] = useState<{ title: string; description: string; state: RepositoryProject['state']; template: 'none' | 'basic_kanban' }>();
  useEffect(() => {
    if (!editor.data) return;
    const current = 'project' in editor.data ? editor.data.project : undefined;
    setDraft(previous => previous ?? { title: current?.title ?? '', description: current?.description ?? '', state: current?.state ?? 'open', template: 'none' });
  }, [editor.data]);
  const current = editor.data && 'project' in editor.data ? editor.data.project : undefined;
  const list = editor.data && 'projects' in editor.data ? editor.data.projects : undefined;
  const title = draft?.title.trim() ?? '', description = draft?.description.trim() ?? '';
  const valid = !!draft && !!title && managementText(title, 1024) && managementText(description, 16384, true)
    && (current ? title !== current.title || description !== current.description || draft.state !== current.state
      : !!list && list.length < 100 && !list.some(item => item.title === title));
  const heading = project ? '编辑看板' : '创建看板';
  return <EditorFrame title={heading} editor={editor} write={write} close={close}>
    {current && <p className="muted">当前看板　{current.title} · {current.state === 'open' ? '进行中' : '已关闭'}</p>}
    {draft && <>
      <label>看板名称<input value={draft.title} onChange={event => { editor.confirm(false); setDraft({ ...draft, title: event.target.value }); }} /></label>
      <label>看板说明<textarea rows={4} value={draft.description} onChange={event => { editor.confirm(false); setDraft({ ...draft, description: event.target.value }); }} /></label>
      {project ? <CompactSelect label="设置看板状态" value={draft.state} options={[{ value: 'open', label: '进行中' }, { value: 'closed', label: '关闭看板' }]}
        onChange={value => { editor.confirm(false); setDraft({ ...draft, state: value as RepositoryProject['state'] }); }} /> :
        <CompactSelect label="看板模板" value={draft.template} options={[{ value: 'none', label: '空白看板' }, { value: 'basic_kanban', label: '基础任务看板' }]}
          onChange={value => { editor.confirm(false); setDraft({ ...draft, template: value as 'none' | 'basic_kanban' }); }} />}
      {list?.some(item => item.title === title) && <p className="muted">已有同名看板，请核对目录。</p>}
      {list && list.length >= 100 && <p className="muted">此项目已达到看板容量上限。</p>}
      <Confirm editor={editor} label={project ? '保存看板修改' : '确认创建看板'} valid={valid} submit={() => {
        const state = current ? draft.state : 'open';
        void editor.submit<ProjectManagement>(path, { title, description, ...(project ? { state } : { template: draft.template }) },
          { operation: project ? 'project-update' : 'project-create', projectId: project?.id, name: title },
          value => { const checked = checkProjectContext(value, project?.id).project; return checked.title === title && checked.description === description
            && checked.state === state && (!!current || !list?.some(item => item.id === checked.id)); },
          `${project ? '已更新' : '已创建'}看板「${title}」。`, project ? 'PATCH' : 'POST');
      }} />
    </>}
  </EditorFrame>;
}

export function ColumnMetadataEditor(props: EditorProps & { project: RepositoryProject; columnId?: number }) {
  const { project, columnId, repo, write, close } = props, path = base(repo, project.id) + '/columns';
  const editor = useBoardEditor(props, `column-${project.id}-${columnId ?? 'new'}`, async signal => {
    const data = checkColumnContext(await observe<ProjectColumnsManagement>(path + '/manage', signal), project.id);
    if (columnId !== undefined && !data.columns.some(column => column.id === columnId)) throw invalidManagement();
    return data;
  });
  const old = editor.data?.columns.find(column => column.id === columnId);
  const [draft, setDraft] = useState<{ title: string; color: string }>();
  useEffect(() => { if (editor.data) setDraft(previous => previous ?? { title: old?.title ?? '', color: old?.color ?? '' }); }, [editor.data, old]);
  const title = draft?.title.trim() ?? '', color = draft?.color.trim() ?? '';
  const valid = !!draft && !!editor.data && !!title && managementText(title, 1024) && (!color || /^#[a-fA-F0-9]{6}$/.test(color)) &&
    (old ? old.title !== title || old.color !== color : editor.data.columns.length < 20 && !editor.data.columns.some(column => column.title === title));
  return <EditorFrame title={columnId ? '编辑看板列' : '新增看板列'} editor={editor} write={write} close={close}>
    {old && <p className="muted">当前列　{old.title} · {old.color || '无标记颜色'}</p>}
    {draft && <>
      <label>列名称<input value={draft.title} onChange={event => { editor.confirm(false); setDraft({ ...draft, title: event.target.value }); }} /></label>
      <label>列颜色 <small>可留空，或填写 #3178c6</small><input value={draft.color} maxLength={7} onChange={event => { editor.confirm(false); setDraft({ ...draft, color: event.target.value }); }} /></label>
      <Confirm editor={editor} label={columnId ? '保存列修改' : '确认新增列'} valid={valid} submit={() => {
        void editor.submit<ProjectColumnResult>(path + (columnId ? '/' + columnId : ''), { title, color },
          { operation: columnId ? 'column-update' : 'column-create', projectId: project.id, number: columnId, name: title },
          value => {
            const next = checkColumn(value?.column);
            return validVersion(value.revision) && value.nonAtomic === true && next.title === title && next.color === color &&
              (old ? next.id === old.id && next.default === old.default && next.sorting === old.sorting
                : !next.default && !editor.data!.columns.some(column => column.id === next.id));
          }, `${columnId ? '已更新' : '已新增'}「${title}」列。`, columnId ? 'PATCH' : 'POST');
      }} />
    </>}
  </EditorFrame>;
}

export function DefaultColumnEditor(props: EditorProps & { project: RepositoryProject }) {
  const { project, repo, write, close } = props, path = base(repo, project.id) + '/columns/default';
  const editor = useBoardEditor(props, 'default-' + project.id, async signal => {
    const value = checkColumnContext(await observe<ProjectColumnsManagement>(path + '/manage', signal), project.id);
    if (value.columns.filter(column => column.default).length > 1) throw invalidManagement();
    return value;
  });
  const [selected, setSelected] = useState('');
  const columns = editor.data?.columns ?? [], target = columns.find(column => String(column.id) === selected && !column.default);
  return <EditorFrame title="设置默认列" editor={editor} write={write} close={close}>
    <p className="muted">当前默认列　{columns.find(column => column.default)?.title || '未设置'}</p>
    <CompactSelect label="新默认列" value={selected} options={[{ value: '', label: '选择任务列' },
      ...columns.map(column => ({ value: String(column.id), label: column.title || '#' + column.id, disabled: column.default }))]}
      onChange={value => { editor.confirm(false); setSelected(value); }} />
    <Confirm editor={editor} label="确认设置默认列" valid={!!target} submit={() => {
      if (!target) return;
      void editor.submit<ProjectColumnDefaultResult>(path + '/' + target.id, {},
        { operation: 'column-default', number: target.id, projectId: project.id, name: target.title },
        value => {
          const next = checkColumn(value?.column);
          const checked = checkColumnContext({ project, columns: value.columns, revision: value.revision, nonAtomic: value.nonAtomic }, project.id);
          return next.id === target.id && next.default && checked.columns.length === columns.length &&
            checked.columns.every((column, index) => column.id === columns[index].id && column.title === columns[index].title
              && column.color === columns[index].color && column.sorting === columns[index].sorting && column.default === (column.id === target.id));
        }, `已将「${target.title}」设为默认列。`);
    }} />
  </EditorFrame>;
}

export function ColumnOrderEditor(props: EditorProps & { project: RepositoryProject }) {
  const { project, repo, write, close } = props, path = base(repo, project.id) + '/columns';
  const editor = useBoardEditor(props, 'order-' + project.id, async signal => {
    const read = async (full: boolean) => ({
      ...checkColumnContext(await observe<ProjectColumnsManagement>(path + (full ? '/permutation/manage' : '/order/manage'), signal), project.id), full,
    });
    try { return await read(true); }
    catch (error) { if (!boardFlagOff(error, 'PROJECT_COLUMN_PERMUTATION_DISABLED')) throw error; return read(false); }
  });
  const [order, setOrder] = useState<number[]>(), [selected, setSelected] = useState(''), [rank, setRank] = useState('');
  const columns = editor.data?.columns ?? [], initial = columns.map(column => column.id);
  const desired = order && order.length === initial.length && order.every(id => initial.includes(id)) ? order : initial;
  const target = columns.find(column => String(column.id) === selected);
  const validRank = !!target && /^-?\d{1,3}$/.test(rank) && Number(rank) >= -128 && Number(rank) <= 127 && Number(rank) !== target.sorting;
  const full = !!editor.data?.full;
  function move(index: number, to: number) {
    const updated = [...desired];
    [updated[index], updated[to]] = [updated[to], updated[index]];
    editor.confirm(false); setOrder(updated);
  }
  return <EditorFrame title="调整列顺序" editor={editor} write={write} close={close}>
    {full ? <ol className="board-column-order">{desired.map((id, index) => {
      const column = columns.find(item => item.id === id)!;
      return <li key={id}><strong>{column.title || '#' + id}</strong>
        <button type="button" className="text-link" aria-label={`上移 ${column.title || '#' + id}`} disabled={index === 0} onClick={() => move(index, index - 1)}>上移</button>
        <button type="button" className="text-link" aria-label={`下移 ${column.title || '#' + id}`} disabled={index + 1 >= desired.length} onClick={() => move(index, index + 1)}>下移</button></li>;
    })}</ol> : <>
      <p className="muted">此环境提供单列排序。数值越小越靠前。</p>
      <CompactSelect label="选择要排序的列" value={selected} options={[{ value: '', label: '选择任务列' },
        ...columns.map(column => ({ value: String(column.id), label: `${column.title} · ${column.sorting}` }))]}
        onChange={value => { editor.confirm(false); setSelected(value); setRank(String(columns.find(column => String(column.id) === value)?.sorting ?? '')); }} />
      <label>排序值<input type="number" min={-128} max={127} value={rank} disabled={!target} onChange={event => { editor.confirm(false); setRank(event.target.value); }} /></label>
    </>}
    <Confirm editor={editor} label="确认列顺序" valid={full ? desired.some((id, index) => initial[index] !== id) : validRank}
      submit={() => { if (full) void editor.submit<ProjectColumnsManagement>(path + '/permutation', { columnIds: desired },
        { operation: 'column-order', projectId: project.id, name: project.title },
        value => {
          const checked = checkColumnContext(value, project.id);
          return checked.columns.length === desired.length && checked.columns.every((column, index) => {
            const before = columns.find(item => item.id === column.id);
            return column.id === desired[index] && column.sorting === index && !!before && before.title === column.title && before.color === column.color && before.default === column.default;
          });
        }, '已更新看板列顺序。');
      else if (target && validRank) void editor.submit<ProjectColumnOrderResult>(path + '/order/' + target.id, { sorting: Number(rank) },
        { operation: 'column-order', projectId: project.id, number: target.id, name: target.title },
        value => { const column = checkColumn(value?.column); return validVersion(value.revision) && value.nonAtomic === true &&
          column.id === target.id && column.sorting === Number(rank) && column.title === target.title && column.color === target.color && column.default === target.default; },
        `已更新「${target.title}」的排序。`);
      }} />
  </EditorFrame>;
}

export function CardPlacementEditor(props: EditorProps & { project: RepositoryProject; action: CardAction }) {
  const { action, project, close } = props;
  const [numberText, setNumberText] = useState(action.number ? String(action.number) : ''), [number, setNumber] = useState(action.number);
  const candidate = Number(numberText), valid = /^[1-9]\d*$/.test(numberText) && positiveId(candidate);
  return number ? <CardPlacementDetails key={number} {...props} number={number} /> :
    <section className="board-manage-panel" aria-label="添加现有任务">
      <header><h3>添加现有任务</h3><button type="button" className="text-link" onClick={close}>关闭操作</button></header>
      <p className="muted">输入本仓库中问题或修改审核的编号。</p>
      <label>任务编号 <input inputMode="numeric" value={numberText} onChange={event => setNumberText(event.target.value)} /></label>
      <button type="button" className="button secondary small" disabled={!valid} onClick={() => setNumber(candidate)}>核对任务</button>
    </section>;
}

function CardPlacementDetails(props: EditorProps & { project: RepositoryProject; action: CardAction; number: number }) {
  const { action, project, number, repo, write, close } = props, path = base(repo, project.id) + '/cards/' + number;
  const editor = useBoardEditor(props, `card-${project.id}-${number}-${!!action.detach}`, async signal => checkCardContext(
    await observe<ProjectCardPlacementManagement>(path + (action.detach ? '/detach/manage' : '/manage'), signal), project.id, number, action.card));
  const [selected, setSelected] = useState('');
  const current = editor.data, detach = !!action.detach;
  const target = current?.columns.find(column => String(column.id) === selected && column.id !== current.columnId);
  const valid = !!current && (detach ? current.columnId !== null : !!target);
  return <EditorFrame title={detach ? '移出任务' : current?.columnId == null ? '添加现有任务' : '移动任务'} editor={editor} write={write} close={close}>
    {current && <>
      <p><strong>{current.card.kind === 'issue' ? '问题' : '修改审核'} #{number} · {current.card.title}</strong></p>
      <p className="muted">当前任务列　{current.columns.find(column => column.id === current.columnId)?.title || '未绑定此看板'}</p>
      {detach ? <p className="muted">移出后会保留问题或修改审核及其内容。</p> :
        <CompactSelect label="目标任务列" value={selected} options={[{ value: '', label: '选择目标列' },
          ...current.columns.map(column => ({ value: String(column.id), label: column.title || '#' + column.id, disabled: current.columnId === column.id }))]}
          onChange={value => { editor.confirm(false); setSelected(value); }} />}
      <Confirm editor={editor} label={detach ? '确认移出任务' : '确认放入目标列'} valid={valid} submit={() => {
        if (!valid) return;
        const operation = detach ? 'detach' : current.columnId === null ? 'attach' : 'move', columnId = target?.id ?? null;
        void editor.submit<ProjectCardPlacementResult | { card: ProjectCardPlacementResult['card']; columnId: null; revision: string; nonAtomic: true }>(
          path + (detach ? '/detach' : '/placement'), { action: operation, ...(!detach ? { columnId } : {}) },
          { operation: 'card-' + operation, name: `#${number} ${current.card.title}`, projectId: project.id, number, cardId: current.card.id, cardKind: current.card.kind },
          value => { const found = checkProjectCard(value?.card, number, current.card); return found.title === current.card.title && found.state === current.card.state &&
            value.columnId === (detach ? null : columnId) && value.nonAtomic === true && validVersion(value.revision); },
          detach ? `已将 #${number} 移出看板。` : `已将 #${number} 放入「${target!.title}」。`);
      }} />
    </>}
  </EditorFrame>;
}

export function ProjectBoardEditor(props: EditorProps & { project: RepositoryProject; action: BoardAction }) {
  const { action } = props;
  if (action.kind === 'project') return <ProjectDefinitionEditor {...props} />;
  if (action.kind === 'column') return <ColumnMetadataEditor {...props} columnId={action.columnId} />;
  if (action.kind === 'default') return <DefaultColumnEditor {...props} />;
  if (action.kind === 'order') return <ColumnOrderEditor {...props} />;
  return <CardPlacementEditor {...props} action={action} />;
}
