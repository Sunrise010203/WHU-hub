import type { RepositoryRelease } from './contracts';

export interface WriteCapabilities { releasePublish: boolean; notificationRead: boolean; organizationWrite: boolean; forkMerge: boolean }
// A preflight observation, not a native compare-and-swap or an immutable tag.
export const releaseObservation = (r: RepositoryRelease) => JSON.stringify([r.id, r.name, r.body, r.draft, r.prerelease, r.author.id, r.author.login, r.tag.name, r.tag.objectSha, r.tag.commitSha]);
export interface ManagedTeam { id: number; orgId: number; name: string; permission: 'read' | 'write' | 'admin' | 'owner' | 'custom'; revision: string; editable: boolean }
export interface ManagedOrganization { id: number; login: string; name: string }
export interface OrganizationInvitation {
  id: string; org: ManagedOrganization; team: ManagedTeam; issuer: { id: number; login: string }; recipient: { id: number; login: string };
  state: 'pending' | 'accepted' | 'applying' | 'uncertain' | 'applied' | 'declined' | 'cancelled'; createdAt: string; expiresAt: string;
}
