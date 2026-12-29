import {
  ChatMarker,
  ChatUserMessage,
  MessageTrail,
  TurnHeader,
} from '@oppenheimer/design-system-web';
import { Paperclip } from '@oppenheimer/design-system-web/icons';
import {
  answerTextOf,
  blocksOf,
  foldedBlocks,
  modelName,
  shownImages,
  speedOf,
  type ChatTurn as Turn,
  workingSince,
} from '@oppenheimer/frontend-consumer';
import { CopyTextButton, dateFormatter, useLocale } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ElapsedClock } from '../../components/elapsed-clock';
import { type ChatStart, elapsedOf, formatChatElapsed } from '../../lib/chat-view';
import { ChatImages } from './chat-images';
import { ChatTurnBlock } from './chat-turn-block';

/** Every block and the prompt rise into place as they arrive; history fades in once. */
const ENTER = 'motion-safe:animate-appear';

/** How long a start runs before it says for how long: most are over by then, and the turn has a clock of its own. */
const START_CLOCK_AFTER_MS = 10_000;

const formatStartElapsed = (ms: number) => (ms < START_CLOCK_AFTER_MS ? '' : formatChatElapsed(ms));

/**
 * One turn of the chat view: what the person sent, as a card on the right,
 * the images pasted with it over the card, as tiles that open, then the
 * agent's turn under its header — working, with its clock running,
 * or how long it worked; when it ended and on which model are in the trail
 * under its answer, beside Copy. Its thinking and its calls are in
 * muted ink, what it said is markdown, a plan and the files it changed are
 * cards. Codex's way with settled work: a turn is open while it works, and
 * once it settles it folds to its answer (its last words) and its cards, the
 * newest one too; the header opens it again. The prompt copies from under its
 * card, on hover, and a settled answer from the trail beneath it. While the
 * chat's find is on a match in it (`found`), it stays open, so the match is
 * drawn; its prompt and replies are marked `data-chat-find`, the words the
 * find looks in.
 */
export function ChatTurn({
  turn,
  found = false,
  timed = false,
  start = null,
}: {
  turn: Turn;
  found?: boolean;
  /** Show how fast the model wrote: only where the agent's line times hold. */
  timed?: boolean;
  /** The session's start, when this turn stands for it: its line is the header's. */
  start?: ChatStart | null;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const time = dateFormatter(locale, { timeStyle: 'short' });
  const blocks = blocksOf(turn);
  const live = turn.working;
  const since = workingSince(turn);
  const speed = timed ? speedOf(turn) : null;
  const clock =
    live && since ? (
      <ElapsedClock since={since} ticking format={start ? formatStartElapsed : formatChatElapsed} />
    ) : (
      elapsedOf(turn)
    );
  const shown = live || open || found;
  const visible = shown ? blocks : foldedBlocks(blocks);
  const pictures = shownImages(turn.prompt?.images ?? null);
  // A file the host only named, an image without a preview or a document,
  // is a count beside the pictures.
  const named = (turn.prompt?.files ?? 0) - pictures.length;
  const answer = live ? '' : answerTextOf(blocks);
  // When the turn ended and on which model, quiet beside its Copy.
  const trail = [turn.lastAt ? time.format(turn.lastAt) : null, modelName(turn.model)].filter(
    (part): part is string => Boolean(part),
  );

  return (
    <div data-turn={turn.id} className="flex flex-col gap-4">
      {turn.prompt ? (
        <ChatUserMessage
          data-chat-find=""
          // A session's chat stands on its terminal's ground, the card's own
          // colour, so the turn takes the chat's grey wash, a code block's.
          tone="wash"
          className={ENTER}
          time={turn.prompt.at ? time.format(turn.prompt.at) : undefined}
          actions={
            turn.prompt.text ? (
              <CopyTextButton text={turn.prompt.text} label={t('sessions.chat.copyMessage')} />
            ) : undefined
          }
          attachments={
            pictures.length > 0 || named > 0 ? (
              <>
                {pictures.length > 0 ? <ChatImages images={pictures} align="end" /> : null}
                {named > 0 ? (
                  <ChatMarker icon={<Paperclip />}>
                    {t('sessions.chat.files', { count: named })}
                  </ChatMarker>
                ) : null}
              </>
            ) : undefined
          }
        >
          {turn.prompt.text}
        </ChatUserMessage>
      ) : null}
      {blocks.length > 0 || live ? (
        <TurnHeader
          // Room over it, so a turn reads as its own block under the prompt.
          className="mt-4"
          state={live ? 'working' : 'done'}
          elapsed={
            clock || speed !== null ? (
              <>
                {clock}
                {speed !== null ? (
                  <span title={t('sessions.chat.turn.speedHint')}>
                    {clock ? ' · ' : null}
                    {t('sessions.chat.turn.speed', { rate: speed })}
                  </span>
                ) : null}
              </>
            ) : undefined
          }
          open={shown}
          onToggle={live || found ? undefined : () => setOpen(!open)}
          labels={{
            working: start ? start.line : t('sessions.chat.turn.working'),
            worked: t('sessions.chat.turn.worked'),
            stopped: t('sessions.chat.turn.stopped'),
            interrupted: t('sessions.chat.turn.interrupted'),
          }}
        />
      ) : null}
      {start?.note ? <p className="text-sm text-fg-muted">{start.note}</p> : null}
      {visible.map((block, index) => {
        const last = index === visible.length - 1;
        return (
          <div
            key={block.id}
            className={ENTER}
            data-chat-find={block.kind === 'reply' ? '' : undefined}
          >
            <ChatTurnBlock block={block} live={live} last={last} />
          </div>
        );
      })}
      {answer ? (
        <MessageTrail
          actions={<CopyTextButton text={answer} label={t('sessions.chat.copyReply')} />}
          meta={trail.length > 0 ? trail.join(' · ') : undefined}
        />
      ) : null}
    </div>
  );
}
