import type { HostFinding } from '@oppenheimer/frontend-consumer';

/** What is wrong among a host's findings: what stops it first, then what will. */
export function problemsOf(findings: HostFinding[]): HostFinding[] {
  const of = (status: HostFinding['status']) => findings.filter((f) => f.status === status);
  return [...of('fail'), ...of('warn')];
}

/** A sentence as its plain parts and the commands written between backticks in it. */
export function sentenceParts(sentence: string): { text: string; command: boolean }[] {
  return sentence
    .split('`')
    .map((text, index) => ({ text, command: index % 2 === 1 }))
    .filter((part) => part.text !== '');
}
