import { createHash } from 'node:crypto';
import type { AccountKey, AccountKeyKind, AccountProfile, AccountSecurity } from '../shared/account';
import { missing, PortalError, type Identity } from './domain';
import { GiteaAdapter } from './gitea';
import { writeFlag, requireManagementGrant } from './management-auth';

export const accountInvalid = () => new PortalError(400, 'INVALID_ACCOUNT_REQUEST', '账户参数无效；仅接受指定资料或公钥字段及明确确认。');
const badResponse = () => new PortalError(502, 'INVALID_ACCOUNT_RESPONSE', '代码服务返回了无效的账户信息。');
const conflict = () => new PortalError(409, 'ACCOUNT_CONFLICT', '账户、资料或公钥已变化，请刷新后重新核对。');
export function accountObject(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !keys.includes(k))) throw accountInvalid();
  return value as Record<string, unknown>;
}
export function accountFlags(env: NodeJS.ProcessEnv) {
  const read = writeFlag(env, 'WEB_ACCOUNT_ENABLED'), write = writeFlag(env, 'WEB_ACCOUNT_WRITE_ENABLED');
  if (write && !read) throw Error('WEB_ACCOUNT_WRITE_ENABLED requires WEB_ACCOUNT_ENABLED=true');
  return { read, write };
}
export function accountPage(raw: unknown) {
  const { page = '1' } = accountObject(raw, ['page']);
  if (typeof page !== 'string' || !/^[1-9]\d*$/.test(page) || Number(page) > 10000) throw accountInvalid();
  return Number(page);
}
export function accountId(raw: unknown) {
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw accountInvalid();
  return Number(raw);
}
const digest = (raw: unknown) => createHash('sha256').update(JSON.stringify(raw)).digest('hex');
const text = (raw: unknown, max: number) => {
  if (typeof raw !== 'string' || raw.length > max || Buffer.from(raw).toString('utf8') !== raw || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(raw)) throw accountInvalid();
  return raw;
};
const fields = { fullName: 'full_name', description: 'description', location: 'location', website: 'website', hideEmail: 'hide_email', hideActivity: 'hide_activity' } as const;
function changes(raw: unknown) {
  const input = accountObject(raw, Object.keys(fields)), result: Record<string, string | boolean> = {};
  if (!Object.keys(input).length) throw accountInvalid();
  for (const [key, value] of Object.entries(input)) {
    if (key === 'hideEmail' || key === 'hideActivity') { if (typeof value !== 'boolean') throw accountInvalid(); result[fields[key]] = value; }
    else {
      const s = text(value, key === 'description' ? 1024 : key === 'website' ? 255 : 100);
      if (key === 'website' && s) {
        let url: URL; try { url = new URL(s); } catch { throw accountInvalid(); }
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || /\s/.test(s)) throw accountInvalid();
      }
      result[fields[key as keyof typeof fields]] = s;
    }
  }
  return result;
}
function nativeProfile(raw: any): AccountProfile {
  if (!raw || typeof raw !== 'object' || Object.values(fields).some(k => typeof raw[k] !== (k.startsWith('hide_') ? 'boolean' : 'string'))) throw badResponse();
  const result = { fullName: raw.full_name, description: raw.description, location: raw.location, website: raw.website, hideEmail: raw.hide_email, hideActivity: raw.hide_activity };
  return { ...result, revision: digest(result) };
}
function revision(raw: unknown) { if (typeof raw !== 'string' || !/^[a-f0-9]{64}$/.test(raw)) throw accountInvalid(); return raw; }
function sshKey(raw: unknown) {
  const s = text(raw, 16 * 1024).trim(), match = /^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(?:256|384|521)) ([A-Za-z0-9+/]+={0,2})(?: [^\r\n]*)?$/.exec(s);
  if (!match) throw accountInvalid();
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.toString('base64') !== match[2] || bytes.length < 16 || bytes.readUInt32BE(0) !== match[1].length || bytes.subarray(4, 4 + match[1].length).toString() !== match[1]) throw accountInvalid();
  return { key: `${match[1]} ${match[2]}`, fingerprint: 'SHA256:' + createHash('sha256').update(bytes).digest('base64').replace(/=+$/, '') };
}
// Inspect packet framing before forwarding: an armored public label must not hide secret packets.
function gpgKey(raw: unknown) {
  const s = text(raw, 48 * 1024).trim().replaceAll('\r\n', '\n');
  const m = /^-----BEGIN PGP PUBLIC KEY BLOCK-----\n(?:[A-Za-z-]+: [^\n]*\n)*\n([A-Za-z0-9+/=\n]+)\n-----END PGP PUBLIC KEY BLOCK-----$/.exec(s);
  if (!m) throw accountInvalid();
  const base64 = m[1].split('\n').filter(line => !line.startsWith('=')).join(''), bytes = Buffer.from(base64, 'base64');
  if (!base64 || bytes.toString('base64') !== base64) throw accountInvalid();
  let at = 0, count = 0, keyId = '';
  while (at < bytes.length) {
    const header = bytes[at++]; if (!(header & 128)) throw accountInvalid();
    const tag = header & 64 ? header & 63 : (header >> 2) & 15;
    if (![6, 14, 13, 2, 17, 10].includes(tag) || count++ === 0 && tag !== 6) throw accountInvalid();
    let length: number;
    if (header & 64) {
      const first = bytes[at++];
      if (first < 192) length = first;
      else if (first < 224) { if (at >= bytes.length) throw accountInvalid(); length = ((first - 192) << 8) + bytes[at++] + 192; }
      else if (first === 255 && at + 4 <= bytes.length) { length = bytes.readUInt32BE(at); at += 4; }
      else throw accountInvalid();
    } else {
      const size = 1 << (header & 3); if (size > 4 || at + size > bytes.length) throw accountInvalid();
      length = bytes.readUIntBE(at, size); at += size;
    }
    if (!Number.isFinite(length) || length < 1 || at + length > bytes.length) throw accountInvalid();
    if (count === 1) {
      // Native key IDs can be checked against a v4 primary public-key fingerprint.
      if (bytes[at] !== 4 || length > 65535) throw accountInvalid();
      const prefix = Buffer.alloc(3); prefix[0] = 0x99; prefix.writeUInt16BE(length, 1);
      keyId = createHash('sha1').update(prefix).update(bytes.subarray(at, at + length)).digest('hex').slice(-16).toUpperCase();
    }
    at += length;
  }
  if (!count) throw accountInvalid(); return { armored: s, keyId };
}
function nativeKey(kind: AccountKeyKind, raw: any): AccountKey {
  if (!raw || !Number.isSafeInteger(raw.id) || raw.id < 1) throw badResponse();
  try {
    if (kind === 'ssh') {
      const key = sshKey(raw.key), title = text(raw.title, 255);
      const result = { id: raw.id, kind, title, publicKey: key.key, sshFingerprint: key.fingerprint };
      return { ...result, revision: digest(result) };
    }
    if (typeof raw.key_id !== 'string' || !/^[a-f0-9]{16,40}$/i.test(raw.key_id) || typeof raw.public_key !== 'string') throw badResponse();
    // Do not expose unvalidated native GPG packet contents. Key ID is not a full fingerprint.
    const result = { id: raw.id, kind, title: '', publicKey: '', keyId: raw.key_id.toUpperCase() };
    return { ...result, revision: digest([result, raw.public_key]) };
  } catch { throw badResponse(); }
}
export type AccountAudit = (event: string, actor: number, detail: string) => void;
export class AccountContext {
  private constructor(private adapter: GiteaAdapter, private identity: Identity, private current: () => Promise<Identity>, private actor: { id: number; login: string; token?: string }, private audit?: AccountAudit) {}
  static async open(adapter: GiteaAdapter, current: () => Promise<Identity>, audit?: AccountAudit) {
    const identity = await current(); requireManagementGrant(identity, 'write:user');
    return new AccountContext(adapter, identity, current, { id: identity.user.id, login: identity.user.login, token: identity.accessToken }, audit);
  }
  private async fresh() {
    const identity = await this.current(); requireManagementGrant(identity, 'write:user');
    if (identity.user.id !== this.actor.id || identity.user.login !== this.actor.login || identity.accessToken !== this.actor.token) throw conflict();
  }
  private async send<T>(path: string, method = 'GET', body?: unknown) {
    return this.adapter.request<T>('/api/v1/user/' + path, this.identity, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  }
  async profile() { const result = nativeProfile((await this.send('settings')).data); await this.fresh(); return result; }
  async security(): Promise<AccountSecurity> {
    await this.fresh(); const root = this.adapter.config.giteaUrl + '/user/settings';
    return { account: { id: this.actor.id, login: this.actor.login }, authentication: 'native-session', native: {
      applicationsUrl: root + '/applications', securityUrl: root + '/security', sessionsUrl: root + '/security/sessions',
    } };
  }
  private async write<T>(event: string, detail: string, run: () => Promise<T>) {
    await this.fresh();
    try { const result = await run(); await this.fresh(); this.audit?.(event, this.actor.id, detail); return result; }
    catch {
      try { this.audit?.(event + '.uncertain', this.actor.id, detail); } catch { /* Do not mask uncertain write. */ }
      throw new PortalError(503, 'WRITE_OUTCOME_UNKNOWN', '账户操作结果待核对；请读取原目标确认，不要自动重发。');
    }
  }
  async updateProfile(raw: unknown) {
    const body = accountObject(raw, ['expectedRevision', 'changes', 'confirm']), expected = revision(body.expectedRevision), patch = changes(body.changes);
    if (body.confirm !== true) throw accountInvalid();
    if ((await this.profile()).revision !== expected) throw conflict();
    return this.write('account.profile.updated', Object.keys(patch).sort().join(','), async () => {
      const response = await this.send('settings', 'PATCH', patch); if (response.status !== 200) throw badResponse();
      const result = await this.profile(), projected = changes(Object.fromEntries(Object.entries(fields).map(([key]) => [key, result[key as keyof AccountProfile]])));
      if (Object.entries(patch).some(([key, value]) => projected[key] !== value)) throw conflict(); return result;
    });
  }
  private path(kind: AccountKeyKind) { if (kind !== 'ssh' && kind !== 'gpg') throw accountInvalid(); return kind === 'ssh' ? 'keys' : 'gpg_keys'; }
  async keys(kind: AccountKeyKind, page: number) {
    const { data } = await this.send<unknown>(`${this.path(kind)}?page=${page}&limit=20`);
    if (!Array.isArray(data) || data.length > 20) throw badResponse();
    const items = data.map(v => nativeKey(kind, v)); if (new Set(items.map(v => v.id)).size !== items.length) throw badResponse();
    await this.fresh(); return { items, page, hasMore: items.length === 20 };
  }
  async addKey(kind: AccountKeyKind, raw: unknown) {
    const path = this.path(kind), input = accountObject(raw, kind === 'ssh' ? ['title', 'publicKey', 'access', 'confirm'] : ['publicKey', 'confirm']);
    if (input.confirm !== true) throw accountInvalid();
    let body: Record<string, unknown>, expectedKeyId: string | undefined;
    if (kind === 'ssh') {
      const title = text(input.title, 100); if (!title.trim() || /[\r\n]/.test(title) || input.access !== 'account') throw accountInvalid();
      body = { title, key: sshKey(input.publicKey).key };
    } else { const key = gpgKey(input.publicKey); body = { armored_public_key: key.armored }; expectedKeyId = key.keyId; }
    return this.write('account.key.added', kind, async () => {
      const response = await this.send(path, 'POST', body); if (response.status !== 201) throw badResponse();
      const key = nativeKey(kind, response.data), current = await this.ownKey(kind, key.id);
      if (!current || current.revision !== key.revision || (kind === 'ssh' ? current.publicKey !== body.key : current.keyId !== expectedKeyId)) throw badResponse(); return current;
    });
  }
  private async ownKey(kind: AccountKeyKind, id: number): Promise<AccountKey | null> {
    for (let page = 1; page <= 100; page++) {
      const result = await this.keys(kind, page), found = result.items.find(key => key.id === id);
      if (found) return found; if (!result.hasMore) return null;
    }
    throw new PortalError(422, 'ACCOUNT_KEY_LIMIT', '公钥过多，请在原生代码服务中核对。');
  }
  async removeKey(kind: AccountKeyKind, id: number, raw: unknown) {
    const body = accountObject(raw, ['expectedRevision', 'confirm']), expected = revision(body.expectedRevision), path = this.path(kind);
    if (body.confirm !== true || !Number.isSafeInteger(id) || id < 1) throw accountInvalid();
    const key = await this.ownKey(kind, id); if (!key) throw missing();
    if (key.revision !== expected) throw conflict();
    return this.write('account.key.removed', `${kind}:${id}`, async () => {
      if ((await this.send(`${path}/${id}`, 'DELETE')).status !== 204) throw badResponse();
      if (await this.ownKey(kind, id)) throw conflict(); return { removed: true as const };
    });
  }
}
