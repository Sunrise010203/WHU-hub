import { PortalError } from './domain';

// Shared by project questions and collaboration analysis in this process.
export function createAiBudget() {
  const budgets = new Map<number, { expiresAt: number; calls: number; busy: boolean }>();
  return {
    acquire(userId: number) {
      const now = Date.now();
      for (const [id, value] of budgets) if (!value.busy && value.expiresAt <= now) budgets.delete(id);
      let budget = budgets.get(userId);
      if (budget?.busy || (budget && budget.calls >= 5)) throw new PortalError(429, 'AI_RATE_LIMIT', '每个账号每分钟最多使用 AI 5 次，且同时只能有 1 个请求，请稍后再试。');
      if (!budget) { budget = { expiresAt: now + 60_000, calls: 0, busy: false }; budgets.set(userId, budget); }
      budget.calls++; budget.busy = true;
      return () => { budget.busy = false; };
    },
    clear() { budgets.clear(); }
  };
}
