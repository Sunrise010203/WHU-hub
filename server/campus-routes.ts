import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { CampusReview, CampusSubmissionDetail, CampusTask } from '../shared/campus';
import type { Repository } from '../shared/contracts';
import { CampusStore } from './campus-store';
import { missing, PortalError, validCommit, validPath, type Identity, type RepositoryAdapter } from './domain';
import { isProjectTextPath } from './project-context';

export function campusBody(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) throw new PortalError(400, 'INVALID_CAMPUS_INPUT', '请求字段无效。');
  return value as Record<string, unknown>;
}
export function campusText(value: unknown, max: number, empty = false): string {
  if (typeof value !== 'string' || value.length > max || !empty && !value.trim() || /\x00/.test(value)) throw new PortalError(400, 'INVALID_CAMPUS_INPUT', `请输入${empty ? '不超过' : '1 到'} ${max} 字符的内容。`);
  return value.trim();
}
export function campusPage(request: FastifyRequest) {
  const page = (request.query as Record<string, unknown>).page ?? '1';
  if (typeof page !== 'string' || !/^[1-9]\d{0,4}$/.test(page)) throw new PortalError(400, 'INVALID_QUERY', '页码无效。');
  return Number(page);
}
export function campusRepoId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw new PortalError(400, 'INVALID_REPO', '请选择有效项目。');
  return value;
}
export function createCampusStore(env: NodeJS.ProcessEnv, mode: 'demo' | 'gitea') {
  const path = env.CAMPUS_DB_PATH || (mode === 'demo' || env.NODE_ENV === 'test' ? ':memory:' : resolve('.runtime/campus.sqlite'));
  if (path !== ':memory:') {
    for (const dir of ['dist', 'public']) { const rel = relative(resolve(dir), resolve(path)); if (!rel || !rel.startsWith('..') && !isAbsolute(rel)) throw new Error('Campus database must not be inside a static directory'); }
    mkdirSync(dirname(resolve(path)), { recursive: true });
  }
  return new CampusStore(path);
}
export function campusRoutes(app: FastifyInstance, adapter: RepositoryAdapter, store: CampusStore, options: {
  env: NodeJS.ProcessEnv; mode: 'demo' | 'gitea'; requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
}) {
  const teacherLogins = new Set((options.mode === 'demo' ? 'zhou' : options.env.CAMPUS_TEACHER_LOGINS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean));
  const isTeacher = (identity: Identity) => teacherLogins.has(identity.user.login.toLowerCase());
  const teacher = (identity: Identity) => { if (!isTeacher(identity)) throw new PortalError(403, 'TEACHER_REQUIRED', '仅管理员配置的教师可执行此操作。'); };
  const student = (identity: Identity) => { if (isTeacher(identity)) throw new PortalError(403, 'STUDENT_REQUIRED', '请使用学生身份参与和提交。'); };
  const accessTask = (identity: Identity, id: string) => {
    const task = store.task(id);
    if (!task || task.kind === 'assignment' && !(isTeacher(identity) && task.teacher.id === identity.user.id) && !task.students.includes(identity.user.login.toLowerCase())) throw missing();
    return task;
  };
  const ownTask = (identity: Identity, task: CampusTask) => { teacher(identity); if (task.teacher.id !== identity.user.id) throw missing(); };
  const openTask = (task: CampusTask) => { if (task.closed || task.deadline && Date.parse(task.deadline) <= Date.now()) throw new PortalError(409, 'TASK_CLOSED', '该任务已关闭或超过截止时间。'); };
  const submission = (identity: Identity, id: string) => {
    const value = store.submission(id);
    if (!value) throw missing();
    const task = accessTask(identity, value.taskId);
    if (value.student.id !== identity.user.id && !(isTeacher(identity) && task.teacher.id === identity.user.id)) throw missing();
    return { value, task };
  };
  app.get('/api/portal/v1/campus/me', async request => ({ role: isTeacher(await options.requireUser(request)) ? 'teacher' : 'student' }));
  app.get('/api/portal/v1/campus/tasks', async request => {
    const identity = await options.requireUser(request), kind = (request.query as Record<string, unknown>).kind ?? 'assignment';
    if (kind !== 'assignment' && kind !== 'challenge') throw new PortalError(400, 'INVALID_KIND', '任务分类无效。');
    return store.tasks(identity.user, kind, campusPage(request), isTeacher(identity));
  });
  app.post('/api/portal/v1/campus/tasks', { bodyLimit: 64 * 1024 }, async (request, reply) => {
    const identity = await options.requireUser(request); teacher(identity);
    const body = campusBody(request.body, ['kind', 'title', 'description', 'criteria', 'students', 'deadline']);
    if (body.kind !== 'assignment' && body.kind !== 'challenge') throw new PortalError(400, 'INVALID_KIND', '任务分类无效。');
    if (!Array.isArray(body.students) || body.students.length > 200 || body.students.some(login => typeof login !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/.test(login))) throw new PortalError(400, 'INVALID_STUDENTS', '学生用户名列表无效，最多 200 人。');
    const students = [...new Set(body.students.map(login => login.toLowerCase()))];
    if (body.kind === 'assignment' && !students.length || body.kind === 'challenge' && students.length) throw new PortalError(400, 'INVALID_STUDENTS', '作业必须指定学生，榜题面向全体学生，不指定名单。');
    let deadline: string | null = null;
    if (body.deadline !== null) {
      if (typeof body.deadline !== 'string' || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(body.deadline) || !Number.isFinite(Date.parse(body.deadline)) || Date.parse(body.deadline) <= Date.now()) throw new PortalError(400, 'INVALID_DEADLINE', '截止时间必须是带时区的未来时间。');
      deadline = new Date(body.deadline).toISOString();
    }
    const task: CampusTask = { id: randomUUID(), kind: body.kind, title: campusText(body.title, 100), description: campusText(body.description, 5000), criteria: campusText(body.criteria, 2000), students, deadline, teacher: identity.user, createdAt: new Date().toISOString(), closed: false };
    store.createTask(task); return reply.code(201).send(task);
  });
  app.get<{ Params: { id: string } }>('/api/portal/v1/campus/tasks/:id', async request => {
    const identity = await options.requireUser(request), task = accessTask(identity, request.params.id);
    return { task, claimed: store.claimed(task.id, identity.user.id), claims: isTeacher(identity) && task.teacher.id === identity.user.id ? store.claims(task.id, 1).items : [] };
  });
  app.get<{ Params: { id: string } }>('/api/portal/v1/campus/tasks/:id/claims', async request => {
    const identity = await options.requireUser(request), task = accessTask(identity, request.params.id); ownTask(identity, task);
    return store.claims(task.id, campusPage(request));
  });
  app.patch<{ Params: { id: string } }>('/api/portal/v1/campus/tasks/:id', async request => {
    const identity = await options.requireUser(request), task = accessTask(identity, request.params.id); ownTask(identity, task);
    const body = campusBody(request.body, ['closed']);
    if (typeof body.closed !== 'boolean') throw new PortalError(400, 'INVALID_STATE', '关闭状态无效。');
    return store.closeTask(task, body.closed);
  });
  app.post<{ Params: { id: string } }>('/api/portal/v1/campus/tasks/:id/claim', async request => {
    const identity = await options.requireUser(request), task = accessTask(identity, request.params.id); student(identity); openTask(task);
    campusBody(request.body, []);
    if (task.kind !== 'challenge') throw new PortalError(400, 'NOT_CHALLENGE', '课程作业无需揭榜。');
    store.claim(task.id, identity.user); return { claimed: true };
  });
  app.get<{ Params: { id: string } }>('/api/portal/v1/campus/repos/:id/files', async request => {
    const id = campusRepoId(Number(request.params.id)), { identity, repo } = await options.access(request, id);
    if (!repo.permissions.write) throw new PortalError(403, 'WRITE_REQUIRED', '只能提交自己有写入权限的项目。');
    const commit = validCommit((request.query as Record<string, unknown>).commit), snapshot = await adapter.snapshot(identity, id, commit);
    if (snapshot.truncated) throw new PortalError(413, 'SNAPSHOT_TOO_LARGE', '项目文件清单过大，请使用更小的提交仓库。');
    const items = snapshot.entries.filter(entry => entry.type === 'file' && isProjectTextPath(entry.path) && entry.size <= 128 * 1024);
    const final = await options.access(request, id);
    if (final.identity.user.id !== identity.user.id || !final.repo.permissions.write) throw missing();
    return { items, commitSha: commit };
  });
  app.get<{ Params: { id: string } }>('/api/portal/v1/campus/tasks/:id/submissions', async request => {
    const identity = await options.requireUser(request), task = accessTask(identity, request.params.id);
    return store.submissions(task.id, task.teacher.id === identity.user.id && isTeacher(identity) ? null : identity.user.id, campusPage(request));
  });
  app.post<{ Params: { id: string } }>('/api/portal/v1/campus/tasks/:id/submissions', { bodyLimit: 512 * 1024 }, async (request, reply) => {
    const identity = await options.requireUser(request), task = accessTask(identity, request.params.id); student(identity);
    const body = campusBody(request.body, ['requestId', 'repositoryId', 'commitSha', 'paths', 'note', 'confirm']);
    if (body.confirm !== true || typeof body.requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.requestId)) throw new PortalError(400, 'CONFIRM_REQUIRED', '请核对版本和文件，并确认向发布教师提交这些内容。');
    const repositoryId = campusRepoId(body.repositoryId), commitSha = validCommit(body.commitSha), note = campusText(body.note, 2000, true);
    if (!Array.isArray(body.paths) || !body.paths.length || body.paths.length > 50) throw new PortalError(400, 'INVALID_FILES', '请选择 1 到 50 个文本文件。');
    const paths = [...new Set(body.paths.map(path => validPath(path, false)))].sort();
    if (paths.some(path => !isProjectTextPath(path))) throw new PortalError(400, 'UNSAFE_FILE', '不允许提交敏感配置、依赖目录或不支持的文件。');
    const digest = createHash('sha256').update(JSON.stringify({ task: task.id, repositoryId, commitSha, paths, note })).digest('hex');
    const previous = store.replay(identity.user.id, body.requestId, digest); if (previous) return reply.code(201).send(previous);
    openTask(task);
    if (task.kind === 'challenge' && !store.claimed(task.id, identity.user.id)) throw new PortalError(409, 'CLAIM_REQUIRED', '请先揭榜，再提交成果。');
    const { repo } = await options.access(request, repositoryId);
    if (!repo.permissions.write) throw new PortalError(403, 'WRITE_REQUIRED', '只能提交自己有写入权限的项目。');
    if (task.kind === 'assignment' && repo.visibility !== 'private') throw new PortalError(400, 'ASSIGNMENT_PRIVATE_REQUIRED', '课程作业请使用成员可见项目，不能从校内公开项目提交。');
    const snapshot = await adapter.snapshot(identity, repositoryId, commitSha), files: CampusSubmissionDetail['files'] = [];
    if (snapshot.truncated) throw new PortalError(413, 'SNAPSHOT_TOO_LARGE', '项目文件清单过大，无法确认完整版本。');
    let bytes = 0;
    for (const path of paths) {
      const entry = snapshot.entries.find(entry => entry.path === path && entry.type === 'file');
      if (!entry) throw missing();
      if (!Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > 128 * 1024) throw new PortalError(413, 'FILE_TOO_LARGE', '单个提交文件不得超过 128 KiB。');
      const file = await snapshot.readFile(path);
      if (file.commitSha !== commitSha || file.path !== path || file.binary || file.truncated || file.content === null) throw new PortalError(422, 'INVALID_SNAPSHOT', '只能提交该固定版本下完整的 UTF-8 文本文件。');
      const size = Math.max(file.size, Buffer.byteLength(file.content)); bytes += size;
      if (!Number.isSafeInteger(size) || size < 0 || size > 128 * 1024 || bytes > 512 * 1024) throw new PortalError(413, 'SNAPSHOT_TOO_LARGE', '单文件上限 128 KiB，单次提交合计上限 512 KiB。');
      files.push({ path, content: file.content });
    }
    const final = await options.access(request, repositoryId);
    if (final.identity.user.id !== identity.user.id || !final.repo.permissions.write || task.kind === 'assignment' && final.repo.visibility !== 'private') throw missing();
    openTask(accessTask(identity, task.id));
    const value: CampusSubmissionDetail = { id: randomUUID(), taskId: task.id, student: identity.user, repositoryId, repositoryName: `${repo.owner}/${repo.name}`, commitSha, paths, note, createdAt: new Date().toISOString(), files, reviews: [] };
    return reply.code(201).send(store.submit(value, body.requestId, digest));
  });
  app.get<{ Params: { id: string } }>('/api/portal/v1/campus/submissions/:id', async request => submission(await options.requireUser(request), request.params.id).value);
  app.post<{ Params: { id: string } }>('/api/portal/v1/campus/submissions/:id/reviews', async (request, reply) => {
    const identity = await options.requireUser(request); teacher(identity);
    const { task, value } = submission(identity, request.params.id); ownTask(identity, task);
    const body = campusBody(request.body, ['verdict', 'feedback']);
    if (body.verdict !== 'accepted' && body.verdict !== 'changes_requested') throw new PortalError(400, 'INVALID_VERDICT', '请选择通过或需修改。');
    const review: CampusReview = { id: randomUUID(), teacher: identity.user, verdict: body.verdict, feedback: campusText(body.feedback, 5000), createdAt: new Date().toISOString() };
    store.review(value.id, review); return reply.code(201).send(review);
  });
}
