import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import type { OrganizationInvitation } from '../shared/management';
import { PortalError } from './domain';

const conflict = () => new PortalError(409, 'INVITATION_CONTEXT_CHANGED', '邀请状态已变化、已过期或已有待处理邀请，请刷新核对。');
export class OrganizationInvitations {
  private db: DatabaseSync;
  constructor(path: string, origin: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS org_invitation_origin(origin TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS org_invitations(id TEXT PRIMARY KEY,issuer INTEGER NOT NULL,recipient INTEGER NOT NULL,org INTEGER NOT NULL,team INTEGER NOT NULL,state TEXT NOT NULL,data TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS org_invitation_active ON org_invitations(org,team,recipient) WHERE state IN ('pending','accepted','applying','uncertain');`);
    const stored = this.db.prepare('SELECT origin FROM org_invitation_origin LIMIT 1').get();
    if (stored && stored.origin !== origin) { this.db.close(); throw Error('Organization invitation database belongs to another Gitea origin'); }
    this.db.prepare('INSERT OR IGNORE INTO org_invitation_origin VALUES(?)').run(origin);
  }
  close() { this.db.close(); }
  get(id: string): OrganizationInvitation | undefined {
    const row = this.db.prepare('SELECT data FROM org_invitations WHERE id=?').get(id); return row ? JSON.parse(String(row.data)) : undefined;
  }
  list(actor: number, sent: boolean, page: number) {
    const rows = this.db.prepare(`SELECT data FROM org_invitations WHERE ${sent ? 'issuer' : 'recipient'}=? ORDER BY rowid DESC LIMIT 21 OFFSET ?`).all(actor, (page - 1) * 20);
    return { items: rows.slice(0, 20).map(row => JSON.parse(String(row.data)) as OrganizationInvitation), page, hasMore: rows.length > 20 };
  }
  create(value: Omit<OrganizationInvitation, 'id' | 'state' | 'createdAt' | 'expiresAt'>) {
    const total = this.db.prepare("SELECT COUNT(*) AS n FROM org_invitations WHERE issuer=? AND state IN ('pending','accepted','applying','uncertain')").get(value.issuer.id)!;
    if (Number(total.n) >= 1000) throw new PortalError(429, 'INVITATION_LIMIT', '待处理邀请已达上限，请先处理已有邀请。');
    const result: OrganizationInvitation = { ...value, id: randomUUID(), state: 'pending', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 7 * 86400000).toISOString() };
    try { this.db.prepare('INSERT INTO org_invitations VALUES(?,?,?,?,?,?,?)').run(result.id, result.issuer.id, result.recipient.id, result.org.id, result.team.id, result.state, JSON.stringify(result)); }
    catch (error) { if ((error as { code?: string }).code === 'ERR_SQLITE_ERROR' && String(error).includes('UNIQUE')) throw conflict(); throw error; }
    return result;
  }
  transition(id: string, from: OrganizationInvitation['state'], to: OrganizationInvitation['state']) {
    const item = this.get(id); if (!item || item.state !== from || ['accepted', 'applying'].includes(to) && Date.parse(item.expiresAt) <= Date.now()) throw conflict();
    const next = { ...item, state: to };
    if (!this.db.prepare('UPDATE org_invitations SET state=?,data=? WHERE id=? AND state=?').run(to, JSON.stringify(next), id, from).changes) throw conflict(); return next;
  }
}
