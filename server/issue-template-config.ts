import { createHash } from 'node:crypto';
import type { IssueTemplateConfig } from '../shared/issue-template-config';
import { PortalError, type Identity } from './domain';
import { MetadataContext } from './issue-metadata';
import { requireManagementGrant } from './management-auth';

const bad = () => new PortalError(502, 'INVALID_ISSUE_TEMPLATE_CONFIG', '代码服务未返回完整有效的Issue模板配置。');
const limit = () => new PortalError(413, 'ISSUE_TEMPLATE_CONFIG_LIMIT', '模板配置超过门户容量限制，不会返回截断结果。');
const changed = () => new PortalError(409, 'ISSUE_TEMPLATE_CONFIG_CHANGED', '模板配置、项目或默认分支已变化，请重新读取。');
const session = () => new PortalError(401, 'SESSION_EXPIRED', '登录身份或授权已变化，请重新登录。');
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
function actor(i: Identity) { requireManagementGrant(i, 'write:user'); return digest([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]); }
function object(v: any, keys: string[]) {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== keys.length || keys.some(k => !Object.hasOwn(v, k))) throw bad(); return v;
}
function text(v: unknown, max: number, multiline = false) {
  if (typeof v !== 'string') throw bad(); if (Buffer.byteLength(v) > max) throw limit();
  if (Buffer.from(v).toString('utf8') !== v || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(v)) throw bad(); return v;
}
export function projectIssueTemplateConfig(raw: any): Pick<IssueTemplateConfig, 'blankIssuesEnabled' | 'contactLinks'> {
  object(raw, ['blank_issues_enabled', 'contact_links']);
  if (typeof raw.blank_issues_enabled !== 'boolean' || !Array.isArray(raw.contact_links)) throw bad();
  if (raw.contact_links.length > 20) throw limit();
  const contactLinks = raw.contact_links.map((v: any) => {
    object(v, ['name', 'url', 'about']);
    const name = text(v.name, 256), about = text(v.about, 2048);
    if (!name.trim()) throw bad();
    if (typeof v.url !== 'string') throw bad(); if (Buffer.byteLength(v.url) > 2048) throw limit();
    const url = v.url;
    let parsed: URL;
    try { parsed = new URL(url); } catch { throw new PortalError(422, 'UNSAFE_ISSUE_CONTACT_LINK', '联系入口必须是显式HTTP(S)链接。'); }
    if (Buffer.from(url).toString('utf8') !== url || url.trim() !== url || /[\x00-\x20\x7f-\x9f\\]/.test(url) || /%(?:0[0-9a-f]|1[0-9a-f]|7f|5c)/i.test(url) || !/^https?:\/\//i.test(url) || !['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password || /^https?:\/\/[^/?#]*@/i.test(url)) throw new PortalError(422, 'UNSAFE_ISSUE_CONTACT_LINK', '联系入口包含不支持或不安全的链接。');
    return { name, url, about };
  });
  return { blankIssuesEnabled: raw.blank_issues_enabled, contactLinks };
}

// Effective native config only: validation cannot detect unknown source keys discarded by Gitea.
export async function issueTemplateConfig(c: MetadataContext): Promise<IssueTemplateConfig> {
  const initial = await c.refresh(), identityKey = actor(initial.identity), branch = initial.repo.defaultBranch;
  if (actor(c.identity) !== identityKey) throw session();
  const access = async () => {
    const { identity, repo } = await c.refresh();
    if (actor(identity) !== identityKey || actor(c.identity) !== identityKey) throw session();
    if (repo.issuesEnabled === false) throw new PortalError(422, 'ISSUE_UNIT_DISABLED', '项目未开启Issue单元。');
    if (repo.issuesEnabled !== true || typeof repo.archived !== 'boolean' || !text(repo.defaultBranch, 255)) throw bad();
    if (repo.defaultBranch !== branch) throw changed();
  };
  const read = async (suffix: string) => {
    await access();
    const r = await c.adapter.request<Uint8Array>(c.root + '/issue_config' + suffix, c.identity, {}, 'bytes');
    await access();
    if (r.status !== 200) throw bad();
    const bytes = Buffer.from(r.data); if (bytes.length > 131072) throw limit();
    const body = bytes.toString('utf8'); if (!Buffer.from(body).equals(bytes)) throw bad();
    try { return JSON.parse(body); } catch { throw bad(); }
  };
  const validate = async () => {
    const v = object(await read('/validate'), ['valid', 'message']);
    if (typeof v.valid !== 'boolean') throw bad(); text(v.message, 16384, true);
    if (!v.valid) throw new PortalError(422, 'ISSUE_TEMPLATE_CONFIG_INVALID', '原生Issue模板配置验证未通过，请修复配置后重新读取。');
    if (v.message !== '') throw bad();
  };
  const observe = async () => { await validate(); const value = projectIssueTemplateConfig(await read('')); await validate(); return value; };
  const a = await observe(), b = await observe(); await access();
  if (digest(a) !== digest(b)) throw changed();
  const repo = initial.repo;
  return { ...b, revision: digest([identityKey, repo.id, repo.ownerId, c.root, repo.visibility, repo.archived, branch, b]), complete: true, nonAtomic: true };
}
