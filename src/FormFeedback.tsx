import './form-feedback.css';
export type FieldIssue = { id: string; message: string };
export function projectNameError(value: string) {
  if (!value.trim()) return '请填写项目名称。';
  if (value.length > 100) return '项目名称不能超过 100 个字符。';
  if (value.endsWith('.git')) return '项目名称不能以 .git 结尾。';
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(value)) return '项目名须以英文字母或数字开头，只能包含英文字母、数字、点、短横线或下划线。';
  return '';
}
export function projectDescriptionError(value: string) {
  if (!value.trim()) return '请填写项目说明，简要介绍项目用途或核心内容。';
  if (value.length > 2000) return '项目说明不能超过 2000 个字符。';
  return '';
}
export function focusField(id: string) {
  const field = document.getElementById(id);
  field?.focus({ preventScroll: true });
  const bounds = field?.getBoundingClientRect();
  if (bounds && (bounds.top < 130 || bounds.bottom > innerHeight - 24)) field?.scrollIntoView({ block: 'center', behavior: 'instant' });
}
export function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? <span className="field-error" id={id}>{message}</span> : null;
}
export function FormErrorSummary({ issues }: { issues: FieldIssue[] }) {
  if (!issues.length) return null;
  return <div className="form-error-summary" role="alert"><strong>请先修正以下问题，内容尚未提交。</strong><ul>{issues.map(issue => <li key={issue.id}><a href={`#${issue.id}`} onClick={event => { event.preventDefault(); focusField(issue.id); }}>{issue.message}</a></li>)}</ul></div>;
}
