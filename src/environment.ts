// Set only by the public trial build. Demo mode alone does not disable local tools.
export const TRIAL_SITE = import.meta.env.VITE_TRIAL_SITE === 'true';
export const TRIAL_VERSION = '2026-11-12.3';
export const TRIAL_DATA_RULE = '样例项目和讨论按浏览器隔离，保留七天，不影响其他测试者。';
export const ENVIRONMENT_HELP = '/help?topic=environments';
