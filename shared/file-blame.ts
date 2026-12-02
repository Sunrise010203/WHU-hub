export interface FileBlameResponse {
  commitSha: string;
  path: string;
  complete: true;
  lines: Array<{ line: number; commitSha: string }>;
}
