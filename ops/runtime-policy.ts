import { posix } from 'node:path';
import { lifecycleConfig } from '../server/repository-lifecycle';
import { managementFlags } from '../server/management-auth';

// One inventory for production preflight, stopped backups and C handoff.
// These are deployment requirements; no network or filesystem access occurs here.
export const FEATURE_FLAGS = [
  'WEB_WRITE_ENABLED', 'WEB_REFS_ENABLED', 'WEB_FORKS_ENABLED', 'WEB_FORK_DIFF_ENABLED',
  'WEB_FORK_SYNC_PREVIEW_ENABLED', 'WEB_FORK_REVIEWS_ENABLED', 'WEB_FORK_REVIEW_WRITE_ENABLED',
  'WEB_PR_REVIEWER_REQUESTS_ENABLED', 'WEB_PR_REVIEWER_REQUEST_WRITE_ENABLED',
  'WEB_ISSUE_LABELS_ENABLED', 'WEB_LABEL_LIFECYCLE_ENABLED', 'WEB_ISSUE_ASSIGNEES_ENABLED',
  'WEB_ISSUE_MILESTONES_ENABLED', 'WEB_MILESTONE_LIFECYCLE_ENABLED', 'WEB_DISCUSSION_CONTENT_ENABLED',
  'WEB_ISSUE_RELATIONS_ENABLED', 'WEB_ISSUE_GOVERNANCE_ENABLED', 'WEB_SOCIAL_ENABLED',
  'WEB_SOCIAL_WRITE_ENABLED', 'WEB_SOCIAL_LISTS_ENABLED', 'WEB_ISSUE_SEARCH_ENABLED',
  'WEB_ISSUE_TEMPLATES_ENABLED', 'WEB_PROJECTS_READ_ENABLED', 'WEB_PROJECTS_WRITE_ENABLED',
  'WEB_PROJECT_COLUMNS_ENABLED', 'WEB_PROJECT_CARD_PLACEMENT_ENABLED', 'WEB_WIKI_ENABLED',
  'WEB_WIKI_WRITE_ENABLED', 'WEB_WIKI_HISTORY_ENABLED', 'WEB_SUBSCRIPTIONS_ENABLED',
  'WEB_NOTIFICATIONS_ENABLED', 'WEB_NOTIFICATION_WRITE_ENABLED', 'WEB_RELEASES_ENABLED',
  'WEB_RELEASE_MANAGE_ENABLED', 'WEB_RELEASE_PUBLISH_ENABLED', 'WEB_ORGANIZATION_READ_ENABLED',
  'WEB_ORGANIZATION_WRITE_ENABLED', 'WEB_ORGANIZATION_TRANSFER_ENABLED', 'WEB_FORK_MERGE_ENABLED',
  'WEB_REPOSITORY_ARCHIVE_ENABLED', 'WEB_REPOSITORY_LIFECYCLE_ENABLED', 'WEB_REPOSITORY_IMPORT_ENABLED',
  'WEB_PUBLICATION_REVIEW_ENABLED', 'WEB_PLATFORM_ADMIN_ENABLED', 'PUBLICATION_NATIVE_GUARD_VERIFIED',
  'WEB_ACCOUNT_ENABLED', 'WEB_ACCOUNT_WRITE_ENABLED', 'WEB_BINARY_WRITE_ENABLED',
  'WEB_REF_MANAGEMENT_ENABLED', 'WEB_PR_REVIEW_COMMENTS_ENABLED', 'WEB_PR_REVIEW_RESOLUTION_ENABLED',
  'WEB_CODEOWNER_PROTECTION_ENABLED', 'WEB_CODEOWNER_PROTECTION_WRITE_ENABLED',
  'WEB_PAGES_AGENT_ENABLED', 'WEB_VSIX_WORKBENCH_ENABLED', 'WEB_VSIX_SIGNALS_ENABLED', 'WEB_COPILOT_AGENT_ENABLED',
  'AUTO_PR_ENABLED', 'AUTO_PR_APPEND_ENABLED', 'AGENT_ENABLED', 'SECURITY_OSV_ENABLED',
] as const;

export const FEATURE_DEPENDENCIES = [
  ['WEB_ACCOUNT_WRITE_ENABLED', 'WEB_ACCOUNT_ENABLED'],
  ['WEB_BINARY_WRITE_ENABLED', 'WEB_WRITE_ENABLED'],
  ['WEB_LABEL_LIFECYCLE_ENABLED', 'WEB_ISSUE_LABELS_ENABLED'],
  ['WEB_MILESTONE_LIFECYCLE_ENABLED', 'WEB_ISSUE_MILESTONES_ENABLED'],
  ['WEB_PR_REVIEWER_REQUEST_WRITE_ENABLED', 'WEB_PR_REVIEWER_REQUESTS_ENABLED'],
  ['WEB_PR_REVIEW_RESOLUTION_ENABLED', 'WEB_PR_REVIEW_COMMENTS_ENABLED'],
  ['WEB_CODEOWNER_PROTECTION_WRITE_ENABLED', 'WEB_CODEOWNER_PROTECTION_ENABLED'],
  ['WEB_RELEASE_PUBLISH_ENABLED', 'WEB_RELEASES_ENABLED'],
  ['WEB_RELEASE_MANAGE_ENABLED', 'WEB_RELEASES_ENABLED'],
  ['WEB_NOTIFICATION_WRITE_ENABLED', 'WEB_NOTIFICATIONS_ENABLED'],
  ['WEB_ORGANIZATION_WRITE_ENABLED', 'WEB_ORGANIZATION_READ_ENABLED'],
  ['WEB_ORGANIZATION_TRANSFER_ENABLED', 'WEB_REPOSITORY_LIFECYCLE_ENABLED'],
  ['WEB_REPOSITORY_IMPORT_ENABLED', 'WEB_REPOSITORY_LIFECYCLE_ENABLED'],
  ['WEB_FORK_MERGE_ENABLED', 'WEB_FORK_DIFF_ENABLED'],
  ['WEB_PROJECTS_WRITE_ENABLED', 'WEB_PROJECTS_READ_ENABLED'],
  ['WEB_PROJECT_COLUMNS_ENABLED', 'WEB_PROJECTS_READ_ENABLED'],
  ['WEB_PROJECT_CARD_PLACEMENT_ENABLED', 'WEB_PROJECTS_READ_ENABLED'],
  ['WEB_SOCIAL_WRITE_ENABLED', 'WEB_SOCIAL_ENABLED'],
  ['WEB_SOCIAL_LISTS_ENABLED', 'WEB_SOCIAL_ENABLED'],
  ['WEB_WIKI_WRITE_ENABLED', 'WEB_WIKI_ENABLED'],
  ['WEB_WIKI_HISTORY_ENABLED', 'WEB_WIKI_ENABLED'],
  ['AUTO_PR_ENABLED', 'WEB_WRITE_ENABLED'],
  ['AUTO_PR_APPEND_ENABLED', 'AUTO_PR_ENABLED'],
] as const;

export function validateFeaturePolicy(env: NodeJS.ProcessEnv) {
  for (const key of FEATURE_FLAGS) {
    if (env[key] !== undefined && !['true', 'false'].includes(env[key]!)) throw Error('Invalid feature flag');
  }
  for (const key of Object.keys(env)) {
    if (/^(WEB_.*|AUTO_PR.*|AGENT.*)_ENABLED$/.test(key) && !(FEATURE_FLAGS as readonly string[]).includes(key)) throw Error('Unreviewed feature flag');
  }
  for (const [feature, dependency] of FEATURE_DEPENDENCIES) {
    if (env[feature] === 'true' && env[dependency] !== 'true') throw Error('Missing feature dependency');
  }
  // Native draft isolation remains NO_GO. A production gate must never endorse it.
  if (env.WEB_FORK_REVIEW_WRITE_ENABLED === 'true') throw Error('Review submission is not approved');
  managementFlags(env);
  lifecycleConfig(env);
}

export const DATABASE_KEYS = [
  'SECURITY_DB_PATH', 'CAMPUS_DB_PATH', 'REPOSITORY_LIFECYCLE_DB_PATH', 'PUBLICATION_REVIEW_DB_PATH',
  'ORGANIZATION_DB_PATH', 'AGENT_DB_PATH', 'COPILOT_AGENT_DB_PATH', 'DISCUSSIONS_DB_PATH', 'PUBLIC_CONTRIBUTIONS_DB_PATH', 'PROJECT_REPORT_DB_PATH',
] as const;
export type DatabaseKey = typeof DATABASE_KEYS[number];

// The production Compose template mounts /data. Use POSIX semantics even when
// validating that Linux template on Windows. Bare /data is a directory, not a DB.
export function persistentFile(value: string | undefined): string | null {
  if (!value || !value.startsWith('/data/') || /[\\\x00-\x1f\x7f]/.test(value)) return null;
  const normalized = posix.normalize(value);
  return normalized === value && !value.endsWith('/') && normalized.startsWith('/data/') ? normalized : null;
}

export function databaseInventory(env: NodeJS.ProcessEnv) {
  const required = new Set<DatabaseKey>(['SECURITY_DB_PATH', 'CAMPUS_DB_PATH']);
  if (env.WEB_REPOSITORY_LIFECYCLE_ENABLED === 'true') required.add('REPOSITORY_LIFECYCLE_DB_PATH');
  if (env.WEB_ORGANIZATION_WRITE_ENABLED === 'true') required.add('ORGANIZATION_DB_PATH');
  if (env.AGENT_ENABLED === 'true') required.add('AGENT_DB_PATH');
  if (env.WEB_COPILOT_AGENT_ENABLED === 'true') required.add('COPILOT_AGENT_DB_PATH');
  if (env.WEB_INDEPENDENT_DISCUSSIONS_ENABLED === 'true') required.add('DISCUSSIONS_DB_PATH');
  if (env.WEB_PUBLIC_CONTRIBUTIONS_ENABLED === 'true') required.add('PUBLIC_CONTRIBUTIONS_DB_PATH');
  if (env.WEB_PROJECT_REPORTS_ENABLED === 'true') required.add('PROJECT_REPORT_DB_PATH');
  if (env.WEB_PUBLICATION_REVIEW_ENABLED === 'true' || env.WEB_PLATFORM_ADMIN_ENABLED === 'true') required.add('PUBLICATION_REVIEW_DB_PATH');
  const entries = DATABASE_KEYS.filter(key => required.has(key) || !!env[key]).map(key => {
    const file = persistentFile(env[key]);
    if (!file) throw Error('Missing or non-persistent database');
    return { key, file, relative: file.slice('/data/'.length) };
  });
  const paths = entries.flatMap(({ file }) => [file, file + '-wal', file + '-shm']);
  if (new Set(paths).size !== paths.length) throw Error('Database or SQLite sidecar collision');
  for (const a of entries) for (const b of entries) {
    if (a !== b && b.file.startsWith(a.file + '/')) throw Error('Database path used as directory');
  }
  return entries;
}
