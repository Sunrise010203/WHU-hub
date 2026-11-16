import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { DiscussionReport, DiscussionReportDetail, DiscussionReportReason, DiscussionReports, DiscussionReportStatus } from '../shared/discussions-reports';
import { missing, PortalError } from './domain';
import { governanceReply } from './discussions-governance';
import type { DiscussionActor } from './independent-discussions';

export type ReportCommand = { action: 'report-create'; topicId: string; replyId: string | null; reason: DiscussionReportReason; detail: string } | { action: 'report-state'; reportId: string; status: DiscussionReportStatus; note: string };
export const isReportAction = (action: string): action is ReportCommand['action'] => action === 'report-create' || action === 'report-state';
export const reportsDisabled = () => new PortalError(503, 'DISCUSSIONS_REPORTS_DISABLED', '独立讨论举报处理入口未开放；已有私有举报和处理记录仍保留。');
const denied = () => new PortalError(403, 'DISCUSSIONS_PERMISSION', '当前身份没有此举报处理权限。');
const limit = () => new PortalError(413, 'DISCUSSIONS_LIMIT', '举报或处理记录达到容量上限，整项操作未写入。');
const duplicate = () => new PortalError(409, 'DISCUSSIONS_REPORT_EXISTS', '本人对此目标已有待处理举报，请先核对既有记录。');
const active = "status IN('pending','reviewing')";
type Row = Record<string, any>;

// Inside the caller's explicit offline migration transaction, never a side database.
export function upgradeDiscussionReports(db: DatabaseSync) {
  db.exec(`CREATE TABLE discussion_reports(id TEXT PRIMARY KEY,space TEXT NOT NULL,topic TEXT NOT NULL,reply TEXT,reporter INTEGER NOT NULL,target_version INTEGER NOT NULL CHECK(target_version>0),reason TEXT NOT NULL CHECK(reason IN('spam','abuse','off-topic','other')),detail TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN('pending','reviewing','resolved','dismissed')),version INTEGER NOT NULL CHECK(version>0),created_revision INTEGER NOT NULL,created TEXT NOT NULL,updated TEXT NOT NULL,UNIQUE(space,id),FOREIGN KEY(space,topic) REFERENCES discussion_topics(space,id),FOREIGN KEY(topic,reply) REFERENCES discussion_replies(topic,id));
    CREATE UNIQUE INDEX discussion_reports_active ON discussion_reports(space,topic,IFNULL(reply,''),reporter) WHERE status IN('pending','reviewing');
    CREATE INDEX discussion_reports_queue ON discussion_reports(space,status,created_revision DESC,id);
    CREATE INDEX discussion_reports_own ON discussion_reports(space,reporter,created_revision DESC,id);
    CREATE TABLE discussion_report_events(space TEXT NOT NULL,report TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),status TEXT NOT NULL CHECK(status IN('pending','reviewing','resolved','dismissed')),actor INTEGER NOT NULL,note TEXT,created TEXT NOT NULL,revision INTEGER NOT NULL,PRIMARY KEY(report,version),FOREIGN KEY(space,report) REFERENCES discussion_reports(space,id));
    UPDATE discussion_origin SET version=5 WHERE id=1;`);
}
function project(r: Row, moderation: boolean): DiscussionReport {
  return { id: r.id, topicId: r.topic, replyId: r.reply, targetVersion: r.target_version, reason: r.reason, detail: r.detail, status: r.status, version: r.version, createdAt: r.created, updatedAt: r.updated, ...(moderation ? { reporterId: r.reporter } : {}) };
}
function reportRow(db: DatabaseSync, space: string, actor: DiscussionActor, id: string, moderation: boolean): Row {
  if (moderation && !actor.admin) throw denied();
  const row = db.prepare('SELECT * FROM discussion_reports WHERE space=? AND id=?' + (moderation ? '' : ' AND reporter=?')).get(...(moderation ? [space, id] : [space, id, actor.id]));
  if (!row) throw missing(); return row;
}
export function readDiscussionReports(db: DatabaseSync, space: string, actor: DiscussionActor, page: number, revision: number, status?: DiscussionReportStatus, moderation = false): DiscussionReports {
  if (moderation && !actor.admin) throw denied();
  const where = ' WHERE space=?' + (moderation ? '' : ' AND reporter=?') + (status ? ' AND status=?' : ''), args = [space, ...(moderation ? [] : [actor.id]), ...(status ? [status] : [])];
  const total = Number(db.prepare('SELECT count(*) n FROM discussion_reports' + where).get(...args)!.n);
  const items = db.prepare('SELECT * FROM discussion_reports' + where + ' ORDER BY created_revision DESC,id LIMIT 20 OFFSET ?').all(...args, (page - 1) * 20).map(r => project(r, moderation));
  return { revision, reports: { items, total, page, pageSize: 20 } };
}
export function readDiscussionReport(db: DatabaseSync, space: string, actor: DiscussionActor, id: string, page: number, revision: number, moderation = false): DiscussionReportDetail {
  const row = reportRow(db, space, actor, id, moderation), result: DiscussionReportDetail = { revision, report: project(row, moderation) };
  if (moderation) {
    const total = Number(db.prepare('SELECT count(*) n FROM discussion_report_events WHERE space=? AND report=?').get(space, id)!.n);
    const items = db.prepare('SELECT * FROM discussion_report_events WHERE space=? AND report=? ORDER BY version DESC LIMIT 20 OFFSET ?').all(space, id, (page - 1) * 20).map(r => ({ version: Number(r.version), status: r.status as DiscussionReportStatus, actorId: Number(r.actor), note: r.note as string | null, createdAt: String(r.created), eventRevision: Number(r.revision) }));
    result.events = { items, total, page, pageSize: 20 };
  }
  return result;
}
function checkBytes(db: DatabaseSync, space: string, growth: string) {
  const reports = Number(db.prepare('SELECT COALESCE(sum(length(CAST(detail AS BLOB))),0) n FROM discussion_reports WHERE space=?').get(space)!.n);
  const notes = Number(db.prepare('SELECT COALESCE(sum(length(CAST(note AS BLOB))),0) n FROM discussion_report_events WHERE space=?').get(space)!.n);
  if (reports + notes + Buffer.byteLength(growth) > 32 * 1024 * 1024) throw limit();
}
function checkActive(db: DatabaseSync, space: string, topic: string, reply: string | null, reporter: number) {
  if (db.prepare(`SELECT id FROM discussion_reports WHERE space=? AND topic=? AND reply IS ? AND reporter=? AND ${active}`).get(space, topic, reply, reporter)) throw duplicate();
  if (Number(db.prepare(`SELECT count(*) n FROM discussion_reports WHERE space=? AND reporter=? AND ${active}`).get(space, reporter)!.n) >= 100) throw limit();
}
// Caller holds BEGIN IMMEDIATE; target visibility, event and shared revision commit together.
export function applyDiscussionReport(db: DatabaseSync, space: string, actor: DiscussionActor, input: ReportCommand, revision: number, now: string) {
  if (input.action === 'report-create') {
    const topic = db.prepare('SELECT id,content_version FROM discussion_topics WHERE space=? AND id=? AND hidden=0').get(space, input.topicId);
    if (!topic) throw missing(); const target = input.replyId ? governanceReply(db, input.topicId, input.replyId, false) : topic;
    checkActive(db, space, input.topicId, input.replyId, actor.id);
    if (Number(db.prepare('SELECT count(*) n FROM discussion_reports WHERE space=?').get(space)!.n) >= 10000) throw limit();
    checkBytes(db, space, input.detail); const reportId = randomUUID();
    db.prepare("INSERT INTO discussion_reports VALUES(?,?,?,?,?,?,?,?, 'pending',1,?,?,?)").run(reportId, space, input.topicId, input.replyId, actor.id, target.content_version, input.reason, input.detail, revision, now, now);
    db.prepare("INSERT INTO discussion_report_events VALUES(?,?,1,'pending',?,NULL,?,?)").run(space, reportId, actor.id, now, revision);
    return { reportId, reportStatus: 'pending' as const };
  }
  if (!actor.admin) throw denied(); const row = reportRow(db, space, actor, input.reportId, true);
  if (row.status === input.status) throw new PortalError(422, 'DISCUSSIONS_NO_CHANGE', '举报状态没有变化。');
  if (['resolved', 'dismissed'].includes(row.status) && input.status !== 'reviewing') throw new PortalError(409, 'DISCUSSIONS_REPORT_TRANSITION', '已结案举报只能明确重新进入处理中状态。');
  if (['pending', 'reviewing'].includes(input.status) && !['pending', 'reviewing'].includes(row.status)) checkActive(db, space, row.topic, row.reply, row.reporter);
  if (row.version >= 50) throw limit(); checkBytes(db, space, input.note);
  db.prepare('UPDATE discussion_reports SET status=?,version=version+1,updated=? WHERE space=? AND id=?').run(input.status, now, space, row.id);
  db.prepare('INSERT INTO discussion_report_events VALUES(?,?,?,?,?,?,?,?)').run(space, row.id, row.version + 1, input.status, actor.id, input.note, now, revision);
  return { reportId: input.reportId, reportStatus: input.status };
}
