import { createHash } from 'node:crypto';

/**
 * The command id of an approved call: the same for every retry of that
 * approval's job, so a worker that crashed after the host acted gets that
 * action's answer back instead of acting a second time with no second
 * approval. `kind` keeps two commands of one approval apart. UUID-shaped, as
 * the link's command ids are.
 */
export function approvedCommandIdOf(
  kind: 'browser.act' | 'computer.act' | 'host.exec' | 'terminal.drive',
  approvalId: string,
): string {
  const hex = createHash('sha256').update(`${kind}:${approvalId}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
