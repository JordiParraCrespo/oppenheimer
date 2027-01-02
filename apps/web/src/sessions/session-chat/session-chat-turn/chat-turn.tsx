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
import { CopyTextButton } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ElapsedClock } from '../../components/elapsed-clock';
import {
  type ChatStart,
  elapsedOf,
  formatChatElapsed,
  formatStartElapsed,
} from '../../lib/chat-view';
import { ChatImages } from './chat-images';
import { ChatTime } from './chat-time';
import { ChatTurnBlock } from './chat-turn-block';

/** Every block and the prompt rise into place as they arrive; history fades in once. */
const ENTER = 'motion-safe:animate-appear';

/**
 * One turn of the chat view: what the person sent, as a bubble on the right,
 * the images pasted with it over the bubble, as tiles that open, then the
 * agent's turn under its header — working, with its clock running, or how long
 * it worked; when it ended and on which model are in the trail under its
 * answer, beside Copy. Its thinking and its calls are in muted ink, what it
 * said is markdown, a plan and the files it changed are cards. Codex's way with
 * settled work: a turn is open while it works, and once it settles it folds to
 * its answer (its last words) and its cards, the newest one too; the header
 * opens it again. With nothing to fold, the header only says how long the turn
 * took, and is not there when its lines give no time. The prompt copies from
 * under its bubble, on hover, and a settled answer from the trail beneath it.
 * While the chat's find is on a match in it (`found`), it stays open, so the
 * match is drawn; its prompt and replies are marked `data-chat-find`, the words
 * the find looks in.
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
  const [open, setOpen] = useState(false);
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
  const folded = foldedBlocks(blocks);
  const visible = shown ? blocks : folded;
  const foldable = folded.length < blocks.length;
  const canFold = foldable && !live && !found;
  const saysTime = blocks.length > 0 && clock;
  const headed = live || foldable || saysTime;
  const pictures = shownImages(turn.prompt?.images ?? null);
  // A file the host only named, an image without a preview or a document,
  // is a count beside the pictures.
  const named = (turn.prompt?.files ?? 0) - pictures.length;
  const answer = live ? '' : answerTextOf(blocks);
  // When the turn ended and on which model, quiet beside its Copy.
  const model = modelName(turn.model);
  const trail =
    turn.lastAt || model ? (
      <>
        {turn.lastAt ? <ChatTime at={turn.lastAt} /> : null}
        {turn.lastAt && model ? ' · ' : null}
        {model}
      </>
    ) : undefined;

  return (
    <div data-turn={turn.id} className="flex flex-col gap-4">
      {turn.prompt ? (
        <ChatUserMessage
          data-chat-find=""
          className={ENTER}
          time={turn.prompt.at ? <ChatTime at={turn.prompt.at} /> : undefined}
          actions={
            turn.prompt.text ? (
              <CopyTextButton text={turn.prompt.text} label={t('sessions.chat.copyMessage')} />
            ) : undefined
          }
          attachments={
            pictures.length > 0 || named > 0 ? (
              <>
                {pictures.length > 0 ? <ChatImages images={pictures} /> : null}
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
      {headed ? (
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
          onToggle={canFold ? () => setOpen(!open) : undefined}
          labels={{
            working: start ? start.line : t('sessions.chat.turn.working'),
            worked: t(clock ? 'sessions.chat.turn.worked' : 'sessions.chat.turn.workedUntimed'),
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
          meta={trail}
        />
      ) : null}
    </div>
  );
}
