import type { ReleaseAsset, ReleaseAssetDirectory, ReleaseAssetRenameManagement, ReleaseAssetUploadManagement } from '../shared/release-assets';
import type { ReleaseManagementSnapshot, RepositoryRelease } from '../shared/contracts';
import { API, ApiFailure } from './api';
import { positiveId } from './admin-reads';

export const assetLimit = 1024 * 1024;
const encoder = new TextEncoder();
const sha = (value: unknown, len: 40 | 64) => typeof value === 'string' && value.length === len && /^[a-f0-9]+$/.test(value);
export const releaseRevision = (value: unknown) => sha(value, 64);
const readableAssetName = (name: unknown): name is string => typeof name === 'string' && !!name &&
  !['.', '..'].includes(name) && !/[\\/\x00-\x1f\x7f-\x9f\uD800-\uDFFF]/u.test(name) && encoder.encode(name).length <= 255;
export const validAssetName = (name: unknown): name is string => readableAssetName(name) && name.trim() === name;
export const validRelease = (r: RepositoryRelease) => !!r && positiveId(r.id) && typeof r.name === 'string' && typeof r.body === 'string' &&
  typeof r.draft === 'boolean' && typeof r.prerelease === 'boolean' && !!r.author && positiveId(r.author.id) && typeof r.author.login === 'string' &&
  typeof r.author.name === 'string' && !!r.tag && typeof r.tag.name === 'string' && !!r.tag.name && sha(r.tag.commitSha, 40) && sha(r.tag.objectSha, 40);

export function validAsset(asset: ReleaseAsset) {
  return !!asset && positiveId(asset.id) && readableAssetName(asset.name) && Number.isSafeInteger(asset.size) && asset.size >= 0 && typeof asset.createdAt === 'string' && Number.isFinite(Date.parse(asset.createdAt));
}

export function assetDirectory(data: ReleaseAssetDirectory) {
  if (data?.nonAtomic !== true || data.complete !== true || !Array.isArray(data.items) || data.items.length > 100 ||
    !data.items.every(validAsset) || new Set(data.items.map(item => item.id)).size !== data.items.length) throw Error('附件目录不完整，请重新读取。');
  return data;
}

export function uploadSnapshot(data: ReleaseAssetUploadManagement) {
  assetDirectory(data);
  if (!releaseRevision(data.revision) || data.maxBytes !== assetLimit) throw Error('无法核对附件上传条件。');
  return data;
}

export function assetSnapshot(data: ReleaseAssetRenameManagement, id: number) {
  return data?.nonAtomic === true && validAsset(data.asset) && data.asset.id === id && releaseRevision(data.revision);
}

export function managementSnapshot(data: ReleaseManagementSnapshot, id: number) {
  return data?.nonAtomic === true && data.deletionRemovesAssets === true && validRelease(data.release) && data.release.id === id &&
    releaseRevision(data.revision) && Number.isSafeInteger(data.assetCount) && data.assetCount >= 0 && data.assetCount <= 1000;
}

async function contentHash(bytes: ArrayBuffer) {
  if (!globalThis.crypto?.subtle) throw Error('当前浏览器环境无法核对附件内容。');
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function encodeReleaseUpload(file: File) {
  if (file.size > assetLimit) throw Error('附件最多 1 MiB。');
  const buffer = await file.arrayBuffer(), bytes = new Uint8Array(buffer);
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += 8192) chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
  return { contentBase64: btoa(chunks.join('')), sha256: await contentHash(buffer) };
}

export async function downloadReleaseAsset(path: string, asset: ReleaseAsset, signal: AbortSignal) {
  const response = await fetch(API + path + '/' + asset.id + '/download', { credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiFailure(response.status, data?.error?.message || '暂时无法下载此附件。', data?.error?.code);
  }
  const digest = response.headers.get('X-Content-SHA256'), disposition = response.headers.get('Content-Disposition') ?? '';
  const filename = /filename\*=UTF-8''([^;]+)$/i.exec(disposition);
  if (response.status !== 200 || response.headers.get('Content-Type') !== 'application/octet-stream' ||
    !sha(digest, 64) || !disposition.toLowerCase().startsWith('attachment;') || !filename || decodeURIComponent(filename[1]) !== asset.name ||
    (response.headers.get('Content-Length') !== null && Number(response.headers.get('Content-Length')) !== asset.size)) {
    throw Error('附件信息已变化或回执无效，请重新读取附件目录。');
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength !== asset.size || buffer.byteLength > assetLimit || await contentHash(buffer) !== digest) throw Error('下载内容与附件回执不一致。');
  if (signal.aborted) return;
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/octet-stream' }));
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = asset.name;
    link.click();
  } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
