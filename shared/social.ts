export interface SocialUser { id: number; login: string; name: string; description: string }
export interface SocialList { users: SocialUser[]; page: number; hasMore: boolean; windowComplete: boolean; nonAtomic: true }
export interface PublicSocialList extends SocialList { user: SocialUser }
export interface SocialCounts { followingCount: number; followersCount: number; coverage: { scope: 'visible-public-users'; complete: true }; nonAtomic: true }
export interface RepositoryStar { repoId: number; starred: boolean; revision: string; nonAtomic: true }
export interface UserFollowing { user: SocialUser; following: boolean; revision: string; nonAtomic: true }

export interface PublicSocialCounts extends SocialCounts { user: SocialUser }
