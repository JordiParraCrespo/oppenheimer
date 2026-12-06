import type { ReactNode, Ref, SyntheticEvent } from 'react';
import { useEmojiMenu } from '../hooks/use-emoji-menu';
import { ComposerEmojiMenu } from './composer-emoji-menu';

type Listener = (event: SyntheticEvent<HTMLElement>) => void;

/**
 * The box a composer sits in, with its `:` menu (`useEmojiMenu`): the menu
 * opens over the shortcode being typed in the field inside, and takes the
 * field's keys while it is open. Anything else that opens over the composer
 * (a `/` menu) goes in as a child beside it; its caret (`useFieldCaret`)
 * hears the field through `track`, beside the `:` menu's.
 */
export function ComposerEmojiBox({
  draft,
  setDraft,
  ref,
  track,
  children,
}: {
  draft: string;
  setDraft: (next: string) => void;
  ref?: Ref<HTMLDivElement>;
  track?: Record<keyof ReturnType<typeof useEmojiMenu>['track'], Listener>;
  children: ReactNode;
}) {
  const emoji = useEmojiMenu(draft, setDraft);
  const listeners = track
    ? (Object.fromEntries(
        Object.entries(emoji.track).map(([name, own]) => [
          name,
          (event: SyntheticEvent<HTMLElement>) => {
            own(event);
            track[name as keyof typeof track](event);
          },
        ]),
      ) as typeof emoji.track)
    : emoji.track;
  return (
    <div ref={ref} className="relative" onKeyDownCapture={emoji.onKeyDownCapture} {...listeners}>
      {emoji.rows ? (
        <ComposerEmojiMenu
          rows={emoji.rows}
          left={emoji.left}
          highlighted={emoji.highlighted}
          onPick={emoji.pick}
        />
      ) : null}
      {children}
    </div>
  );
}
