import { MAX_OFFICE_EDIT_BYTES } from '../shared/version-lifecycle';

export type OfficeKind = 'word' | 'slides';
export type OfficePreview = {
  kind: OfficeKind;
  pages: { label: string; blocks: { role: 'title' | 'heading' | 'body' | 'caption'; text: string }[] }[];
};

export type DocumentRevision = {
  id: string;
  basedOn: string;
  number: number;
  date: string;
  note: string;
  status: 'draft' | 'pending' | 'adopted' | 'returned';
  updatedAt?: string;
  officePreview?: OfficePreview;
  decidedAt?: string;
  feedback?: string;
} & ({ original: Blob; practice?: never } | { practice: true; original?: never });

type FileHistory = { current: string; revisions: DocumentRevision[] };
export type DocumentDemoState = Record<string, FileHistory | undefined>;
export const MAX_DOCUMENT_DEMO_BYTES = MAX_OFFICE_EDIT_BYTES;

function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('luojia-document-demo', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('workspaces');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

export async function accessDocumentDemo(
  userId: number,
  change?: (state: DocumentDemoState) => DocumentDemoState,
): Promise<DocumentDemoState> {
  const database = await openStore();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('workspaces', change ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('workspaces');
      const key = 'demo:' + userId;
      const read = store.get(key);
      let next: DocumentDemoState = {};
      let failure: unknown;
      read.onsuccess = () => {
        next = (read.result as DocumentDemoState | undefined) ?? {};
        if (!change) return;
        try {
          next = change(next);
          store.put(next, key);
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(next);
      transaction.onabort = () => reject(failure || transaction.error || Error('无法保存文档。'));
    });
  } finally { database.close(); }
}

export async function checkDocumentDemoFile(file: File, extension: string): Promise<void> {
  if (!file.name.toLowerCase().endsWith('.' + extension)) throw Error(`请选择 .${extension} 文件。`);
  if (!file.size || file.size > MAX_DOCUMENT_DEMO_BYTES) throw Error('请选择非空且不超过 8 MB 的文件。');
  const header = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  if (extension === 'pdf') {
    if (new TextDecoder().decode(header) !== '%PDF-') throw Error('文件内容与 PDF 格式不符。');
    return;
  }
  if (header[0] !== 0x50 || header[1] !== 0x4b || header[2] !== 3 || header[3] !== 4) throw Error('文件内容与 Office 格式不符。');
  const marker = extension === 'docx' ? 'word/document.xml' : 'ppt/presentation.xml';
  if (!new TextDecoder().decode(await file.arrayBuffer()).includes(marker)) throw Error('找不到有效的 Office 文档结构。');
}
