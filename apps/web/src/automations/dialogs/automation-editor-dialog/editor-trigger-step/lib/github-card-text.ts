import type { TFunction } from 'i18next';

/**
 * The repositories token: none to pick from yet, the one picked, all of
 * them, or how many.
 */
export function reposLabelOf(offered: number, picked: { name: string }[], t: TFunction): string {
  if (!offered) return t('automations.editor.reposToPick');
  if (picked.length === 1) return picked[0]?.name ?? '';
  return picked.length === offered
    ? t('automations.editor.anyOfRepos', { count: picked.length })
    : t('automations.editor.someRepos', { count: picked.length });
}

/** The live line: how many events the card would have matched on the repositories picked. */
export function listeningText(count: number, picked: { name: string }[], t: TFunction): string {
  const repos =
    picked.length === 1
      ? (picked[0]?.name ?? '')
      : t('automations.editor.someRepos', { count: picked.length });
  return count
    ? t('automations.editor.listening', { repos, count })
    : t('automations.editor.listeningNone', { repos });
}
