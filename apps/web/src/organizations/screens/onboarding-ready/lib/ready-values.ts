import type { TFunction } from 'i18next';
import { workspaceAddress } from '../../../lib/workspace-address';

/**
 * What each row of the Ready summary says; null while its read is on its way,
 * which the row draws as a bar. A failed read says so: "no workspace" or "no
 * host" would be a claim about the account, and it is only a claim about the
 * request. A row whose step was skipped (`asked` false) waits on nothing.
 */

interface Read<T> {
  value: T | undefined;
  isPending: boolean;
  isError: boolean;
}

export function workspaceValue(read: Read<{ slug: string }>, t: TFunction): string | null {
  if (read.isError) return t('onboarding.flow.ready.failed');
  if (read.isPending) return null;
  if (!read.value) return t('onboarding.flow.ready.noWorkspace');
  return workspaceAddress(read.value.slug);
}

export function codeValue(
  asked: boolean,
  read: Read<{ accountLogin: string; coversEveryRepository: boolean }>,
  repositories: Read<{ total: number }>,
  t: TFunction,
): string | null {
  if (asked && read.isError) return t('onboarding.flow.ready.failed');
  if (asked && read.isPending) return null;
  const installation = read.value;
  if (!installation) return t('onboarding.flow.ready.noGithub');
  if (installation.coversEveryRepository) return installation.accountLogin;
  // A failed count is a failed read, not a connected account minus a number:
  // say so, like the other rows.
  if (repositories.isError) return t('onboarding.flow.ready.failed');
  // The account is known before the count is. Showing it alone beats "0
  // repositories", which under a connection that just succeeded reads as a
  // failure.
  if (repositories.isPending) return installation.accountLogin;
  return t('onboarding.flow.ready.repos', {
    owner: installation.accountLogin,
    count: repositories.value?.total ?? 0,
  });
}

export function hostValue(
  asked: boolean,
  read: Read<{ summary: string }>,
  t: TFunction,
): string | null {
  if (asked && read.isError) return t('onboarding.flow.ready.failed');
  if (asked && read.isPending) return null;
  return read.value ? read.value.summary : t('onboarding.flow.ready.noHost');
}
