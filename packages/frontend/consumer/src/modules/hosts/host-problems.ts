import type { HostFinding } from './host.entity';

/** What is wrong among a host's findings: what stops it first, then what will. */
export function problemsOf(findings: HostFinding[]): HostFinding[] {
  const of = (status: HostFinding['status']) => findings.filter((f) => f.status === status);
  return [...of('fail'), ...of('warn')];
}
