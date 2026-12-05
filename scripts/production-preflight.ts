import { pathToFileURL } from 'node:url';
import { loadConfig } from '../server/app';
import { loadAiConfig } from '../server/ai';
import { loadAgentConfig } from '../server/agent-routes';
import { loadPagesConfig } from '../server/pages';
import { databaseInventory, persistentFile, validateFeaturePolicy } from '../ops/runtime-policy';
import { gitAppendConfig } from '../server/git-append';
import { securityConfig } from '../server/security-routes';

export function preflight(env: NodeJS.ProcessEnv): { ok: boolean; checks: { name: string; ok: boolean }[] } {
  const checks: { name: string; ok: boolean }[] = [];
  const check = (name: string, test: () => boolean) => { let ok = false; try { ok = test(); } catch { /* never echo configuration values or thrown errors */ } checks.push({ name, ok }); };
  const persistent = (path: string | undefined) => !!persistentFile(path);
  check('Production Gitea mode and explicit HTTPS origins/OAuth configuration', () => env.NODE_ENV === 'production' && env.MODE === 'gitea' && loadConfig(env).production && (env.GITEA_CLIENT_SECRET || '').length >= 24);
  check('Portal security database stored under dedicated /data mount', () => persistent(env.SECURITY_DB_PATH));
  check('Campus snapshots and static releases stored under dedicated /data mount', () => persistent(env.CAMPUS_DB_PATH) && env.CAMPUS_DB_PATH !== env.SECURITY_DB_PATH && env.CAMPUS_DB_PATH !== env.AGENT_DB_PATH);
  check('All feature values and read/write dependencies reviewed', () => { validateFeaturePolicy(env); gitAppendConfig(env); return true; });
  check('All configured databases including disabled retained journals are persistent and distinct', () => { databaseInventory(env); return true; });
  check('Publication governance has verified native enforcement and a dedicated credential', () => {
    if (env.WEB_PUBLICATION_REVIEW_ENABLED !== 'true' && env.WEB_PLATFORM_ADMIN_ENABLED !== 'true') return true;
    const policyFile = persistentFile(env.PUBLICATION_NATIVE_POLICY_PATH);
    return env.PUBLICATION_NATIVE_GUARD_VERIFIED === 'true' && /^[a-f0-9]{40}$/i.test(env.PUBLICATION_GITEA_ADMIN_TOKEN ?? '') &&
      !!policyFile && !databaseInventory(env).some(({ file }) => [file, file + '-wal', file + '-shm'].includes(policyFile));
  });
  check('Optional static hosting uses an isolated HTTPS origin', () => { loadPagesConfig(env, loadConfig(env).portalOrigin, true); return true; });
  check('Public Pages requires a separate well-formed reader token', () => !env.PAGES_ORIGIN && !env.PAGES_READ_TOKEN || !!env.PAGES_ORIGIN && !!env.PAGES_READ_TOKEN && env.PAGES_READ_TOKEN.length >= 20 && env.PAGES_READ_TOKEN.length <= 4096 && !/\s/.test(env.PAGES_READ_TOKEN) && ![env.GITEA_CLIENT_SECRET, env.AI_API_KEY, env.METRICS_TOKEN, env.AUTOMATION_TOKEN, env.AGENT_VERIFIER_TOKEN, env.AUTOMATION_WEBHOOK_SECRET].includes(env.PAGES_READ_TOKEN));
  check('Independent 32+ character metrics token', () => (env.METRICS_TOKEN || '').length >= 32 && env.METRICS_TOKEN !== env.GITEA_CLIENT_SECRET && env.METRICS_TOKEN !== env.AI_API_KEY);
  check('Configured service credentials are not reused between roles', () => {
    const secrets = [env.GITEA_CLIENT_SECRET, env.AI_API_KEY?.trim(), env.METRICS_TOKEN, env.AUTOMATION_TOKEN, env.AUTOMATION_WEBHOOK_SECRET, env.PAGES_READ_TOKEN, env.AGENT_VERIFIER_TOKEN, env.AGENT_ENCRYPTION_KEY, env.COPILOT_AGENT_ENCRYPTION_KEY, env.PUBLICATION_GITEA_ADMIN_TOKEN].filter(Boolean);
    return new Set(secrets).size === secrets.length;
  });
  check('Explicit maintenance setting', () => ['true', 'false'].includes(env.MAINTENANCE_MODE || ''));
  check('Valid optional AI configuration', () => { loadAiConfig(env); return true; });
  check('Immutable portal image reference', () => /^[a-z0-9][a-z0-9./:_-]*@sha256:[a-f0-9]{64}$/i.test(env.PORTAL_IMAGE || ''));
  check('Explicit Coding Agent enable/disable and isolated verifier configuration', () => {
    if (env.AGENT_ENABLED === 'false') return true;
    const config = loadAgentConfig(env);
    return env.AGENT_ENABLED === 'true' && !!config?.verifier && !!loadAiConfig(env) && persistent(env.AGENT_DB_PATH) && env.AGENT_DB_PATH !== env.SECURITY_DB_PATH && !/^([a-f0-9])\1{63}$/i.test(env.AGENT_ENCRYPTION_KEY || '') && new Set([env.AGENT_VERIFIER_TOKEN, env.METRICS_TOKEN, env.AI_API_KEY, env.GITEA_CLIENT_SECRET]).size === 4;
  });
  check('Automation disabled or accepted by runtime configuration with durable audit', () => {
    const config = securityConfig(env, env.MODE || '', env.PORTAL_ORIGIN || '');
    return !config.configured || persistent(config.dbPath);
  });
  return { ok: checks.every(check => check.ok), checks };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Only process environment; no dotenv loading, config file reads, network or secret output.
  const result = preflight(process.env); console.log(JSON.stringify(result, null, 2)); if (!result.ok) process.exitCode = 1;
}
