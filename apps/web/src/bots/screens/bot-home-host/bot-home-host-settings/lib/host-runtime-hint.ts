/** What the host choice says under it (`bots.settings.runtime.*`): what it lacks, the provider first, else what it does. */
export function hostRuntimeHint(bot: { providerRunsOnHost: boolean; hasHomeHost: boolean }) {
  if (!bot.providerRunsOnHost) return 'needsProvider';
  return bot.hasHomeHost ? 'hostHint' : 'needsHost';
}
