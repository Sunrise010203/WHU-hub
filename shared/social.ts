export interface SocialUser { id: number; login: string; name: string; description: string }
export interface RepositoryStar { repoId: number; starred: boolean; revision: string; nonAtomic: true }
export interface UserFollowing { user: SocialUser; following: boolean; revision: string; nonAtomic: true }
