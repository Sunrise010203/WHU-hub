import { Link } from 'react-router-dom';
import { windowDays, type checkedProjectRoadmap } from './project-roadmap-data';

const reasons = { missing_start: '缺开始日期', missing_end: '缺结束日期', missing_dates: '未设置日期', missing_iteration: '未安排迭代' };

export default function RoadmapTimeline({ repoId, roadmap }: { repoId: number; roadmap: ReturnType<typeof checkedProjectRoadmap> }) {
  const { timeline, view } = roadmap, days = windowDays(timeline.windowStart, timeline.windowEnd);
  const cards = new Map(view.cards.map(card => [card.id, card]));
  function task(id: number) {
    const card = cards.get(id)!;
    return <Link to={`/repo/${repoId}/${card.kind === 'issue' ? 'issues' : 'pulls'}/${card.number}`}>#{card.number} {card.title}</Link>;
  }
  return <div className="project-roadmap-result">
    <p className="project-hint">{timeline.bars.length} 项在窗口内 · {timeline.unscheduled.length} 项待安排 · {timeline.outsideWindow.length} 项在窗口外</p>
    {!!timeline.bars.length && <div className="project-roadmap-scroll" tabIndex={0} role="region" aria-label="路线图时间轴，可左右滚动">
      <div className="project-roadmap-grid" style={{ minWidth: 220 + Math.max(420, timeline.buckets.length * (timeline.scale === 'day' ? 26 : 58)) }}>
        <div className="project-roadmap-row"><strong>任务</strong><div className="project-roadmap-buckets">
          {timeline.buckets.map(bucket => <span key={bucket.startDate} style={{ flexGrow: bucket.durationDays }}>
            {bucket.startDate.slice(5)}</span>)}
        </div></div>
        {timeline.bars.map(bar => <div className="project-roadmap-row" key={bar.cardId}>
          <div>{task(bar.cardId)}<small>{bar.startDate} 至 {bar.endDate}{bar.iteration?.archived ? ' · 迭代已归档' : ''}</small></div>
          <div className="project-roadmap-track">
            <span className="project-roadmap-bar" data-clipped-start={bar.clippedStart} data-clipped-end={bar.clippedEnd}
              style={{ insetInlineStart: `${bar.offsetDays / days * 100}%`, width: `${bar.durationDays / days * 100}%` }}
              aria-hidden="true" />
          </div>
        </div>)}
      </div>
    </div>}
    {!!timeline.unscheduled.length && <details open><summary>待安排的任务</summary><ul>{timeline.unscheduled.map(item =>
      <li key={item.cardId}>{task(item.cardId)} <span>{reasons[item.reason]}</span></li>)}</ul></details>}
    {!!timeline.outsideWindow.length && <details><summary>在窗口外的任务</summary><ul>{timeline.outsideWindow.map(id =>
      <li key={id}>{task(id)}</li>)}</ul></details>}
    {!view.cards.length && <p className="board-state">当前条件下没有任务。</p>}
  </div>;
}
