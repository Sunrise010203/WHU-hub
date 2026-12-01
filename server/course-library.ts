import { randomUUID } from 'node:crypto';
import type { CourseLibrary, CourseTip, CourseTips } from '../shared/campus';
import type { CampusStore } from './campus-store';
import { campusBody, campusText } from './campus-routes';
import { missing, PortalError } from './domain';

export const courseId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const invalid = () => new PortalError(400, 'INVALID_COURSE_LIBRARY', '请核对踩坑库操作、版本与确认状态。');

export async function changeCourseLibrary(store: CampusStore, taskId: string, raw: unknown, actor: { id: number; login: string; owner: boolean }, lookup: (login: string) => Promise<{ id: number; login: string }>) {
  const common = ['action', 'revision', 'confirm'];
  const body = campusBody(raw, [...common, 'label', 'login', 'id', 'signature', 'reason', 'guidance', 'reference']);
  if (body.confirm !== true || typeof body.revision !== 'string' || body.revision !== '' && !courseId.test(body.revision)) throw invalid();
  const current = store.courseLibrary(taskId);
  if (!actor.owner && !current.assistants.some(user => user.id === actor.id)) throw missing();
  if (current.revision !== body.revision) throw new PortalError(409, 'COURSE_VERSION_CHANGED', '踩坑库已经变化，请刷新后重新核对。');
  const next: CourseLibrary = { ...current, revision: randomUUID() };
  const fields = (...keys: string[]) => campusBody(body, [...common, ...keys]);
  if (body.action === 'experiment') {
    if (!actor.owner) throw missing();
    fields('label');
    next.label = campusText(body.label, 80); next.version = randomUUID(); next.tips = [];
  } else if (body.action === 'grant') {
    if (!actor.owner) throw missing();
    fields('login');
    if (typeof body.login !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(body.login) || current.assistants.length >= 20) throw invalid();
    const assistant = await lookup(body.login);
    if (assistant.id === actor.id || current.assistants.some(user => user.id === assistant.id)) throw invalid();
    next.assistants = [...current.assistants, assistant];
  } else if (body.action === 'revoke') {
    if (!actor.owner) throw missing();
    fields('id');
    if (!current.assistants.some(user => user.id === body.id)) throw invalid();
    next.assistants = current.assistants.filter(user => user.id !== body.id);
  } else if (body.action === 'publish' || body.action === 'withdraw') {
    if (!current.version) throw invalid();
    const existing = current.tips.find(tip => tip.id === body.id);
    if (body.id !== undefined && !existing || existing?.withdrawn) throw invalid();
    const audit = { author: actor.login, updatedAt: new Date().toISOString() };
    let tip: CourseTip;
    if (body.action === 'withdraw') {
      fields('id'); if (!existing) throw invalid();
      tip = { ...existing, ...audit, withdrawn: true };
    } else {
      fields('id', 'signature', 'reason', 'guidance', 'reference');
      if (current.tips.length >= 40 && !existing || body.reference !== 'instructions' && body.reference !== 'criteria') throw invalid();
      const signature = campusText(body.signature, 200);
      if (signature.replace(/\s/g, '').length < 3 || /[\x00-\x1f\x7f]/.test(signature)) throw invalid();
      tip = { id: existing?.id || randomUUID(), ...audit, signature, reason: campusText(body.reason, 600), guidance: campusText(body.guidance, 1400), reference: body.reference, withdrawn: false };
    }
    next.tips = existing ? current.tips.map(value => value.id === tip.id ? tip : value) : [...current.tips, tip];
  } else throw invalid();
  store.saveCourseLibrary(taskId, next, current.revision);
  return next;
}

export function courseTips(library: CourseLibrary, taskId: string, repoId: number, version: string): CourseTips {
  if (library.version !== version) throw new PortalError(409, 'COURSE_VERSION_CHANGED', '此实验版本已变化，请从门户重新接收作业。');
  return { taskId, repositoryId: repoId, version, label: library.label, tips: library.tips.filter(tip => !tip.withdrawn).map(tip => ({
    id: tip.id, signature: tip.signature, reason: tip.reason, guidance: tip.guidance, author: tip.author, path: `/teaching/${taskId}#course-${tip.reference}`,
  })) };
}
