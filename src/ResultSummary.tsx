import type { ReactNode } from 'react';

export type ResultFact = { label: string; value: ReactNode };

export default function ResultSummary({ items, label = '操作结果' }: { items: ResultFact[]; label?: string }) {
  return <dl className="result-summary" aria-label={label}>{items.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>;
}
