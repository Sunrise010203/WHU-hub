export interface ReleaseAsset { id: number; name: string; size: number; createdAt: string }
export interface ReleaseAssetDirectory { items: ReleaseAsset[]; complete: true; nonAtomic: true }
export interface ReleaseAssetRenameManagement { asset: ReleaseAsset; revision: string; nonAtomic: true }
