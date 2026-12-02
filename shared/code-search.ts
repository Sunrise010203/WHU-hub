export interface CodeSearchTarget { repositoryId:number; commitSha:string }
export function validCodeSearchFolder(path: string): boolean {
  const parts = path.split('/');
  return parts.length <= 16 && new TextEncoder().encode(path).length <= 2048 &&
    !/[\\\u0000-\u001f\u007f-\u009f\uD800-\uDFFF]/u.test(path) &&
    parts.every(part => part !== '' && part !== '.' && part !== '..');
}
export interface CodeSearchFile {
  repository:{id:number;owner:string;name:string};commitSha:string;blobSha:string;path:string;
  matches:{line:number;text:string}[];
}
export interface CodeSearchResult {
  targets:CodeSearchTarget[];files:CodeSearchFile[];scannedFiles:number;textFiles:number;binaryFiles:number;scannedBytes:number;
  folder?: string;
  coverage?: 'native-candidates' | 'snapshot-index';
  excluded:{symlinks:number;submodules:number};complete:true;nonAtomic:true;
}
