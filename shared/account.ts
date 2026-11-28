export interface AccountProfile {
  fullName: string; description: string; location: string; website: string;
  hideEmail: boolean; hideActivity: boolean; revision: string;
}
export interface AccountProfileUpdate { expectedRevision: string; changes: Partial<Omit<AccountProfile, 'revision'>>; confirm: true }
export interface AccountSecurity {
  account: { id: number; login: string }; authentication: 'native-session';
  native: { applicationsUrl: string; securityUrl: string; sessionsUrl: string };
}
export type AccountKeyKind = 'ssh' | 'gpg';
export interface AccountKey {
  id: number; kind: AccountKeyKind; title: string; publicKey: string; revision: string;
  sshFingerprint?: string; keyId?: string;
}
export type AccountKeyCreate = { publicKey: string; confirm: true } & ({ title: string; access: 'account' } | { title?: never; access?: never });
export interface AccountRevoke { expectedRevision: string; confirm: true }
export interface AccountSession { id: string; createdAt: string; expiresAt: string; current: boolean }
export interface AccountSessionState extends AccountSession { status: 'active' | 'revoked' | 'expired'; revokedAt: string | null }
