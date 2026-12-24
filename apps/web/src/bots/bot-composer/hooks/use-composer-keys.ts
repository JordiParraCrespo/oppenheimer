import type { KeyboardEvent } from 'react';
import { fillBotDraft } from '../../lib/bot-drafts';
import { useMentionMenu } from '../bot-mention-menu/hooks/use-mention-menu';
import { useSlashMenu } from '../bot-slash-menu/hooks/use-slash-menu';
import type { useBotPastes } from './use-bot-pastes';
import type { useComposerSuggestion } from './use-composer-suggestion';
import { useSentHistory } from './use-sent-history';

/**
 * Who takes a key pressed in the composer. A long paste's label is taken out
 * whole first, then Tab takes the suggestion; the rest belong to the `/` or
 * `@` menu while one is open, else to the walk through what you sent. Only
 * keys typed in the field drive a menu: Enter on the recorder's Stop stays
 * the recorder's.
 */
export function useComposerKeys({
  botId,
  draft,
  setDraft,
  pastes,
  suggested,
}: {
  botId: string;
  draft: string;
  setDraft: (next: string) => void;
  pastes: ReturnType<typeof useBotPastes>;
  suggested: ReturnType<typeof useComposerSuggestion>;
}) {
  const slash = useSlashMenu(botId, draft, (next) => fillBotDraft(botId, next));
  const mention = useMentionMenu(botId, draft, (next) => fillBotDraft(botId, next));
  const history = useSentHistory(botId, draft, setDraft);

  function onKeyDownCapture(event: KeyboardEvent<HTMLDivElement>) {
    if (pastes.onKeyDownCapture(event)) return;
    if (suggested.onKeyDownCapture(event)) return;
    if (!(event.target instanceof HTMLTextAreaElement)) return;
    if (slash.open) slash.onKeyDownCapture(event);
    else if (mention.open) mention.onKeyDownCapture(event);
    else history.onKeyDownCapture(event);
  }

  return { slash, mention, history, onKeyDownCapture };
}
