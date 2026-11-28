// Process-local anonymous allocation budget; never keyed by untrusted client addresses.
export function anonymousSessionAdmission(now: () => number = Date.now) {
  let credit = 60, last = now();
  return () => {
    const current = Math.max(last, now());
    credit = Math.min(60, credit + (current - last) / 100); last = current;
    if (credit < 1) return 1;
    credit--; return 0;
  };
}
