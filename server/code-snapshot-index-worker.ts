import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { CodeSnapshotIndex, decodeSnapshotMaterial, type MatchRow, type SnapshotIdentity, type SnapshotRow } from './code-snapshot-index';
import { PortalError } from './domain';

type Command = { operation: 'lookup'; identity: SnapshotIdentity; keyword: string } |
  { operation: 'store'; identity: SnapshotIdentity; material: Uint8Array };
type Lookup = { snapshot: SnapshotRow; matches: MatchRow[] } | undefined;
type Success = { id: number; result: Lookup };
type Failure = { id: number; error: { status: number; code: string; message: string } };
type Ready = { ready: boolean };

const unavailable = () => new PortalError(503, 'CODE_INDEX_UNAVAILABLE', '代码索引暂不可用，请稍后再试。');
const busy = () => new PortalError(503, 'CODE_INDEX_BUSY', '正在处理代码索引，请稍后再试。');

export class CodeIndexWorker {
  private readonly worker: Worker;
  private readonly pending = new Map<number, { resolve(value: Lookup): void; reject(error: PortalError): void }>();
  private nextId = 1;
  private stopped = false;
  private building = false;
  readonly ready: Promise<void>;

  constructor(file: string, origin: string, private readonly verifyFile: () => void) {
    this.worker = new Worker(new URL('./code-snapshot-index-worker.ts', import.meta.url), {
      workerData: { file, origin },
      resourceLimits: { maxOldGenerationSizeMb: 192 },
    });
    this.ready = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(unavailable()), 10000);
      const fail = () => { clearTimeout(timer); reject(unavailable()); this.stopPending(); };
      this.worker.on('error', fail);
      this.worker.on('exit', fail);
      this.worker.on('message', (message: Ready | Success | Failure) => {
        if ('ready' in message) {
          clearTimeout(timer);
          if (message.ready) resolve();
          else fail();
          return;
        }
        const current = this.pending.get(message.id);
        if (!current) return;
        this.pending.delete(message.id);
        if ('error' in message) current.reject(new PortalError(message.error.status, message.error.code, message.error.message));
        else current.resolve(message.result);
      });
    });
  }

  private stopPending() {
    if (this.stopped) return;
    this.stopped = true;
    for (const operation of this.pending.values()) operation.reject(unavailable());
    this.pending.clear();
  }

  private async submit(command: Command): Promise<Lookup> {
    await this.ready;
    if (this.stopped) throw unavailable();
    this.verifyFile();
    if (this.pending.size >= 32) throw busy();
    const id = this.nextId++;
    return new Promise<Lookup>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try { this.worker.postMessage({ id, ...command }); }
      catch { this.pending.delete(id); reject(unavailable()); }
    });
  }

  lookup(identity: SnapshotIdentity, keyword: string) {
    return this.submit({ operation: 'lookup', identity, keyword });
  }

  async index(identity: SnapshotIdentity, load: () => Promise<Uint8Array>) {
    if (this.building) throw busy();
    this.building = true;
    try { await this.submit({ operation: 'store', identity, material: await load() }); }
    finally { this.building = false; }
  }

  async close() {
    this.stopPending();
    await this.worker.terminate();
  }
}

if (!isMainThread && parentPort && workerData) {
  const port = parentPort;
  try {
    const index = new CodeSnapshotIndex(workerData.file, workerData.origin);
    port.on('message', (message: Command & { id: number }) => {
      try {
        if (message.operation === 'lookup') {
          port.postMessage({ id: message.id, result: index.lookup(message.identity, message.keyword) });
        } else {
          const bytes = Buffer.from(message.material);
          const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
          index.replace(message.identity, decodeSnapshotMaterial(JSON.parse(text), message.identity));
          port.postMessage({ id: message.id, result: undefined });
        }
      } catch (error) {
        const failure = error instanceof PortalError ? error : unavailable();
        port.postMessage({ id: message.id, error: { status: failure.status, code: failure.code, message: failure.message } });
      }
    });
    port.postMessage({ ready: true });
  } catch {
    port.postMessage({ ready: false });
    port.close();
  }
}
