import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { missing, PortalError, type Identity } from './domain';
import { metadataFlag, metadataId, metadataInput, metadataInvalid, type MetadataAccess } from './issue-metadata';
import { parseNativeReviewJSON } from './native-review-thread-contract';
import { projectsActor } from './projects-read';
import { openMembershipSession } from './project-membership-reliable';
import { consumeProjectEventPage, projectEventStream } from './project-event-consumer';
import { ProjectEventStore } from './project-event-store';
import { ProjectCustomFields, projectFieldDate, projectFieldId, projectFieldChanged, projectMultiSelectGuard, projectIterationsGuard, projectRecurringGuard } from './project-custom-fields';
import { projectFormulasGuard } from './project-formulas';
import { projectRequiredGuard } from './project-required';
import { calculateProjectBurndown } from './project-burndown';
import type { ProjectBurndownRequest, ProjectBurndownPreview } from '../shared/project-burndown';

const changed = () => new PortalError(409, 'PROJECT_BURNDOWN_CHANGED', '燃尽读取期间原生事实、成员、字段或消费位置已变化，请重新读取；不会返回旧图表。');
function resolved(file: string) {
  const absolute = path.resolve(file); let parent = absolute;
  while (!existsSync(parent)) { const next = path.dirname(parent); if (next === parent) throw Error('Cannot resolve burndown database path'); parent = next; }
  return path.resolve(realpathSync(parent), path.relative(parent, absolute));
}
function input(raw: unknown): ProjectBurndownRequest {
  const v = metadataInput(raw, ['from', 'to', 'metric']), from = projectFieldDate(v.from), to = projectFieldDate(v.to), m = metadataInput(v.metric, ['type', 'fieldId']);
  if (Date.parse(from) > Date.parse(to) || Date.parse(to) > Math.floor(Date.now() / 86400000) * 86400000 || (Date.parse(to) - Date.parse(from)) / 86400000 >= 366) throw metadataInvalid();
  if (m.type === 'field') return { from, to, metric: { type: 'field', fieldId: projectFieldId(m.fieldId) } };
  if (m.type !== 'count' && m.type !== 'native-estimate' || Object.hasOwn(m, 'fieldId')) throw metadataInvalid();
  return { from, to, metric: { type: m.type } };
}
export function projectBurndownRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { env: NodeJS.ProcessEnv; staticRoots: string[]; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess> }) {
  const enabled = metadataFlag(options.env, 'WEB_PROJECTS_BURNDOWN_ENABLED');
  if (enabled && ['READ', 'VIEW', 'VIEW_LOGIC', 'CUSTOM_FIELDS', 'MEMBERSHIP'].some(k => options.env['WEB_PROJECTS_' + k + '_ENABLED'] !== 'true')) throw Error('WEB_PROJECTS_BURNDOWN_ENABLED requires Projects read/view/logic/custom fields/membership');
  const features = Object.fromEntries(['MULTI_SELECT', 'ITERATIONS', 'RECURRING', 'FORMULAS', 'REQUIRED'].map(k => [k, metadataFlag(options.env, 'WEB_PROJECTS_' + k + '_ENABLED')]));
  let events: ProjectEventStore | undefined, fields: ProjectCustomFields | undefined;
  if (enabled) {
    const files = ['PROJECT_BURNDOWN_DB_PATH', 'PROJECT_FIELDS_DB_PATH'].map(key => {
      const file = options.env[key]; if (!file || !path.isAbsolute(file)) throw Error('Burndown requires explicit absolute persistent ' + key);
      const target = resolved(file);
      for (const root of ['public', 'dist', ...options.staticRoots]) { const rel = path.relative(resolved(root), target); if (!rel || rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)) throw Error('Burndown databases must not be publicly served'); }
      for (const [name, value] of Object.entries(options.env)) if (name !== key && name.endsWith('_DB_PATH') && value && value !== ':memory:' && path.relative(resolved(value), target) === '') throw Error('Burndown databases require distinct dedicated database paths');
      return file;
    });
    if (adapter instanceof GiteaAdapter) {
      for (const file of files) mkdirSync(path.dirname(file), { recursive: true });
      events = new ProjectEventStore(files[0]); try { fields = new ProjectCustomFields(files[1], adapter.config.giteaUrl); } catch (error) { events.close(); throw error; }
      app.addHook('onClose', async () => { fields?.close(); events?.close(); });
    }
  }
  app.register(async scope => {
    scope.removeContentTypeParser('application/json'); scope.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 4096 }, (_r, body, done) => {
      try { done(null, parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(body as Buffer))); } catch { done(metadataInvalid()); }
    });
    scope.post('/api/portal/v1/repos/:id/projects/:projectId/burndown/preview', { bodyLimit: 4096 }, async r => {
      const identity = await options.current(r), bound = projectsActor(identity);
      if (!enabled) throw new PortalError(503, 'PROJECT_BURNDOWN_DISABLED', '当前环境未开放真实历史燃尽。');
      if (!(adapter instanceof GiteaAdapter) || !events || !fields) throw new PortalError(422, 'UNSUPPORTED_PROJECT', '演示环境不模拟真实历史燃尽。');
      metadataInput(r.query, []); const request = input(r.body), params = r.params as Record<string, string>, id = metadataId(params.id), project = metadataId(params.projectId);
      const check = (current: Identity) => { if (projectsActor(identity) !== bound || projectsActor(current) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '当前燃尽读取身份或凭据已变化。'); };
      const access: MetadataAccess = async repo => { check(identity); const current = await options.access(r, repo); check(current.identity); return current; };
      const s = await openMembershipSession(adapter, id, project, access), repo = await s.fresh(), stream = projectEventStream(adapter.config.giteaUrl, repo, identity.user.id), fieldScope = { key: JSON.stringify([id, repo.ownerId, repo.owner, repo.name]), projectId: project };
      const drain = async () => {
        for (let page = 0; page < 100; page++) { const next = await consumeProjectEventPage(adapter, id, access, events!); if (next.caughtUp) return events!.history(stream, next.version); }
        throw new PortalError(413, 'PROJECT_BURNDOWN_CATCHUP_LIMIT', '尚未完整追平原生历史，未返回部分图表；不会重新基线。');
      };
      await drain(); const history = await drain(), sql = request.metric.type === 'field' ? fields.history(fieldScope) : undefined;
      if (sql) for (const definitions of [sql.baseline.state.fields, ...sql.events.flatMap(e => e.delta.fields ? [e.delta.fields.after] : [])]) {
        const state = { revision: 0, cards: {}, fields: definitions }; projectMultiSelectGuard(state, features.MULTI_SELECT); projectIterationsGuard(state, features.ITERATIONS); projectRecurringGuard(state, features.RECURRING); projectFormulasGuard(state, features.FORMULAS); projectRequiredGuard(state, features.REQUIRED);
      }
      const calculated = calculateProjectBurndown(history, project, request, sql), native = (await s.observe([0])).contexts[0], current = calculated.current, p = current.project;
      if (!native.exists) throw missing();
      if (!p || !native.project || !isDeepStrictEqual([p.id, p.repo_id, p.title, p.description_sha256, p.creator_id, p.is_closed, p.template_type, p.card_type], [native.project.id, native.project.repository_id, native.project.title, createHash('sha256').update(native.project.description).digest('hex'), native.project.creator_id, native.project.is_closed, native.project.template_type, native.project.card_type]) || !isDeepStrictEqual(current.members.map(m => [m.id, m.issue_id, m.project_id, m.column_id, m.sorting]), native.members.map(m => [m.id, m.issue_id, m.project_id, m.stored_column_id, m.sorting])) || !isDeepStrictEqual(current.issues.map(i => [i.id, i.index, i.is_pull, i.is_closed]), native.issues.map(i => [i.issue.id, i.issue.number, i.issue.kind === 'pull', i.issue.state === 'closed']))) throw changed();
      const final = await drain(); if (!isDeepStrictEqual(final.head, history.head)) throw changed();
      await s.fresh(); check(identity);
      if (sql && fields.revision(fieldScope) !== sql.head.revision) throw projectFieldChanged();
      const last = events.history(stream, final.checkpoint.version); if (!isDeepStrictEqual(last.head, history.head)) throw changed();
      return { chart: calculated.chart, currentObservation: { native: 'fresh-caught-up-feed-and-guarded-membership', ...(sql ? { fieldRevision: sql.head.revision } : {}), nonAtomic: true } } satisfies ProjectBurndownPreview;
    });
  });
}
