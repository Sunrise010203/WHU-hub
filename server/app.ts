import { MAX_OFFICE_EDIT_BYTES, MAX_PDF_PREVIEW_BYTES } from '../shared/version-lifecycle';
import { independentDiscussionRoutes } from './independent-discussion-routes';
import { projectAutomationRoutes } from './project-automation-routes';
import { projectAutomationBindings } from './project-automation-input';
import { projectAutomationRecoveryRoutes } from './project-automation-recovery-routes';
import { projectFieldRuleRoutes } from './project-field-rule-routes';
import { projectBurndownRoutes } from './project-burndown-routes';
import { projectCustomFieldRoutes } from './project-custom-field-routes';
import { projectRoadmapRoutes } from './project-roadmap-routes';
import { projectPortfolioRoutes } from './project-portfolio-routes';
import { projectPlanningRoutes } from './project-planning-routes';
import { projectRecursivePlanningRoutes } from './project-recursive-planning-routes';
import { projectResourceSchedulingRoutes } from './project-resource-scheduling-routes';
import { projectSchedulingConfigRoutes } from './project-scheduling-config-routes';
import { fileBlameRoutes } from './file-blame';
import { projectSavedViewRoutes } from './project-saved-view-routes';
import { projectSavedRoadmapRoutes } from './project-saved-roadmap-routes';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import serveStatic from '@fastify/static';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, lstatSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { FixedTreeResponse, MeResponse } from '../shared/contracts';
import { AI_MAX_QUESTION_CHARS } from '../shared/contracts';
import { answerProjectQuestion, loadAiConfig, validateAiHistory } from './ai';
import { buildBranchProjectContext, withinDeadline } from './project-context';
import { DemoAdapter, DEMO_USERS } from './demo';
import { GiteaAdapter } from './gitea';
import { createAiBudget } from './ai-budget';
import { aiCollaborationRoutes } from './ai-collaboration-routes';
import { ciRoutes } from './ci-routes';
import { securityRoutes } from './security-routes';
import { agentRoutes } from './agent-routes';
import { cloudAgentRoutes } from './cloud-agent-routes';
import { cloudWebhook, loadCloudConfig } from './cloud-agent-service';
import { copilotAgentRoutes } from './copilot-agent-routes';
import { operationsRoutes } from './operations';
import { collaborationRoutes } from './collaboration-routes';
import { webChangeRoutes } from './web-change-routes';
import { workspaceRoutes } from './workspace-routes';
import { repositoryAccessRoutes } from './repository-access';
import { discoveryOptions } from './discovery-options';
import { starRankingRoutes } from './star-ranking';
import { homeHighlightsRoutes } from './home-highlights';
import { autoPrRoutes } from './auto-pr-routes';
import { repositoryArchiveRoutes } from './repository-archive-routes';
import { repositoryLifecycleRoutes } from './repository-lifecycle-routes';
import { publicationReviewRoutes } from './publication-review-routes';
import { refRoutes } from './ref-routes';
import { forkRoutes } from './fork-routes';
import { forkDiffRoutes } from './fork-diff-routes';
import { forkSyncPreviewRoutes } from './fork-sync-preview-routes';
import { forkReviewRoutes } from './fork-review-routes';
import { isolatedPullReviewRoutes } from './isolated-pull-review-routes';
import { nativeReviewThreadRoutes } from './native-review-thread-routes';
import { nativePrDraftRoutes } from './native-pr-draft-routes';
import { prReviewerRequestRoutes } from './pr-reviewer-request-routes';
import { prReviewCommentRoutes } from './pr-review-comment-routes';
import { advancedProtectionRoutes } from './advanced-protection-routes';
import { issueMetadataRoutes } from './issue-metadata-routes';
import { discussionContentRoutes } from './discussion-content-routes';
import { nativeIssueContentRoutes } from './native-issue-content-routes';
import { issueGovernanceRoutes } from './issue-governance-routes';
import { issueDependenciesRoutes } from './issue-dependencies-routes';
import { issueRelationsRoutes } from './issue-relations-routes';
import { projectMembershipRoutes } from './project-membership-routes';
import { socialRoutes } from './social-routes';
import { publicContributionRoutes } from './public-contributions';
import { projectReportRoutes } from './project-reports';
import { issueSearchRoutes } from './issue-search-routes';
import { projectsManagementRoutes } from './projects-management-routes';
import { projectColumnsRoutes } from './project-columns-routes';
import { projectCardPlacementRoutes } from './project-card-placement-routes';
import { projectsReadRoutes } from './projects-read-routes';
import { issueTemplatesRoutes } from './issue-templates-routes';
import { wikiRoutes } from './wiki-routes';
import { subscriptionRoutes } from './subscription-routes';
import { releaseRoutes } from './release-routes';
import { notificationRoutes } from './notification-routes';
import { notificationFlag } from './notifications';
import { notificationCountFlag } from './notification-count';
import { organizationRoutes } from './organization-routes';
import { organizationReadFlag } from './organizations';
import { managementFlags, loginScopes, writeFlag } from './management-auth';
import { subscriptionFlag } from './subscriptions';
import { refWriteEnabled } from './refs';
import { metadataFlag } from './issue-metadata';
import { organizationManagementRoutes } from './organization-management-routes';
import { accountFlags } from './account';
import { accountRoutes } from './account-routes';
import { accountSessionRoutes, type AccountSessionRecord } from './account-session-routes';
import { portalSessionConfig } from './account-session-path';
import { PortalSessionStore } from './account-session-store';
import { anonymousSessionAdmission } from './session-admission';
import { staticFileGuard } from './static-file-guard';
import { isPortalPage } from './portal-pages';
import { publicSitemap, renderPublicHelp, renderPublicLogin, renderPublicNotFound } from './public-pages';
import { forkMergeRoutes } from './fork-merge-routes';
import { campusRoutes, createCampusStore } from './campus-routes';
import { pagesRoutes } from './pages';
import { createPagesAgent, newPagesAgentProjectName, pagesAgentRequestKind, requireDeviceRequest } from './pages-agent';
import { createVsixHandoffs, vsixApi, type CampusHandoff, type IssueHandoff } from './vsix-handoff';
import { pagesAgentConnect } from '../shared/pages-agent';
import { vsixSignalsConnect } from '../shared/vsix-signals';
import { vsixSignalsProfile, vsixSignalsRequestKind, vsixSignalsRoutes, vsixSignalsTarget } from './vsix-signals';
import { issueVersion } from './vsix-task-context';
import { homeAiRoutes } from './home-ai';
import { missing, PortalError, validCommit, validPath, validRef, type Identity } from './domain';

export interface Config { mode: 'demo' | 'gitea'; host: string; port: number; portalOrigin: string; giteaUrl: string; clientId: string; clientSecret: string; production: boolean }
const loopback = (value: string) => ['127.0.0.1', 'localhost', '::1', '[::1]', '::ffff:127.0.0.1'].includes(value);
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production';
  const mode = env.MODE || 'demo';
  if (!['demo', 'gitea'].includes(mode)) throw new Error('MODE must be demo or gitea');
  if (production && mode === 'demo') throw new Error('Demo mode is forbidden in production');
  const host = env.HOST || '127.0.0.1', port = Number(env.PORT || 4181);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be a valid port');
  if (mode === 'demo' && !loopback(host)) throw new Error('Demo mode must bind to loopback');
  const portalOrigin = env.PORTAL_ORIGIN || 'http://127.0.0.1:4180';
  const portal = new URL(portalOrigin);
  if (portal.origin !== portalOrigin || portal.username || portal.password || !['http:', 'https:'].includes(portal.protocol)) throw new Error('PORTAL_ORIGIN must be an HTTP(S) origin without a path');
  if (mode === 'demo' && !loopback(portal.hostname)) throw new Error('Demo portal must use a loopback origin');
  if (production && (!env.PORTAL_ORIGIN || portal.protocol !== 'https:')) throw new Error('Production requires an explicit HTTPS PORTAL_ORIGIN');
  const giteaUrl = (env.GITEA_URL || '').replace(/\/+$/, '');
  if (mode === 'gitea') {
    if (!giteaUrl || !env.GITEA_CLIENT_ID || !env.GITEA_CLIENT_SECRET) throw new Error('Gitea mode requires GITEA_URL, GITEA_CLIENT_ID and GITEA_CLIENT_SECRET');
    const url = new URL(giteaUrl);
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/' || !['https:', 'http:'].includes(url.protocol)) throw new Error('GITEA_URL must be an HTTP(S) origin');
    if (url.protocol !== 'https:' && !loopback(url.hostname)) throw new Error('Non-loopback Gitea requires HTTPS');
    if (production && url.protocol !== 'https:') throw new Error('Production Gitea requires HTTPS');
  }
  return { mode: mode as Config['mode'], host, port, portalOrigin, giteaUrl: mode === 'gitea' ? giteaUrl : '', clientId: env.GITEA_CLIENT_ID || '', clientSecret: env.GITEA_CLIENT_SECRET || '', production };
}
interface Session extends AccountSessionRecord { csrf: string; oauth?: { state: string; verifier: string; expiresAt: number; scopes: readonly string[]; consumed?: boolean; destination?: typeof pagesAgentConnect | typeof vsixSignalsConnect } }
interface AppOptions { env?: NodeJS.ProcessEnv; demoAdapter?: DemoAdapter; fetch?: typeof fetch; aiFetch?: typeof fetch; securityFetch?: typeof fetch; verifierFetch?: typeof fetch; staticRoot?: string | false; pagesListen?: boolean }
const sessionTTL = 8 * 60 * 60 * 1000;
const anonymousTTL = 10 * 60 * 1000;
const token = () => randomBytes(32).toString('base64url');
const equal = (a: unknown, b: string) => typeof a === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const integer = (value: unknown, fallback: number, max: number) => {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || Number(value) > max) throw new PortalError(400, 'INVALID_QUERY', '分页参数无效。');
  return Number(value);
};

export async function createApp(options: AppOptions = {}) {
  const config = loadConfig(options.env);
  const notificationsEnabled = notificationFlag(options.env ?? process.env);
  const notificationCountEnabled = notificationCountFlag(options.env ?? process.env);
  const organizationReadEnabled = organizationReadFlag(options.env ?? process.env);
  const writeCapabilities = managementFlags(options.env ?? process.env);
  const accountCapabilities = accountFlags(options.env ?? process.env);
  const aiConfig = loadAiConfig(options.env ?? process.env);
  const sharedSessions = portalSessionConfig(options.env ?? process.env, config.mode, options.staticRoot ? [options.staticRoot] : []);
  const sessionDirectory = sharedSessions.file && (sharedSessions.enabled || lstatSync(sharedSessions.file, { throwIfNoEntry: false }))
    ? new PortalSessionStore(sharedSessions.file, { origin: config.giteaUrl, clientId: config.clientId }, sharedSessions.enabled, options.staticRoot ? [options.staticRoot] : []) : undefined;
  const bootId = randomBytes(24).toString('base64url');
  const app = Fastify({ logger: false, bodyLimit: 16 * 1024, trustProxy: false, requestTimeout: 30_000 });
  app.addHook('onClose', async () => sessionDirectory?.close());
  const adapter = config.mode === 'demo' ? options.demoAdapter || new DemoAdapter() : new GiteaAdapter(config, options.fetch);
  const sessions = new Map<string, Session>();
  const admitAnonymous = anonymousSessionAdmission();
  const campusStore = createCampusStore(options.env ?? process.env, config.mode);
  app.addHook('onClose', async () => campusStore.close());
  const aiBudgets = createAiBudget();
  const requestSessions = new WeakMap<FastifyRequest, Session>();
  const cookieName = config.production ? '__Host-luojia_session' : `luojia_session_${config.port}`;
  await app.register(cookie);
  let lastSweep = 0;
  const sessionProof = (session: AccountSessionRecord) => ({ managementId: session.managementId, userId: session.identity!.user.id, bootId, createdAt: session.createdAt, expiresAt: session.expiresAt });
  const terminate = (session: Session) => {
    if (!sessionDirectory || !session.identity) return;
    try { sessionDirectory.revoke(sessionProof(session), { id: session.managementId }); }
    catch (error) { if (!(error instanceof PortalError && error.code === 'SESSION_EXPIRED')) throw error; }
  };
  const setCookie = (reply: FastifyReply, session: Session) => reply.setCookie(cookieName, session.id, { httpOnly: true, secure: config.production || config.portalOrigin.startsWith('https:'), sameSite: 'lax', path: '/', maxAge: (session.expiresAt - session.createdAt) / 1000 });
  const newSession = (reply: FastifyReply, identity?: Identity, rotation = false) => {
    const now = Date.now(); let anonymous = 0, oldest: Session | undefined;
    for (const [id, session] of sessions) {
      if (session.expiresAt <= now) sessions.delete(id);
      else if (!session.identity) { anonymous++; if (!oldest || session.createdAt < oldest.createdAt) oldest = session; }
    }
    if (!identity && anonymous >= 2000) {
      // Logout must invalidate its authenticated predecessor even when anonymous capacity is full.
      if (rotation && oldest) sessions.delete(oldest.id);
      else {
        reply.header('Retry-After', String(Math.max(1, Math.min(600, Math.ceil((oldest!.expiresAt - now) / 1000)))));
        throw new PortalError(429, 'SESSION_THROTTLED', '登录请求较多，请稍后重试。');
      }
    }
    if (sessions.size >= 20_000) throw new PortalError(503, 'SESSION_CAPACITY', '当前登录人数较多，请稍后重试。');
    if (!identity && !rotation && admitAnonymous()) {
      reply.header('Retry-After', '1');
      throw new PortalError(429, 'SESSION_THROTTLED', '登录请求较多，请稍后重试。');
    }
    const session: Session = { id: token(), managementId: randomBytes(24).toString('base64url'), createdAt: now, csrf: token(), expiresAt: now + (identity ? sessionTTL : anonymousTTL), identity };
    if (identity) sessionDirectory?.register(sessionProof(session));
    sessions.set(session.id, session); setCookie(reply, session); return session;
  };
  const rotate = (request: FastifyRequest, reply: FastifyReply, identity?: Identity) => {
    const old = requestSessions.get(request); if (old) { terminate(old); sessions.delete(old.id); }
    const fresh = newSession(reply, identity, true); requestSessions.set(request, fresh); return fresh;
  };
  const sessionFor = (request: FastifyRequest) => requestSessions.get(request)!;
  const environment = options.env ?? process.env;
  const automationBindings = projectAutomationBindings(environment.PROJECT_AUTOMATION_BINDINGS);
  let copilotAgentEnabled = false;
  const cloudAgent = adapter instanceof GiteaAdapter
    ? loadCloudConfig(environment, config.giteaUrl, options.staticRoot ?? fileURLToPath(new URL('../dist/', import.meta.url)))
    : null;
  const portalUrl = new URL(config.portalOrigin);
  const vsixHandoffs = environment.WEB_VSIX_WORKBENCH_ENABLED === 'true' && config.mode === 'gitea' &&
    (portalUrl.protocol === 'https:' || environment.NODE_ENV === 'test' && loopback(portalUrl.hostname))
    ? createVsixHandoffs<IssueHandoff | CampusHandoff>(config.portalOrigin) : undefined;
  const connectionOwnerIsLive = (owner: { sessionId: string; userId: number }) => {
    const session = sessions.get(owner.sessionId);
    if (!session?.identity || session.identity.user.id !== owner.userId || session.expiresAt <= Date.now()) return false;
    try { sessionDirectory?.assertActive(sessionProof(session)); return true; } catch { return false; }
  };
  const vsixSignals = environment.WEB_VSIX_SIGNALS_ENABLED === 'true' && config.mode === 'gitea' && portalUrl.protocol === 'https:' && config.giteaUrl.startsWith('https:')
    ? createPagesAgent(config.portalOrigin, connectionOwnerIsLive, vsixSignalsProfile) : undefined;
  const pagesAgent = environment.WEB_PAGES_AGENT_ENABLED === 'true' && environment.PAGES_ORIGIN &&
    (config.mode === 'gitea' && portalUrl.protocol === 'https:' || environment.NODE_ENV === 'test' && loopback(portalUrl.hostname))
    ? createPagesAgent(config.portalOrigin, connectionOwnerIsLive) : undefined;
  const giteaLogoutUrl = config.mode === 'gitea' && environment.GITEA_LOGOUT_BRIDGE_ENABLED === 'true'
    ? `${config.giteaUrl}/whu-portal-logout` : undefined;
  const giteaLogoutOrigin = giteaLogoutUrl ? new URL(giteaLogoutUrl).origin : '';
  const revokeUserSessions = (userId: number) => {
    for (const [id, session] of sessions) {
      if (session.identity?.user.id !== userId) continue;
      try { terminate(session); }
      finally { sessions.delete(id); session.identity = undefined; }
    }
  };
  const collaborationAvailability = {
    subscriptions: subscriptionFlag(environment),
    notifications: notificationsEnabled,
    notificationCount: notificationCountEnabled,
    refWrite: refWriteEnabled(environment),
    issueMetadata: {
      labels: metadataFlag(environment, 'WEB_ISSUE_LABELS_ENABLED'),
      assignees: metadataFlag(environment, 'WEB_ISSUE_ASSIGNEES_ENABLED'),
      milestone: metadataFlag(environment, 'WEB_ISSUE_MILESTONES_ENABLED'),
    },
    issueTemplates: {
      config: metadataFlag(environment, 'WEB_ISSUE_TEMPLATE_CONFIG_ENABLED'),
      form: metadataFlag(environment, 'WEB_ISSUE_FORMS_ENABLED'),
      markdown: metadataFlag(environment, 'WEB_ISSUE_MARKDOWN_APPLY_ENABLED'),
    },
    nativeReviewThreads: writeFlag(environment, 'WEB_NATIVE_REVIEW_THREADS_ENABLED'),
    nativePullDrafts: writeFlag(environment, 'WEB_NATIVE_PR_DRAFTS_ENABLED'),
    account: accountCapabilities.read,
  };
  const me = (session: Session): MeResponse => {
    const user = session.identity?.user || null;
    const signedIn = !!user && config.mode === 'gitea';
    const projectReports = signedIn && environment.WEB_PROJECT_REPORTS_ENABLED === 'true';
    const automationBoards = user && automationBindings?.get(user.id);
    return {
      user, mode: config.mode, giteaUrl: config.giteaUrl, csrfToken: session.csrf,
      ...(user && config.mode === 'demo' && environment.LOCAL_DEMO_STAR_ENABLED === 'true' && { localDemoStar: true }),
      ...(session.identity && governance && { roles: governance.roles(session.identity) }),
      ...(signedIn && { collaborationFeatures: {
        ...collaborationAvailability,
        ...(governance?.reviewEnabled && { publicationReview: true }),
        ...(environment.WEB_PUBLICATION_MULTISTAGE_ENABLED === 'true' && governance?.reviewEnabled && { publicationMultistage: true }),
        ...(governance?.adminEnabled && { platformAdministration: true }),
        ...(environment.WEB_WRITE_ENABLED === 'true' && { webWrite: true }),
        socialRead: environment.WEB_SOCIAL_ENABLED === 'true',
        socialWrite: environment.WEB_SOCIAL_ENABLED === 'true' && environment.WEB_SOCIAL_WRITE_ENABLED === 'true',
        documentUpload: environment.WEB_WRITE_ENABLED === 'true' && environment.WEB_BINARY_WRITE_ENABLED === 'true',
        ...(config.mode === 'gitea' && environment.WEB_WRITE_ENABLED === 'true' && environment.WEB_BINARY_WRITE_ENABLED === 'true' && environment.AUTO_PR_APPEND_ENABLED === 'true' && { documentReviewRevision: true }),
        documentReviewerRequest: environment.WEB_PR_REVIEWER_REQUESTS_ENABLED === 'true' && environment.WEB_PR_REVIEWER_REQUEST_WRITE_ENABLED === 'true',
        projectReports, moderateProjectReports: projectReports && (environment.PROJECT_REPORT_MODERATOR_IDS ?? '').split(',').includes(String(user.id)),
        publicContributions: environment.WEB_PUBLIC_CONTRIBUTIONS_ENABLED === 'true',
        ...(vsixHandoffs && { vsixWorkbench: true }),
        ...(vsixSignals && { vsixSignals: true }),
        ...(cloudAgent && { cloudAgent: true }),
        ...(copilotAgentEnabled && !!aiConfig && { copilotAgent: true }),
        isolatedPullReview: environment.WEB_ISOLATED_PULL_REVIEWS_ENABLED === 'true',
        ...(config.mode === 'gitea' && environment.WEB_PROJECTS_PORTFOLIO_ENABLED === 'true' && { projectPortfolio: true }),
        ...(config.mode === 'gitea' && environment.WEB_PROJECTS_RESOURCE_SCHEDULING_ENABLED === 'true' && { projectResourceScheduling: true }),
        ...(config.mode === 'gitea' && environment.WEB_PROJECTS_SCHEDULING_CONFIG_ENABLED === 'true' && { projectSchedulingConfigs: true }),
        ...(config.mode === 'gitea' && environment.WEB_PROJECTS_AUTOMATION_CONFIG_ENABLED === 'true' && (!automationBindings || automationBoards) && { projectAutomation: {
          defaults: environment.WEB_PROJECTS_DEFAULTS_ENABLED === 'true',
          iterations: environment.WEB_PROJECTS_ITERATIONS_ENABLED === 'true',
          recurring: environment.WEB_PROJECTS_RECURRING_ENABLED === 'true',
          ...(automationBoards && { boards: automationBoards }),
        } }),
        ...(config.mode === 'gitea' && environment.WEB_PROJECTS_SAVED_ROADMAPS_ENABLED === 'true' && { projectSavedRoadmaps: true }),
        ...(environment.WEB_CODE_SEARCH_ENABLED === 'true' && { codeSearch: true }),
        ...(config.mode === 'gitea' && environment.WEB_CODE_BLAME_ENABLED === 'true' && { codeBlame: true }),
      } }),
    };
  };
  const requireUser = async (request: FastifyRequest): Promise<Identity> => {
    const session = sessionFor(request);
    if (!session.identity) throw new PortalError(401, 'LOGIN_REQUIRED', '请先登录，再访问项目。');
    const identity = session.identity, id = identity.user.id, login = identity.user.login;
    const prove = () => {
      if (sessions.get(session.id) !== session || session.identity !== identity || identity.user.id !== id || identity.user.login !== login || session.expiresAt <= Date.now()) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
      if (governance?.accountSuspended(id)) throw new PortalError(401, 'ACCOUNT_DISABLED', '账号无法使用，请联系管理员。');
      sessionDirectory?.assertActive(sessionProof(session));
    };
    try {
      prove();
      const user = await adapter.currentUser(identity);
      prove();
      if (user.id !== id || user.login !== login) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
      identity.user = user; return identity;
    } catch (error) {
      if (error instanceof PortalError && error.status === 401 && session.identity === identity) {
        try { terminate(session); } finally { sessions.delete(session.id); session.identity = undefined; }
      }
      throw error;
    }
  };
  const currentUser = async (request: FastifyRequest) => {
    const identity = await requireUser(request), session = sessionFor(request);
    if (!sessions.has(session.id) || session.expiresAt <= Date.now()) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
    return identity;
  };
  const governance = adapter instanceof GiteaAdapter
    ? publicationReviewRoutes(app, adapter, { env: environment, staticRoot: options.staticRoot, current: currentUser, revoke: revokeUserSessions })
    : undefined;
  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff').header('Referrer-Policy', 'no-referrer').header('X-Frame-Options', 'DENY');
    reply.header('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'" + (giteaLogoutOrigin ? ` ${giteaLogoutOrigin}` : ''));
    if (config.production) reply.header('Strict-Transport-Security', 'max-age=31536000');
    if (config.mode === 'demo' && (!loopback(request.ip) || !loopback(request.hostname))) throw new PortalError(403, 'DEMO_LOCAL_ONLY', '演示模式只允许在本机访问。');
    const route = request.routeOptions.url || '';
    if (!request.url.startsWith('/api/') && !request.url.startsWith('/auth/') && !route.startsWith('/api/') && !route.startsWith('/auth/')) {
      // The native sign-out form needs a browser Origin without sending the portal URL path.
      if (giteaLogoutUrl) reply.header('Referrer-Policy', 'strict-origin');
      return;
    }
    reply.header('Cache-Control', 'no-store, private').header('Vary', 'Cookie');
    const now = Date.now();
    if (now - lastSweep > 60_000) { for (const [id, item] of sessions) if (item.expiresAt <= now) sessions.delete(id); lastSweep = now; }
    if (cloudAgent?.reviews && request.method === 'POST' && route === cloudWebhook) return;
    const agentRequest = pagesAgent && pagesAgentRequestKind(request.method, route);
    const signalsRequest = vsixSignals && vsixSignalsRequestKind(request.method, route);
    if (agentRequest === 'device' || signalsRequest === 'device') { requireDeviceRequest(request); return; }
    if (vsixHandoffs && request.method === 'POST' && route === vsixApi + '/redeem') {
      requireDeviceRequest(request);
      return;
    }
    if (agentRequest === 'bearer' || agentRequest === 'new-project' || signalsRequest === 'bearer') {
      const sessionId = signalsRequest === 'bearer' ? vsixSignals!.authorize(request, repoId(request)) :
        pagesAgent!.authorize(request, agentRequest === 'new-project'
          ? newPagesAgentProjectName((request.params as { name: string }).name) : repoId(request));
      const session = sessions.get(sessionId);
      if (!session) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新连接。');
      requestSessions.set(request, session);
      return;
    }
    const existing = sessions.get(request.cookies[cookieName] || '');
    if (existing && existing.expiresAt <= now) sessions.delete(existing.id);
    const bootstrap = (['GET', 'HEAD'].includes(request.method) && route === '/api/portal/v1/me') || (request.method === 'GET' && route === '/auth/login');
    // Non-bootstrap requests get only an inert request context, never a stored session or Cookie.
    const session = existing && existing.expiresAt > now ? existing : bootstrap ? newSession(reply) : { id: '', managementId: '', createdAt: now, expiresAt: now, csrf: '' };
    requestSessions.set(request, session);
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      if (sessions.get(session.id) !== session || request.headers.origin !== config.portalOrigin || !equal(request.headers['x-csrf-token'], session.csrf)) throw new PortalError(403, 'CSRF_REJECTED', '页面状态已更新，请刷新页面后重试。');
      if (/^\/api\/portal\/v1\/repos\/:id\/(archive|settings|members|transfer|recycle|delete)(\/|$)/.test(route) && governance?.publicationLocked(repoId(request))) {
        throw new PortalError(409, 'PUBLICATION_LOCKED', '仓库正在审核或已公开发布，当前设置受保护。');
      }
    }
  });
  app.setErrorHandler((error, request, reply) => {
    if (config.mode === 'gitea' && request.routeOptions.url === '/auth/callback' &&
      request.headers['sec-fetch-mode'] === 'navigate' &&
      request.headers.accept?.split(',').some(type => type.trim().split(';')[0] === 'text/html')) {
      return reply.redirect('/login?auth=interrupted');
    }
    if (error instanceof PortalError) return reply.code(error.status).send({ error: { code: error.code, message: error.message } });
    const known = error as { statusCode?: number };
    if (known.statusCode && known.statusCode >= 400 && known.statusCode < 500) return reply.code(known.statusCode).send({ error: { code: 'INVALID_REQUEST', message: '请求格式无效，请检查后重试。' } });
    return reply.code(500).send({ error: { code: 'INTERNAL_ERROR', message: '服务暂时无法完成请求，请稍后重试。' } });
  });
  app.get('/health', async () => ({ status: 'ok', mode: config.mode, service: 'luojia-forge', version: '0.2.0', production: config.production }));
  operationsRoutes(app, { env: options.env ?? process.env, giteaUrl: config.giteaUrl, fetcher: options.fetch, verifyNative: governance?.verifyNative });
  app.get('/api/portal/v1/me', async request => {
    const session = sessionFor(request);
    if (session.identity) {
      try { await requireUser(request); }
      catch (error) { if (error instanceof PortalError && error.status === 401) session.identity = undefined; else throw error; }
    }
    return me(session);
  });
  app.get('/api/portal/v1/write-capabilities', async request => { await currentUser(request); return Object.fromEntries(Object.entries(writeCapabilities).map(([key, value]) => [key, config.mode === 'gitea' && value])); });
  app.post('/auth/demo', async (request, reply) => {
    if (config.mode !== 'demo') throw missing();
    const login = (request.body as { login?: unknown })?.login;
    if (typeof login !== 'string' || !Object.hasOwn(DEMO_USERS, login)) throw new PortalError(400, 'INVALID_DEMO_USER', '请选择一个有效的演示身份。');
    return me(rotate(request, reply, { user: { ...DEMO_USERS[login] } }));
  });
  app.post('/auth/logout', async (request, reply) => ({ ...me(rotate(request, reply)), giteaLogoutUrl }));
  app.get('/auth/login', async (request, reply) => {
    if (config.mode !== 'gitea') return reply.redirect('/login');
    const session = sessionFor(request), state = token(), verifier = token();
    const scopes = loginScopes(options.env ?? process.env);
    const destination = (request.query as { destination?: string }).destination;
    session.oauth = { state, verifier, expiresAt: Date.now() + 10 * 60 * 1000, scopes,
      destination: vsixSignals && destination === 'vsix-signals' ? vsixSignalsConnect : pagesAgent && destination === 'pages-agent' ? pagesAgentConnect : undefined };
    const query = new URLSearchParams({ client_id: config.clientId, redirect_uri: `${config.portalOrigin}/auth/callback`, response_type: 'code', state, scope: scopes.join(' '), code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
    return reply.redirect(`${config.giteaUrl}/login/oauth/authorize?${query}`);
  });
  app.get('/auth/callback', async (request, reply) => {
    if (!(adapter instanceof GiteaAdapter)) throw missing();
    const session = sessionFor(request), oauth = session.oauth;
    const query = request.query as { state?: unknown; code?: unknown; error?: unknown };
    if (!oauth || oauth.consumed || oauth.expiresAt <= Date.now() || !equal(query.state, oauth.state) || typeof query.code !== 'string' || query.code.length > 2048 || !query.code || query.error) throw new PortalError(400, 'INVALID_OAUTH_STATE', '登录请求已失效，请从登录页面重新开始。');
    oauth.consumed = true;
    const provePending = () => {
      if (sessions.get(session.id) !== session || session.expiresAt <= Date.now() || session.oauth !== oauth || oauth.expiresAt <= Date.now()) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
      if (session.identity) sessionDirectory?.assertActive(sessionProof(session));
    };
    provePending();
    const identity = await adapter.exchange(query.code, oauth.verifier, oauth.scopes);
    if (governance?.accountSuspended(identity.user.id)) throw new PortalError(401, 'ACCOUNT_DISABLED', '账号无法使用，请联系管理员。');
    provePending();
    rotate(request, reply, identity);
    return reply.redirect(oauth.destination || '/');
  });
  app.get('/api/portal/v1/repos', async request => {
    const identity = await requireUser(request), query = request.query as Record<string, unknown>;
    const scope = query.scope ?? 'mine';
    if (scope !== 'mine' && scope !== 'campus') throw new PortalError(400, 'INVALID_SCOPE', '项目列表范围无效。');
    if (query.query !== undefined && (typeof query.query !== 'string' || query.query.length > 200)) throw new PortalError(400, 'INVALID_QUERY', '搜索内容过长或格式无效。');
    return adapter.list(identity, { scope, query: (query.query as string || '').trim(), page: integer(query.page, 1, 10_000), limit: integer(query.limit, 12, 50), ...discoveryOptions(query) });
  });
  const repoId = (request: FastifyRequest) => integer((request.params as { id: string }).id, 0, Number.MAX_SAFE_INTEGER);
  app.get('/api/portal/v1/ai/status', async request => {
    await requireUser(request);
    return aiConfig ? { configured: true, providerOrigin: new URL(aiConfig.baseUrl).origin, model: aiConfig.model } : { configured: false };
  });
  homeAiRoutes(app, { config: aiConfig, budget: aiBudgets, fetcher: options.aiFetch, current: currentUser });
  app.post('/api/portal/v1/repos/:id/assistant', { bodyLimit: 32 * 1024 }, async request => {
    const identity = await requireUser(request), id = repoId(request);
    if (!aiConfig) throw new PortalError(503, 'AI_NOT_CONFIGURED', 'AI 助手尚未配置，请联系管理员设置模型服务。');
    const body = request.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !['commit', 'path', 'question', 'consent', 'history'].includes(key))) throw new PortalError(400, 'INVALID_AI_QUESTION', '请仅提供项目版本、当前路径、问题、最近对话和发送确认。');
    if (body.consent !== true) throw new PortalError(400, 'AI_CONSENT_REQUIRED', '请先确认同意将问题、最近对话与项目相关代码发送至模型服务。');
    if (typeof body.question !== 'string' || !body.question.trim() || body.question.length > AI_MAX_QUESTION_CHARS) throw new PortalError(400, 'INVALID_AI_QUESTION', '请输入 1 到 2000 字符的问题。');
    const commit = validCommit(body.commit), path = validPath(body.path ?? ''), history = validateAiHistory(body.history);
    const verifyAccess = async () => {
      await requireUser(request);
      const repo = await adapter.repo(identity, id);
      if (!sessions.has(sessionFor(request).id) || sessionFor(request).expiresAt <= Date.now()) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
      return repo;
    };
    const repo = await verifyAccess();
    const release = aiBudgets.acquire(identity.user.id);
    try {
      const signal = AbortSignal.timeout(30_000);
      const heads = await withinDeadline(adapter.branchHeads(identity, id, signal), signal);
      const project = await buildBranchProjectContext(sha => adapter.snapshot(identity, id, sha), heads, repo.defaultBranch, commit, path,
        [body.question, ...history.map(turn => turn.question)].join('\n'), signal);
      if (!project.snippets.length) throw new PortalError(422, 'AI_NO_CONTEXT', '项目中没有可用于回答的安全文本片段，可能为空或文件均被排除/超过预算。');
      await verifyAccess();
      const answer = await answerProjectQuestion(aiConfig, project, body.question.trim(), history, options.aiFetch);
      await verifyAccess();
      return { answer, path: project.currentPath || '', commitSha: commit, sources: project.snippets.map(({ content: _, ...source }) => source), context: project.report, branchCoverage: project.branchCoverage };
    } finally { release(); }
  });
  app.get('/api/portal/v1/repos/:id', async request => {
    const identity = await requireUser(request), id = repoId(request);
    const repo = await (adapter instanceof GiteaAdapter ? adapter.repoWithMetadata(identity, id) : adapter.repo(identity, id));
    const publishedForkCommit = governance?.publishedForkCommit?.(repo);
    return publishedForkCommit ? { ...repo, publishedForkCommit } : repo;
  });
  repositoryAccessRoutes(app, adapter, requireUser, governance?.discovery);
  starRankingRoutes(app, adapter, requireUser);
  if (adapter instanceof GiteaAdapter && governance?.discovery) homeHighlightsRoutes(app, adapter, requireUser, governance.discovery);
  app.get('/api/portal/v1/repos/:id/browse', async request => {
    const identity = await requireUser(request), query = request.query as Record<string, unknown>;
    const id = repoId(request);
    const ref = query.ref === undefined ? undefined : validRef(query.ref);
    const path = query.path === undefined ? '' : validPath(query.path, false);
    if (adapter instanceof GiteaAdapter) return adapter.browse(identity, id, ref, path, query.readme === '1');
    return adapter.tree(identity, id, ref ?? (await adapter.repo(identity, id)).defaultBranch, '');
  });
  app.get('/api/portal/v1/repos/:id/tree', async request => {
    const identity = await requireUser(request), query = request.query as Record<string, unknown>;
    return adapter.tree(identity, repoId(request), validRef(query.ref ?? 'main'), validPath(query.path ?? ''));
  });
  app.get('/api/portal/v1/repos/:id/file', async request => {
    const identity = await requireUser(request), query = request.query as Record<string, unknown>;
    return adapter.file(identity, repoId(request), validCommit(query.commit), validPath(query.path, false));
  });
  app.get('/api/portal/v1/repos/:id/download', async (request, reply) => {
    const identity = await requireUser(request);
    if (!(adapter instanceof DemoAdapter)) throw missing();
    const query = request.query as Record<string, unknown>, path = validPath(query.path, false);
    const data = await adapter.download(identity, repoId(request), validCommit(query.commit), path);
    return reply.header('Content-Disposition', `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(path.split('/').pop()!)}`).type('application/octet-stream').send(data);
  });
  const securityAccess = async (request: FastifyRequest, id: number) => {
    const initial = sessionFor(request);
    if (!initial || !sessions.has(initial.id) || initial.expiresAt <= Date.now()) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
    const identity = await requireUser(request), repo = await adapter.repo(identity, id);
    if (!sessions.has(sessionFor(request).id) || sessionFor(request).expiresAt <= Date.now()) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
    return { identity, repo };
  };
  for (const action of ['pdf-preview', 'office-preview', 'office-source'] as const) app.get('/api/portal/v1/repos/:id/' + action, async (request, reply) => {
    const office = action !== 'pdf-preview';
    const editing = action === 'office-source';
    const query = request.query as Record<string, unknown>;
    if (Object.keys(query).some(key => key !== 'commit' && key !== 'path')) throw new PortalError(400, 'INVALID_QUERY', '请指定文件路径和完整提交编号。');
    const commit = validCommit(query.commit), path = validPath(query.path, false), id = repoId(request);
    if (editing && (config.mode !== 'gitea' || environment.WEB_WRITE_ENABLED !== 'true' || environment.WEB_BINARY_WRITE_ENABLED !== 'true')) {
      await requireUser(request);
      throw new PortalError(503, 'WEB_WRITE_DISABLED', '当前环境未开放 Office 在线修订。');
    }
    if (!(office ? /\.(docx|pptx)$/i : /\.pdf$/i).test(path)) throw new PortalError(415, 'UNSUPPORTED_DOCUMENT_PREVIEW', '这个文件类型不支持此操作。');
    const initial = await securityAccess(request, id), session = sessionFor(request);
    const { identity, repo } = initial, { id: userId, login } = identity.user;
    if (repo.id !== id || !repo.permissions.read || editing && (!repo.permissions.write || repo.archived)) throw missing();
    const snapshot = await adapter.snapshot(identity, id, commit);
    const entries = snapshot.entries.filter(entry => entry.path === path);
    if (entries.length !== 1 || entries[0].type !== 'file' || !snapshot.readBytes) throw missing();
    const maxBytes = office ? MAX_OFFICE_EDIT_BYTES : MAX_PDF_PREVIEW_BYTES;
    const tooLarge = () => new PortalError(413, 'FILE_TOO_LARGE', '文件超过 8 MiB，请下载后查看。');
    if (entries[0].size > maxBytes) throw tooLarge();
    const bytes = await snapshot.readBytes(path, maxBytes);
    if (bytes.byteLength > maxBytes) throw tooLarge();
    if (office ? bytes.subarray(0, 4).toString('hex') !== '504b0304' : bytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new PortalError(415, office ? 'INVALID_OFFICE_SOURCE' : 'INVALID_PDF', '无法确认文件格式，请下载原件核对。');
    }
    const fresh = await securityAccess(request, id);
    if (sessions.get(session.id) !== session || session.identity !== identity || session.expiresAt <= Date.now() || fresh.identity !== identity || fresh.identity.user.id !== userId || fresh.identity.user.login !== login) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
    if (fresh.repo.id !== id || fresh.repo.ownerId !== repo.ownerId || fresh.repo.owner !== repo.owner || fresh.repo.name !== repo.name || fresh.repo.visibility !== repo.visibility || !fresh.repo.permissions.read || editing && (!fresh.repo.permissions.write || fresh.repo.archived)) throw missing();
    const filename = encodeURIComponent(path.split('/').pop()!);
    return reply.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; sandbox")
      .header('Cross-Origin-Resource-Policy', 'same-origin')
      .header('Content-Disposition', (office ? 'attachment' : 'inline') + "; filename*=UTF-8''" + filename)
      .type(office ? 'application/octet-stream' : 'application/pdf').send(bytes);
  });
  app.get('/api/portal/v1/repos/:id/fixed-tree', async (request): Promise<FixedTreeResponse> => {
    const query = request.query as Record<string, unknown>;
    if (Object.keys(query).some(key => key !== 'commit')) throw new PortalError(400, 'INVALID_QUERY', '请仅指定完整提交编号。');
    const commit = validCommit(query.commit), id = repoId(request), initial = await securityAccess(request, id);
    if (initial.repo.id !== id) throw new PortalError(502, 'INVALID_RESPONSE', '代码服务返回了不同的项目。');
    const session = sessionFor(request), identity = initial.identity, userId = identity.user.id, login = identity.user.login;
    const snapshot = await adapter.snapshot(identity, id, commit);
    if (snapshot.truncated || snapshot.complete !== true || snapshot.entries.length >= 1000) throw new PortalError(422, 'FIXED_TREE_INCOMPLETE', '项目清单不完整或达到网页修改上限，请使用 Git。');
    const paths = new Set<string>();
    for (const entry of snapshot.entries) {
      if (paths.has(entry.path)) throw new PortalError(502, 'INVALID_RESPONSE', '代码服务返回了重复的项目路径。');
      paths.add(entry.path);
    }
    const final = await securityAccess(request, id), repo = initial.repo;
    if (sessions.get(session.id) !== session || session.identity !== identity || session.expiresAt <= Date.now() || final.identity !== identity || final.identity.user.id !== userId || final.identity.user.login !== login) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
    if (final.repo.id !== repo.id || final.repo.ownerId !== repo.ownerId || final.repo.owner !== repo.owner || final.repo.name !== repo.name || final.repo.visibility !== repo.visibility || !final.repo.permissions.read || final.repo.permissions.write !== repo.permissions.write || final.repo.permissions.admin !== repo.permissions.admin) throw new PortalError(409, 'FIXED_TREE_CHANGED', '项目权限或身份已变化，请重新读取。');
    return { commitSha: commit, complete: true, entries: snapshot.entries };
  });
  fileBlameRoutes(app, adapter, { env: options.env ?? process.env, current: currentUser, access: securityAccess });
  const security = await securityRoutes(app, adapter, options.env ?? process.env, config.portalOrigin, { access: securityAccess, fetcher: options.securityFetch });
  const accountAudit = (event: string, actor: number, detail: string) => security.store.audit(0, event, String(actor), '', null, detail);
  accountRoutes(app, adapter, { flags: accountCapabilities, current: currentUser, audit: accountAudit });
  accountSessionRoutes(app, { supported: adapter instanceof GiteaAdapter, flags: accountCapabilities, sessions, session: sessionFor, current: currentUser, audit: accountAudit,
    shared: sessionDirectory ? { store: sessionDirectory, proof: sessionProof, clearCurrent: reply => { reply.clearCookie(cookieName, { path: '/', httpOnly: true, secure: config.production || config.portalOrigin.startsWith('https:'), sameSite: 'lax' }); } } : undefined });
  repositoryLifecycleRoutes(app, adapter, { env: options.env ?? process.env, current: async request => {
    const identity = await requireUser(request), session = sessionFor(request);
    if (!sessions.has(session.id) || session.expiresAt <= Date.now()) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
    return identity;
  },
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  const campus = campusRoutes(app, adapter, campusStore, { env: options.env ?? process.env, mode: config.mode, requireUser: currentUser, access: securityAccess, courseEnabled: !!vsixSignals,
    ...(vsixHandoffs && { vsixHandoff: (request, target) => vsixHandoffs.issue(sessionFor(request).id, target) }) });
  if (vsixSignals && adapter instanceof GiteaAdapter) {
    vsixSignals.register(app, request => {
      const session = sessionFor(request);
      if (!session?.identity) throw new PortalError(401, 'LOGIN_REQUIRED', '请先登录，再连接项目。');
      return { sessionId: session.id, userId: session.identity.user.id, expiresAt: session.expiresAt };
    }, async (request, id) => vsixSignalsTarget((await securityAccess(request, id)).repo, config.giteaUrl));
    vsixSignalsRoutes(app, adapter, { campus: campus.workbenchContext, task: campus.workbenchStatus, course: campus.workbenchCourse, access: async (request, id) => {
      vsixSignals.assert(request, id);
      const access = await securityAccess(request, id);
      vsixSignals.assert(request, id);
      return access;
    } });
  }
  await pagesRoutes(app, adapter, campusStore, { env: environment, portalOrigin: config.portalOrigin, production: config.production, listen: options.pagesListen, requireUser: currentUser, access: securityAccess,
    agent: pagesAgent && {
      register: (instance, target, verifyNewProject) => pagesAgent.register(instance, request => {
        const session = sessionFor(request);
        if (!session?.identity) throw new PortalError(401, 'LOGIN_REQUIRED', '请先登录，再连接项目。');
        return { sessionId: session.id, userId: session.identity.user.id, expiresAt: session.expiresAt };
      }, target, verifyNewProject),
      access: async (request, id) => {
        pagesAgent.assert(request, id);
        const access = await securityAccess(request, id);
        pagesAgent.assert(request, id);
        return access;
      },
      assert: pagesAgent.assert,
    },
  });
  const observeContribution = publicContributionRoutes(app, adapter, { env: options.env ?? process.env, staticRoot: options.staticRoot ?? fileURLToPath(new URL('../dist/', import.meta.url)), current: currentUser });
  projectReportRoutes(app, adapter, { env: options.env ?? process.env, staticRoot: options.staticRoot ?? fileURLToPath(new URL('../dist/', import.meta.url)), current: currentUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  const collaboration = collaborationRoutes(app, adapter, requireUser, security.guard, async request => { await securityAccess(request, repoId(request)); }, observeContribution, governance?.reviewEnabled);
  if (cloudAgent && adapter instanceof GiteaAdapter) {
    cloudAgentRoutes(app, adapter, collaboration, cloudAgent, { ai: aiConfig, budget: aiBudgets, aiFetch: options.aiFetch,
      verifierFetch: options.verifierFetch, access: securityAccess, actorBlocked: id => governance?.accountSuspended(id) === true,
      maintenance: (options.env ?? process.env).MAINTENANCE_MODE === 'true' });
  }
  if (vsixHandoffs) {
    const issueContext = async (request: FastifyRequest, id: number, number: number) => {
      const { identity, repo } = await securityAccess(request, id);
      if (repo.id !== id || !repo.permissions.write || repo.archived || repo.empty || repo.issuesEnabled === false || repo.pullsEnabled === false) throw missing();
      const issue = await collaboration.detail(identity, repo, 'issues', number);
      if (issue.number !== number || issue.state !== 'open') throw missing();
      const baseSha = validCommit((await adapter.branchHeads(identity, id))[repo.defaultBranch]);
      const latest = await securityAccess(request, id);
      if (!latest.repo.permissions.write || latest.repo.archived || latest.repo.defaultBranch !== repo.defaultBranch || latest.repo.htmlUrl !== repo.htmlUrl || latest.repo.issuesEnabled === false || latest.repo.pullsEnabled === false) throw missing();
      return { profile: 'whuhub-vsix-issue-v1', kind: 'issue', repoId: id, number, title: issue.title.slice(0, 200), body: issue.body.slice(0, 10_000),
        repository: `${repo.owner}/${repo.name}`, cloneUrl: repo.htmlUrl + '.git', base: repo.defaultBranch, baseSha, version: issueVersion(id, number, issue.title, issue.body) };
    };
    app.post('/api/portal/v1/repos/:id/issues/:number/vsix-handoff', { bodyLimit: 1024 }, async request => {
      const id = repoId(request), value = (request.params as { number: string }).number, number = Number(value);
      if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(number)) throw missing();
      await issueContext(request, id, number);
      return vsixHandoffs.issue(sessionFor(request).id, { kind: 'issue', repoId: id, issue: number });
    });
    app.post(vsixApi + '/redeem', { bodyLimit: 1024 }, async request => {
      const body = request.body as { code?: unknown } | null;
      return vsixHandoffs.redeem<unknown>(body && Object.keys(body).length === 1 ? body.code : undefined, request.headers['x-whuhub-portal-origin'], (id, target) => {
        const session = sessions.get(id);
        if (!session || !session.identity || session.expiresAt <= Date.now()) throw missing();
        requestSessions.set(request, session);
        return target.kind === 'issue' ? issueContext(request, target.repoId, target.issue) : campus.workbenchContext(request, target, 'redeem');
      });
    });
  }
  workspaceRoutes(app, adapter, collaboration, { requireUser: async request => {
    const identity = await requireUser(request), session = sessionFor(request);
    if (!sessions.has(session.id) || session.expiresAt <= Date.now()) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
    return identity;
  }, access: async (request, id) => {
    // Native identity is checked at both workspace boundaries, never cached across requests.
    const session = sessionFor(request), identity = session.identity;
    if (!identity) throw new PortalError(401, 'LOGIN_REQUIRED', '请先登录，再访问项目。');
    const userId = identity.user.id, login = identity.user.login;
    const active = () => sessions.get(session.id) === session && session.identity === identity && session.expiresAt > Date.now() && identity.user.id === userId && identity.user.login === login;
    if (!active()) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
    const repo = await adapter.repo(identity, id);
    if (!active()) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
    return { identity, repo };
  } });
  autoPrRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess,
    audit: (event, repo, user, sha, branch) => security.store.audit(repo, event, String(user), sha, null, branch) });
  webChangeRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess, publicationLocked: governance?.publicationLocked, collaboration,
    audit: (event, repo, user, sha, branch) => security.store.audit(repo, event, String(user), sha, null, branch) });
  repositoryArchiveRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  refRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess,
    audit: (event, repo, user, sha, detail) => security.store.audit(repo, event, String(user), sha, null, detail) });
  forkRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess,
    publishedForkCommit: governance?.publishedForkCommit,
    withPublishedFork: governance?.withPublishedFork,
    audit: (event, repo, user, sha, detail) => security.store.audit(repo, event, String(user), sha, null, detail) });
  forkDiffRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess });
  forkSyncPreviewRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess });
  forkReviewRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess });
  isolatedPullReviewRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess,
    audit: (event, repo, actor, head, detail) => security.store.audit(repo, event, String(actor), head, null, detail) });
  nativeReviewThreadRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess,
    audit: (event, repo, actor, head, detail) => security.store.audit(repo, event, String(actor), head, null, detail) });
  nativePrDraftRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess,
    audit: (event, repo, actor, head, detail) => security.store.audit(repo, event, String(actor), head, null, detail) });
  prReviewerRequestRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess,
    audit: (event, repo, actor, head, detail) => security.store.audit(repo, event, String(actor), head, null, detail) });
  prReviewCommentRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess,
    audit: (event, repo, actor, head, detail) => security.store.audit(repo, event, String(actor), head, null, detail) });
  advancedProtectionRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess,
    audit: (event, repo, actor, head, detail) => security.store.audit(repo, event, String(actor), head, null, detail) });
  forkMergeRoutes(app, adapter, { enabled: writeCapabilities.forkMerge, current: currentUser, access: securityAccess, guard: security.guard,
    audit: (repo, actor, detail) => security.store.audit(repo, 'fork.merged', String(actor), '', null, detail) });
  issueMetadataRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  independentDiscussionRoutes(app, adapter, { env: options.env ?? process.env, staticRoots: options.staticRoot ? [options.staticRoot] : [], current: currentUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  discussionContentRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  nativeIssueContentRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  issueGovernanceRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  issueDependenciesRoutes(app, adapter, { env: options.env ?? process.env, staticRoots: options.staticRoot ? [options.staticRoot] : [], requireUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  issueRelationsRoutes(app, adapter, { env: options.env ?? process.env, staticRoots: options.staticRoot ? [options.staticRoot] : [], requireUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  projectMembershipRoutes(app, adapter, { env: options.env ?? process.env, staticRoots: options.staticRoot ? [options.staticRoot] : [], requireUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  await issueSearchRoutes(app, adapter, { env: options.env ?? process.env, staticRoots: options.staticRoot ? [options.staticRoot] : [], current: currentUser, access: securityAccess });
  projectsManagementRoutes(app, adapter, { env: options.env ?? process.env, current: currentUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  projectColumnsRoutes(app, adapter, { env: options.env ?? process.env, current: currentUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  projectCardPlacementRoutes(app, adapter, { env: options.env ?? process.env, current: currentUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  projectAutomationRoutes(app, adapter, { env: environment, bindings: automationBindings, staticRoots: options.staticRoot ? [options.staticRoot] : [], current: currentUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  projectAutomationRecoveryRoutes(app, adapter, { env: options.env ?? process.env, staticRoots: options.staticRoot ? [options.staticRoot] : [], current: currentUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  projectFieldRuleRoutes(app, adapter, { env: options.env ?? process.env, staticRoots: options.staticRoot ? [options.staticRoot] : [], current: currentUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  projectBurndownRoutes(app, adapter, { env: options.env ?? process.env, staticRoots: options.staticRoot ? [options.staticRoot] : [], current: currentUser, access: securityAccess });
  const customProjectView = projectCustomFieldRoutes(app, adapter, { env: options.env ?? process.env, current: currentUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  projectsReadRoutes(app, adapter, { customView: customProjectView, env: options.env ?? process.env, current: currentUser, access: securityAccess });
  projectRoadmapRoutes(app, adapter, { customView: customProjectView, env: options.env ?? process.env, current: currentUser, access: securityAccess });
  projectPortfolioRoutes(app, adapter, { customView: customProjectView, env: options.env ?? process.env, current: currentUser, access: securityAccess });
  projectPlanningRoutes(app, adapter, { customView: customProjectView, env: options.env ?? process.env, current: currentUser, access: securityAccess });
  projectRecursivePlanningRoutes(app, adapter, { customView: customProjectView, env: options.env ?? process.env, current: currentUser, access: securityAccess });
  projectResourceSchedulingRoutes(app, adapter, { customView: customProjectView, env: options.env ?? process.env, current: currentUser, access: securityAccess });
  projectSchedulingConfigRoutes(app, adapter, { customView: customProjectView, env: options.env ?? process.env, staticRoots: options.staticRoot ? [options.staticRoot] : [], current: currentUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  projectSavedViewRoutes(app, adapter, { customView: customProjectView, env: options.env ?? process.env, current: currentUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  projectSavedRoadmapRoutes(app, adapter, { customView: customProjectView, env: options.env ?? process.env, current: currentUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  issueTemplatesRoutes(app, adapter, { env: options.env ?? process.env, current: currentUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  socialRoutes(app, adapter, { env: options.env ?? process.env, current: currentUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  wikiRoutes(app, adapter, { env: options.env ?? process.env, current: currentUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  subscriptionRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  releaseRoutes(app, adapter, { env: options.env ?? process.env, requireUser, access: securityAccess,
    audit: (event, repo, actor, detail) => security.store.audit(repo, event, String(actor), '', null, detail) });
  notificationRoutes(app, adapter, { enabled: notificationsEnabled, writeEnabled: writeCapabilities.notificationRead, countEnabled: notificationCountEnabled, access: securityAccess, current: async request => {
    const identity = await requireUser(request), session = sessionFor(request);
    if (!sessions.has(session.id) || session.expiresAt <= Date.now()) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
    return identity;
  } });
  organizationRoutes(app, adapter, { enabled: organizationReadEnabled, current: async request => {
    const identity = await requireUser(request), session = sessionFor(request);
    if (!sessions.has(session.id) || session.expiresAt <= Date.now()) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
    return identity;
  } });
  organizationManagementRoutes(app, adapter, { env: options.env ?? process.env, enabled: writeCapabilities.organizationWrite, current: currentUser,
    audit: (event, actor, detail) => security.store.audit(0, event, String(actor), '', null, detail) });
  agentRoutes(app, adapter, collaboration, { env: options.env ?? process.env, ai: aiConfig, budget: aiBudgets, aiFetch: options.aiFetch, verifierFetch: options.verifierFetch, access: securityAccess,
    audit: (repo, event, actor, sha, task) => security.store.audit(repo, event, actor, sha, null, task) });
  copilotAgentEnabled = copilotAgentRoutes(app, adapter, collaboration, {
    env: options.env ?? process.env,
    staticRoot: options.staticRoot ?? fileURLToPath(new URL('../dist/', import.meta.url)),
    ai: aiConfig,
    aiFetch: options.aiFetch,
    verifierFetch: options.verifierFetch,
    requireUser,
    access: securityAccess,
    audit: (repo, event, actor, sha, task) => security.store.audit(repo, event, actor, sha, null, task),
  }).enabled;
  aiCollaborationRoutes(app, adapter, collaboration, { config: aiConfig, budget: aiBudgets, fetcher: options.aiFetch,
    access: async (request, id) => {
      const identity = await requireUser(request), repo = await adapter.repo(identity, id);
      if (!sessions.has(sessionFor(request).id) || sessionFor(request).expiresAt <= Date.now()) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
      return { identity, repo };
    }
  });
  ciRoutes(app, adapter, {
    access: securityAccess,
    audit: (event, repo, actor, sha, detail) => security.store.audit(repo, event, actor, sha, null, detail),
  });
  const staticRoot = options.staticRoot ?? fileURLToPath(new URL('../dist/', import.meta.url));
  if (staticRoot && existsSync(staticRoot)) {
    await app.register(serveStatic, {
      root: staticRoot, wildcard: false, index: false, dotfiles: 'deny', onFile: staticFileGuard(staticRoot),
      setHeaders(reply, file) {
        if (/[\\/]assets[\\/][A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8,}\.(?:js|css|wasm|woff2?|png|jpe?g|webp|svg)$/i.test(file)) {
          reply.header('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    });
    const signedIn = (request: FastifyRequest) => {
      // Page requests do not create or populate the API/auth request context.
      const session = sessions.get(request.cookies[cookieName] || '');
      return !!session?.identity && session.expiresAt > Date.now();
    };
    const sendShell = (reply: FastifyReply) => {
      reply.header('Cache-Control', 'private, no-cache').header('Vary', 'Cookie');
      return reply.sendFile('index.html', { cacheControl: false });
    };
    const sendLogin = (url: URL, reply: FastifyReply) => reply
      .header('Cache-Control', 'private, no-cache').header('Vary', 'Cookie')
      .type('text/html; charset=utf-8').send(renderPublicLogin(config.portalOrigin, config.giteaUrl, url.searchParams.get('auth') === 'interrupted'));

    for (const route of ['/', '/login', '/help', '/testing', '/testing/feedback']) app.get(route, (request, reply) => {
      if (config.mode !== 'gitea' || signedIn(request) || route.startsWith('/testing')) return sendShell(reply);
      const url = new URL(request.url, config.portalOrigin);
      if (route !== '/help') return sendLogin(url, reply);
      const page = renderPublicHelp(config.portalOrigin, url.searchParams.get('topic'), url.searchParams.get('q'));
      return reply.code(page.status).header('Cache-Control', 'private, no-cache').header('Vary', 'Cookie')
        .type('text/html; charset=utf-8').send(page.body);
    });
    app.get('/robots.txt', (_, reply) => reply.type('text/plain; charset=utf-8').send(config.production
      ? 'User-agent: *\nDisallow: /\nAllow: /$\nAllow: /help$\nAllow: /help?topic=\nSitemap: ' + config.portalOrigin + '/sitemap.xml\n'
      : 'User-agent: *\nDisallow: /\n'));
    app.get('/sitemap.xml', (_, reply) => reply.type('application/xml; charset=utf-8').send(publicSitemap(config.portalOrigin)));
    app.setNotFoundHandler((request, reply) => {
      const url = new URL(request.url, config.portalOrigin);
      const pathname = url.pathname.replace(/\/$/, '') || '/';
      if (request.method === 'GET' || request.method === 'HEAD') {
        if (isPortalPage(pathname)) {
          if (request.method === 'HEAD') return reply.header('Cache-Control', 'private, no-cache').header('Vary', 'Cookie').type('text/html; charset=utf-8').send();
          return config.mode === 'gitea' && !signedIn(request) && pathname !== pagesAgentConnect && pathname !== vsixSignalsConnect
            ? sendLogin(url, reply) : sendShell(reply);
        }
        if (!/^\/(?:api|auth|assets)(?:\/|$)/.test(pathname) && !/\.[a-z0-9]+$/i.test(pathname)) {
          return reply.code(404).type('text/html; charset=utf-8')
            .send(request.method === 'HEAD' ? '' : renderPublicNotFound(config.portalOrigin));
        }
      }
      return reply.code(404).send({ error: { code: 'NOT_FOUND', message: '页面或接口不存在。' } });
    });
  }
  app.addHook('onClose', async () => { pagesAgent?.close(); vsixSignals?.close(); sessions.clear(); aiBudgets.clear(); });
  return app;
}
