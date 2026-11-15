export interface CodeSearchTarget { repositoryId:number; commitSha:string }
export interface CodeSearchFile {
  repository:{id:number;owner:string;name:string};commitSha:string;blobSha:string;path:string;
  matches:{line:number;text:string}[];
}
export interface CodeSearchResult {
  targets:CodeSearchTarget[];files:CodeSearchFile[];scannedFiles:number;textFiles:number;binaryFiles:number;scannedBytes:number;
  excluded:{symlinks:number;submodules:number};complete:true;nonAtomic:true;
}
