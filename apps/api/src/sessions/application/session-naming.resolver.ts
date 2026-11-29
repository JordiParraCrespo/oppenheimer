import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TRANSCRIPT_PAGE_MAX_ENTRIES } from '@oppenheimer/shared/protocol';
import type { UtilityLlm, UtilityLlmPort } from '../../bots/application/utility-llm.port';
import { UTILITY_LLM } from '../../bots/bots.di-tokens';
import type { WorkSessionRepositoryPort } from '../database/work-session.repository.port';
import {
  CONVERSATION_RENAME_AFTER_PROMPTS,
  cleanModelTitle,
  conversationTitleRequest,
  promptsOf,
  type SessionTitleRequest,
  sessionTitleRequest,
  titleFromPrompt,
} from '../domain/session-name.policy';
import {
  isFirstPromptName,
  SESSION_EVENT_KINDS,
  type SessionNameSource,
} from '../domain/session-state.policy';
import { redactEntry } from '../domain/session-transcript.policy';
import type { WorkSessionEntity } from '../domain/work-session.entity';
import type { WorkSessionEventEntity } from '../domain/work-session-event.entity';
import { SessionTranscriptMapper } from '../session-transcript.mapper';
import { SESSION_TRANSCRIPT, WORK_SESSION_REPOSITORY } from '../sessions.di-tokens';
import type { HostTranscriptRequest, SessionTranscriptPort } from './session-transcript.port';

export interface SessionNameProposal {
  name: string;
  source: Exclude<SessionNameSource, 'user' | 'conversation'>;
}

/**
 * How the conversation is read to find the person's prompts: from its first
 * line, a page at a time, until enough of them are found or it ends. Every tool
 * call and its result is an entry of its own, so one long answer can take
 * pages; past the last page read, this answer is given up and the next one
 * reads again.
 */
const CONVERSATION_PAGE_ENTRIES = TRANSCRIPT_PAGE_MAX_ENTRIES;
const CONVERSATION_MAX_PAGES = 5;

/**
 * The model's deadline for a conversation's title. Nobody waits on it (it runs
 * after a runner's batch is acknowledged), so it is longer than the create
 * path's `SESSION_NAMER_TIMEOUT_MS`, as its input is.
 */
const CONVERSATION_TIMEOUT_MS = 15_000;

/** The one `session.named` a conversation's title is recorded under, so it is written once. */
const CONVERSATION_NAMED_KEY = `${SESSION_EVENT_KINDS.NAMED}:conversation`;

/**
 * Names a session from its first prompt, then once more from its conversation.
 *
 * **Model first, the prompt's own words if it is not quick.** The model is the
 * workspace's utility model (`UTILITY_LLM`: its own provider, the server's, or
 * none), given a short deadline (`SESSION_NAMER_TIMEOUT_MS`); on no model, a
 * timeout, a rate limit or an empty answer the title is `titleFromPrompt`,
 * which needs no network.
 *
 * {@link propose} and {@link record} are separate so the create path can ask the
 * model *while* it dispatches, then write onto the aggregate it holds (the repository
 * takes the row lock and folds the entry onto that instance).
 *
 * **Two writers reach it**: the console's create request, and a runner's
 * `prompt.first` off the transcript (the only path for a prompt typed into the
 * terminal; the runner reads Claude Code's today). {@link alreadyNamed} stops the second
 * renaming: a session named by anybody has had its first prompt.
 *
 * **Once more, when the conversation has gone further.** After the agent answers
 * the person's {@link CONVERSATION_RENAME_AFTER_PROMPTS}th prompt, a model titles
 * the session again from all of their prompts so far ({@link renameFromConversation}),
 * once, and only over a derived title: a name a person typed stays.
 *
 * Nothing here throws: a title is not worth failing a create or an acknowledgement.
 */
@Injectable()
export class SessionNamingResolver {
  private readonly logger = new Logger(SessionNamingResolver.name);

  constructor(
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
    @Inject(SESSION_TRANSCRIPT)
    private readonly transcripts: SessionTranscriptPort,
    @Inject(UTILITY_LLM) private readonly utility: UtilityLlmPort,
    private readonly config: ConfigService,
  ) {}

  /**
   * What a runner's batch owes the name: the first prompt it carried names the
   * session, and an answer the agent finished may rename it from the
   * conversation. One after the other, so a batch with both sees the first name.
   */
  async nameFromBatch(
    session: WorkSessionEntity,
    appended: readonly WorkSessionEventEntity[],
  ): Promise<void> {
    await this.nameFromPrompt(session, appended);
    if (appended.some(finishedAnswer)) await this.renameFromConversation(session);
  }

  /**
   * The name this prompt gives the session, or `null` when it already has one or
   * the prompt has nothing to name it by. Resolves within the naming deadline and
   * never rejects.
   */
  async propose(session: WorkSessionEntity, text: string): Promise<SessionNameProposal | null> {
    if (this.alreadyNamed(session) || !text.trim()) return null;

    // The create path waits for this name, so its deadline covers finding the
    // model too: a ChatGPT sign-in may refresh its token first.
    const started = Date.now();
    const deadline = this.namerTimeoutMs;
    const utility = await this.utilityWithin(session.organizationId, deadline);
    const left = deadline === undefined ? undefined : deadline - (Date.now() - started);
    const name =
      left !== undefined && left <= 0
        ? null
        : await this.askModel(utility, sessionTitleRequest(text), left, (error) =>
            this.logger.warn(
              `No model title; naming the session from its prompt: ${error.message}`,
            ),
          );
    if (name) return { name, source: 'model' };

    const fromPrompt = titleFromPrompt(text);
    return fromPrompt ? { name: fromPrompt, source: 'prompt' } : null;
  }

  /**
   * Writes a proposal onto the session as a `session.named` entry, folding it
   * onto this same instance.
   *
   * `promptKey` is whatever keyed the `prompt.first` entry the name came from, so
   * a replayed batch names the session once however many times it is resent.
   */
  async record(
    session: WorkSessionEntity,
    proposal: SessionNameProposal | null,
    promptKey: string,
  ): Promise<void> {
    if (!proposal || this.alreadyNamed(session)) return;
    try {
      await this.sessions.appendEvents(session, [
        {
          idempotencyKey: `${SESSION_EVENT_KINDS.NAMED}:${promptKey}`,
          source: 'api',
          kind: SESSION_EVENT_KINDS.NAMED,
          payload: { name: proposal.name, source: proposal.source },
        },
      ]);
    } catch (error) {
      this.logger.warn(`Naming session ${session.slug} failed: ${(error as Error).message}`);
    }
  }

  /** The runner's path: the first prompt it found in a batch it just delivered. */
  async nameFromPrompt(
    session: WorkSessionEntity,
    appended: readonly WorkSessionEventEntity[],
  ): Promise<void> {
    const prompt = appended.find((event) => event.kind === SESSION_EVENT_KINDS.PROMPT_FIRST);
    const text = prompt ? promptTextOf(prompt.payload) : null;
    if (!prompt || !text) return;
    await this.record(session, await this.propose(session, text), prompt.idempotencyKey);
  }

  /**
   * Titles the session again from the person's prompts so far, once the
   * conversation has {@link CONVERSATION_RENAME_AFTER_PROMPTS} of them, and
   * records it as `conversation`.
   *
   * Only over a title derived from the first prompt: a session a person named,
   * or one already renamed this way, is left alone without reading anything,
   * so the host is asked for the conversation only until the rename lands. It
   * needs a model: the prompt's own words already named the session, and
   * guessing again without one would only churn the name. The write is
   * conditional on the name still being derived when it lands, under the
   * session's lock, so a rename typed while the model was thinking wins.
   */
  async renameFromConversation(session: WorkSessionEntity): Promise<void> {
    if (!isFirstPromptName(session.nameSource)) return;
    if (session.place === 'cloud' || session.hostId === null) return;

    try {
      const utility = await this.utility.for(session.organizationId, new Date());
      if (!utility || !this.modelFor(utility)) return;
      const prompts = await this.promptsSoFar(session.hostId, session.id);
      if (prompts.length < CONVERSATION_RENAME_AFTER_PROMPTS) return;

      const name = await this.askModel(
        utility,
        conversationTitleRequest(prompts),
        CONVERSATION_TIMEOUT_MS,
        (error) => this.logger.warn(`No conversation title for ${session.slug}: ${error.message}`),
      );
      if (!name) return;
      await this.sessions.appendEventsIf(
        session,
        [
          {
            idempotencyKey: CONVERSATION_NAMED_KEY,
            source: 'api',
            kind: SESSION_EVENT_KINDS.NAMED,
            payload: { name, source: 'conversation' },
          },
        ],
        (fold) => isFirstPromptName(fold.nameSource),
      );
    } catch (error) {
      this.logger.warn(`Renaming session ${session.slug} failed: ${(error as Error).message}`);
    }
  }

  /**
   * The person's prompts, redacted, read forward from the conversation's start
   * until there are enough to rename by, it ends, or the page budget is spent.
   */
  private async promptsSoFar(hostId: string, sessionId: string): Promise<string[]> {
    const prompts: string[] = [];
    let request: HostTranscriptRequest = { limit: CONVERSATION_PAGE_ENTRIES, from: 'start' };
    for (let read = 0; read < CONVERSATION_MAX_PAGES; read += 1) {
      const outcome = await this.transcripts.read(hostId, sessionId, request);
      if (outcome.kind !== 'page') break;
      const { page } = outcome;
      // The conversation changed under the read (cleared, or another one
      // opened): what was counted belongs to the old one, so nothing is.
      if (read > 0 && page.restarted) return [];
      const entries = SessionTranscriptMapper.toTypedEntries(page.entries).map(
        (entry) => redactEntry(entry).entry,
      );
      prompts.push(...promptsOf(entries));
      if (prompts.length >= CONVERSATION_RENAME_AFTER_PROMPTS) break;
      if (page.atEnd || !page.conversation || page.next <= page.from) break;
      request = {
        limit: CONVERSATION_PAGE_ENTRIES,
        conversation: page.conversation,
        after: page.next,
      };
    }
    return prompts;
  }

  /**
   * The workspace's utility model, or `null` when finding it takes longer than
   * `timeoutMs`; the lookup is left to finish on its own.
   */
  private async utilityWithin(
    organizationId: string,
    timeoutMs: number | undefined,
  ): Promise<UtilityLlm | null> {
    const lookup = this.utility.for(organizationId, new Date());
    if (timeoutMs === undefined) return lookup;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs);
    });
    try {
      return await Promise.race([lookup, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** The utility model's title for this request, or `null`, never a rejection. */
  private async askModel(
    utility: UtilityLlm | null,
    request: SessionTitleRequest,
    timeoutMs: number | undefined,
    onError: (error: Error) => void,
  ): Promise<string | null> {
    const model = utility ? this.modelFor(utility) : undefined;
    if (!utility || !model) return null;
    // A bot engine takes no sampling settings; the title's length is asked for in its prompt.
    const { temperature, maxTokens, ...unsampled } = request;
    try {
      const completion = await utility.llm.complete({
        ...(utility.sampling ? request : unsampled),
        model,
        timeoutMs,
      });
      return cleanModelTitle(completion.text);
    } catch (error) {
      onError(error as Error);
      return null;
    }
  }

  /**
   * The model the workspace chose; on the server's own model,
   * `SESSION_NAMER_MODEL`, else its default (`LLM_MODEL`).
   */
  private modelFor(utility: UtilityLlm): string | undefined {
    return (
      utility.model ?? this.config.get<string>('sessions.namerModel') ?? utility.llm.defaultModel
    );
  }

  /** How long a create waits for the model before the prompt's words stand in. */
  private get namerTimeoutMs(): number | undefined {
    return this.config.get<number>('sessions.namerTimeoutMs');
  }

  /**
   * A name a person typed is never overwritten — the fold enforces that as well — and a
   * derived name is not re-derived, because there is only one first prompt.
   */
  private alreadyNamed(session: WorkSessionEntity): boolean {
    return session.nameSource !== null;
  }
}

/**
 * The agent finished answering: `done`, or back at its prompt (`idle`). An
 * `idle` before it ever worked passes too, and costs one read that finds too
 * few prompts.
 */
function finishedAnswer(event: WorkSessionEventEntity): boolean {
  if (event.kind !== SESSION_EVENT_KINDS.AGENT_OBSERVED) return false;
  const state = fieldOf(event.payload, 'state');
  return state === 'done' || state === 'idle';
}

/** One field of a payload the runner wrote, narrowed without a cast. */
function fieldOf(payload: unknown, key: string): unknown {
  if (typeof payload !== 'object' || payload === null || !(key in payload)) return undefined;
  return Reflect.get(payload, key);
}

/** The prompt the runner reported, narrowed once so nothing downstream casts. */
function promptTextOf(payload: unknown): string | null {
  const text = fieldOf(payload, 'text');
  return typeof text === 'string' && text.trim() ? text : null;
}
