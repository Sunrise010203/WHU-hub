export interface ReleaseAsset { id: number; name: string; size: number; createdAt: string }
export interface ReleaseAssetDirectory { items: ReleaseAsset[]; complete: true; nonAtomic: true }
export interface ReleaseAssetRenameManagement { asset: ReleaseAsset; revision: string; nonAtomic: true }
export interface ReleaseAssetUploadManagement extends ReleaseAssetDirectory { revision: string; maxBytes: number }
export interface ReleaseAssetUploadResult { asset: ReleaseAsset; sha256: string; revision: string; nonAtomic: true }
export interface ReleaseAssetDeleteManagement extends ReleaseAssetRenameManagement { irreversible: true }
export interface ReleaseAssetDeleteResult { deleted: true; releaseId: number; assetId: number; nonAtomic: true; irreversible: true }
