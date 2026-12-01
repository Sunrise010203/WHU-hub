import type { MeResponse } from '../shared/contracts';
import { TRIAL_SITE } from './environment';

export const DOCUMENT_DEMO_PATH = '/projects/community-reading';
export const DOCUMENT_DEMO_TITLE = '社区阅读空间调研';

export function canUseDocumentDemo(me: MeResponse): boolean {
  return !TRIAL_SITE && me.mode === 'demo' && me.user?.login === 'liu';
}
