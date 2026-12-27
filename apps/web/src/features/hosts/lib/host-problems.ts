import type { HostFinding } from '@oppenheimer/frontend-consumer';

/** What is wrong among a host's findings: what stops it first, then what will. */
export function problemsOf(findings: HostFinding[]): HostFinding[] {
  const of = (status: HostFinding['status']) => findings.filter((f) => f.status === status);
  return [...of('fail'), ...of('warn')];
}

/** The runner's words, which begin in lower case as a log's do, as a sentence. */
export function asSentence(says: string): string {
  return says.charAt(0).toUpperCase() + says.slice(1);
}

/** A sentence as its plain parts and the commands written between backticks in it. */
export function sentenceParts(sentence: string): { key: string; text: string; command: boolean }[] {
  return sentence
    .split('`')
    .map((text, index, all) => ({
      key: `${index}`,
      text,
      command: index % 2 === 1 && index < all.length - 1,
    }))
    .filter((part) => part.text !== '');
}
