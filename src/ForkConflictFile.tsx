import { useState } from 'react';
import type { ForkConflict, ForkConflictChoice } from '../shared/fork-conflict-resolution';
import { CompactSelect } from './CompactSelect';
import { asBase64, base64Bytes, conflictSides, conflictText, MAX_CONFLICT_FILE } from './fork-sync-client';

const names = { base: '共同基线', fork: '本人 Fork', upstream: '上游', delete: '删除此文件', text: '编辑合并后的文本', upload: '上传合并后的文件' } as const;
type Action = keyof typeof names | '';
type Mode = '100644' | '100755';

export default function ForkConflictFile({ conflict, disabled, update }: {
  conflict: ForkConflict; disabled: boolean; update: (path: string, choice?: ForkConflictChoice) => void;
}) {
  const { path } = conflict;
  const [action, setAction] = useState<Action>('');
  const [mode, setMode] = useState<Mode>(conflict.fork?.mode === '100755' || !conflict.fork && conflict.upstream?.mode === '100755' ? '100755' : '100644');
  const [text, setText] = useState(() => [conflict.fork, conflict.upstream, conflict.base].flatMap(entry => entry ? [conflictText(entry)] : []).find(value => value !== undefined) ?? '');
  const [file, setFile] = useState<{ name: string; base64: string }>();
  const [reading, setReading] = useState(false), [error, setError] = useState('');
  const options = [
    { value: '', label: '选择处理方式' },
    ...conflictSides.filter(side => !!conflict[side]).map(side => ({ value: side, label: '采用' + names[side] })),
    ...(['delete', 'text', 'upload'] as const).map(value => ({ value, label: names[value] })),
  ];
  function updateChoice(next: Action, nextMode: Mode, nextText: string, nextFile = file) {
    setError('');
    if (next === 'text') {
      const bytes = new TextEncoder().encode(nextText);
      if (bytes.length > MAX_CONFLICT_FILE) {
        update(path); setError('合并后的文件最多 64 KiB。'); return;
      }
      update(path, { path, action: 'content', mode: nextMode, contentBase64: asBase64(bytes) });
    } else if (next === 'upload') update(path, nextFile ? { path, action: 'content', mode: nextMode, contentBase64: nextFile.base64 } : undefined);
    else update(path, next ? { path, action: next } : undefined);
  }
  async function loadFile(selected?: File) {
    setFile(undefined); update(path); setError('');
    if (!selected) return;
    if (selected.size > MAX_CONFLICT_FILE) { setError('合并后的文件最多 64 KiB。'); return; }
    setReading(true);
    try {
      const loaded = { name: selected.name, base64: asBase64(new Uint8Array(await selected.arrayBuffer())) };
      setFile(loaded); updateChoice('upload', mode, '', loaded);
    } catch { setError('无法读取该文件，请重新选择。'); }
    finally { setReading(false); }
  }
  return <article className="fork-conflict-file">
    <h4><code>{path}</code></h4>
    <details><summary>查看三方版本</summary>
      <div className="fork-conflict-versions">{conflictSides.map(side => {
        const entry = conflict[side], content = entry ? conflictText(entry) : undefined;
        return <section key={side}><h5>{names[side]}</h5>
          {entry ? <><p className="muted"><code>{entry.mode}</code> · <code>{entry.sha.slice(0, 12)}</code>
            {entry.contentBase64 !== undefined && <small> · {base64Bytes(entry.contentBase64).length} 字节</small>}</p>
            {content === undefined ? <p className="muted">二进制内容或子模块记录可按版本采用。</p> : <pre>{content || '（空文件）'}</pre>}</> : <p className="muted">此版本没有该文件。</p>}
        </section>;
      })}</div>
    </details>
    <CompactSelect label={`处理 ${path}`} value={action} disabled={disabled || reading} options={options}
      onChange={value => { const next = value as Action; setAction(next); updateChoice(next, mode, text); }} />
    {(action === 'text' || action === 'upload') && <fieldset className="fork-conflict-inputs" disabled={disabled || reading}>
      <label>文件权限 <select aria-label={`${path} 文件权限`} value={mode} onChange={event => { const next = event.target.value as Mode; setMode(next); updateChoice(action, next, text); }}>
        <option value="100644">普通文件</option><option value="100755">可执行文件</option>
      </select></label>
      {action === 'text' ? <label>合并后的内容<textarea aria-label={`合并后的 ${path}`} rows={7} value={text} spellCheck={false} onChange={event => { setText(event.target.value); updateChoice('text', mode, event.target.value); }} /></label>
        : <label>合并后的文件<input aria-label={`上传解决后的 ${path}`} type="file" onChange={event => void loadFile(event.target.files?.[0])} />
          {file && <span>{file.name} · {base64Bytes(file.base64).length} 字节</span>}</label>}
    </fieldset>}
    {reading && <p role="status">正在读取你选择的文件…</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
  </article>;
}
