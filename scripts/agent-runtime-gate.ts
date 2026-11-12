import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Validate operator evidence references; this never claims to inspect a VM itself.
// A passing record still needs independent review of its actual signed evidence.
export function agentRuntimeGate(value: unknown) {
  const e = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const digest = (x: unknown) => typeof x === 'string' && /^sha256:[a-f0-9]{64}$/.test(x) && !/^sha256:([a-f0-9])\1{63}$/.test(x);
  const reference = (x: unknown) => typeof x === 'string' && x.trim().length >= 3 && x.length <= 200 && !/[\x00-\x1f\x7f]/.test(x);
  const checks = [
    { name: 'Evidence schema', ok: e.version === 1 },
    { name: 'Operator confirms isolated Linux VM available', ok: e.vmAvailable === true },
    { name: 'Restart observation and recovery', ok: reference(e.bootBefore) && reference(e.bootAfter) && e.bootBefore !== e.bootAfter && e.recoveryVerified === true && e.residualResourcesCleared === true },
    { name: 'Immutable image and SBOM identities', ok: digest(e.imageDigest) && digest(e.sbomDigest) },
    { name: 'Independent supply-chain and license disposition', ok: e.vulnerabilityDispositionApproved === true && e.licenseReviewApproved === true && reference(e.imageApprovalReference) && reference(e.independentReviewer) },
    { name: 'Real fault cleanup, network isolation and supervision', ok: ['daemonFailurePassed', 'clockFaultPassed', 'cancelAndCleanupPassed', 'networkIsolationPassed', 'supervisionAndAlertPassed'].every(key => e[key] === true) },
    { name: 'Separate model/data authorization and monetary hard limit', ok: e.realModelAndDataExportApproved === true && e.budgetHardLimitVerified === true },
  ];
  return { ok: checks.every(c => c.ok), checks, basis: 'Operator-supplied record; inspect referenced real evidence separately', enablementPerformed: false };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { if (process.argv.length !== 3) throw Error('Provide one authorized evidence JSON'); const result = agentRuntimeGate(JSON.parse(await readFile(process.argv[2], 'utf8'))); console.log(JSON.stringify(result, null, 2)); if (!result.ok) process.exitCode = 1; }
  catch { console.error('Agent runtime gate refused: valid operator evidence JSON required; no configuration values logged.'); process.exitCode = 1; }
}
