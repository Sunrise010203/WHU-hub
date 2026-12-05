import { MAX_PDF_PREVIEW_BYTES } from '../shared/version-lifecycle';
import { API } from './api';
import type { OfficeKind } from './document-demo-store';

export async function readOfficeText(repoId: string | number, path: string, commit: string, kind: OfficeKind, signal: AbortSignal) {
  const response = await fetch(API + '/repos/' + repoId + '/office-preview?' + new URLSearchParams({ commit, path }), { signal });
  if (response.status === 401 || response.status === 404) throw Error('该版本的文件不存在，或当前账号无法读取。');
  if (response.status === 413) throw Error('文件超过 8 MiB，请下载原件查看。');
  if (response.status === 415) throw Error('这个版本无法在线预览，请下载原件核对。');
  if (!response.ok) throw Error('暂时无法读取文档，请重试。');
  const { officeText } = await import('./office-document');
  return officeText(await response.blob(), kind);
}

const kinds: Record<string, string> = {
  doc: 'Word', docx: 'Word', odt: '文档', rtf: '文档', pdf: 'PDF',
  xls: '表格', xlsx: '表格', ods: '表格', csv: '表格', tsv: '表格',
  ppt: '演示稿', pptx: '演示稿', odp: '演示稿', md: '文档', markdown: '文档',
  txt: '文本', png: '图片', jpg: '图片', jpeg: '图片', webp: '图片', gif: '图片',
  mp4: '视频', webm: '视频', mp3: '音频', wav: '音频', m4a: '音频',
};

export function documentKind(path: string) {
  const ext = /\.([^.\/]+)$/.exec(path)?.[1].toLowerCase() ?? '';
  return Object.hasOwn(kinds, ext) ? kinds[ext] : undefined;
}

export function documentPdfPreview(repoId: string | number, file: { path: string; commitSha: string; size: number }) {
  if (!/^[1-9]\d*$/.test(String(repoId)) || !/\.pdf$/i.test(file.path) || !/^[a-f\d]{40}$/i.test(file.commitSha) || file.size < 1 || file.size > MAX_PDF_PREVIEW_BYTES) return undefined;
  return '/api/portal/v1/repos/' + repoId + '/pdf-preview?' + new URLSearchParams({ commit: file.commitSha, path: file.path });
}

export function downloadOnlyDocument(path: string) {
  const kind = documentKind(path);
  return /\.(docx?|odt|rtf|pdf|xlsx?|ods|pptx?|odp|zip|7z|rar)$/i.test(path) || kind === '图片' || kind === '视频' || kind === '音频';
}
