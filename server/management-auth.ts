import { OAUTH_SCOPES } from './gitea';
import { PortalError, type Identity } from './domain';

export function writeFlag(env: NodeJS.ProcessEnv, name: string) {
  if (env[name] !== undefined && !['true', 'false'].includes(env[name]!)) throw Error(`${name} must be true or false`);
  return env[name] === 'true';
}
export function managementFlags(env: NodeJS.ProcessEnv) {
  const flags = { releasePublish: writeFlag(env, 'WEB_RELEASE_PUBLISH_ENABLED'), notificationRead: writeFlag(env, 'WEB_NOTIFICATION_WRITE_ENABLED'), organizationWrite: writeFlag(env, 'WEB_ORGANIZATION_WRITE_ENABLED'), forkMerge: writeFlag(env, 'WEB_FORK_MERGE_ENABLED') };
  for (const [write, read] of [['WEB_RELEASE_PUBLISH_ENABLED', 'WEB_RELEASES_ENABLED'], ['WEB_NOTIFICATION_WRITE_ENABLED', 'WEB_NOTIFICATIONS_ENABLED'], ['WEB_ORGANIZATION_WRITE_ENABLED', 'WEB_ORGANIZATION_READ_ENABLED'], ['WEB_FORK_MERGE_ENABLED', 'WEB_FORK_DIFF_ENABLED']] as const) {
    if (env[write] === 'true' && env[read] !== 'true') throw Error(`${write} requires ${read}=true`);
  }
  return flags;
}
export function loginScopes(env: NodeJS.ProcessEnv) {
  const flags = managementFlags(env);
  return [...OAUTH_SCOPES.map(s => s === 'read:organization' && flags.organizationWrite ? 'write:organization' : s), ...(env.WEB_NOTIFICATIONS_ENABLED === 'true' ? [flags.notificationRead ? 'write:notification' : 'read:notification'] : [])];
}
// Only exact supported profiles are accepted, not an arbitrary broad grant.
export function requireManagementGrant(identity: Identity, scope: 'read:notification' | 'write:notification' | 'write:organization' | 'write:user') {
  const values = identity.oauthScopes || [], org = values.includes('write:organization') ? 'write:organization' : 'read:organization';
  const notification = values.includes('write:notification') ? 'write:notification' : values.includes('read:notification') ? 'read:notification' : undefined;
  const expected = ['write:user', 'write:repository', 'write:issue', org, ...(notification ? [notification] : [])];
  if (values.length !== expected.length || new Set(values).size !== values.length || values.some(s => !expected.includes(s)) || (scope === 'read:notification' ? !notification : !values.includes(scope))) {
    throw new PortalError(403, scope === 'write:user' ? 'ACCOUNT_REAUTH_REQUIRED' : scope.includes('notification') ? 'NOTIFICATION_REAUTH_REQUIRED' : 'ORGANIZATION_REAUTH_REQUIRED', '当前会话缺少此操作的明确授权，请重新登录并核对授权范围。');
  }
}
