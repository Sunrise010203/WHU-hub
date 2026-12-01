export const WEB_FILE_BYTES = 48 * 1024;
export const WEB_TOTAL_BYTES = 192 * 1024;
export const WEB_FILE_COUNT = 8;
export const WEB_ZIP_BYTES = 256 * 1024;
export const EMPTY_WEB_BASE = '0'.repeat(40);

export interface WebZipFile {
  path: string;
  text?: string;
  contentBase64?: string;
  bytes: number;
}
