import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Clock } from '@oppenheimer/backend-core';
import type { OrganizationId } from '@oppenheimer/shared';
import type {
  UtilityLlm,
  UtilityLlmPort,
} from '../../../bots/application/model-access/utility-llm.port';
import { UTILITY_LLM } from '../../../bots/bots.di-tokens';
import type { WorkSessionRepositoryPort } from '../../database/work-session.repository.port';
import {
  cleanModelTitle,
  conversationLevel,
  conversationRenameDue,
  conversationTitleRequest,
  type SessionTitleRequest,
  sessionTitleRequest,
  titleFromPrompt,
} from '../../domain/naming/session-name.policy';
import {
  isDerivedName,
  SESSION_EVENT_KINDS,
  type SessionNameSource,
} from '../../domain/session-state.policy';
import type { WorkSessionEntity } from '../../domain/work-session.entity';
import type { WorkSessionEventEntity } from '../../domain/work-session-event.entity';
import { WORK_SESSION_REPOSITORY } from '../../sessions.di-tokens';
import { SessionConversationResolver } from './session-conversation.resolver';
import { sessionNamingLog } from './session-naming-log.factory';

export interface SessionNameProposal {
  name: string;
  source: Exclude<SessionNameSource, 'user' | 'conversation'>;
}

/**
 * The model's deadline for a conversation's title. Nobody waits on it (it runs
 * after a runner's batch is acknowledged), so it is longer than the create
 * path's `SESSION_NAMER_TIMEOUT_MS`, as its input is.
 */
const CONVERSATION_TIMEOUT_MS = 15_000;

/**
 * The key a conversation's title is recorded under: one per conversation and
 * level, so a batch replayed, or two checks that race on the same doubling
 * (on two replicas), write one title, and a late answer from an older read
 * cannot write a second.
 */
function conversationNamedKey(mark: { extent: number; conversation: string | null }): string {
  const level = conversationLevel(mark.extent);
  return `${SESSION_EVENT_KINDS.NAMED}:conversation:${mark.conversation ?? '-'}:${level}`;
}

/**
 * Names a session from its first prompt, then again from its conversation as it goes on.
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
 * **Again, as the conversation goes on.** Once the person has asked a second
 * thing, and each time the conversation has doubled since, a model titles the
 * session again from their first and latest prompts and its current name
 * ({@link renameFromConversation}), only over a derived title: a name a person
 * typed stays. A host's session is checked when the agent finishes an answer;
 * a cloud session when its transcript arrives.
 *
 * Nothing here throws: a title is not worth failing a create or an acknowledgement.
 */
@Injectable()
export class SessionNamingResolver {
  private readonly logger = new Logger(SessionNamingResolver.name);
  /**
   * The sessions whose conversation this process is checking now. A cloud
   * session's hook posts every few hundred milliseconds while the agent
   * works, each a check; one at a time per session keeps a doubling to one
   * model call here, and the key keeps it to one title across replicas.
   */
  private readonly renaming = new Set<string>();

  constructor(
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
    private readonly conversations: SessionConversationResolver,
    @Inject(UTILITY_LLM) private readonly utility: UtilityLlmPort,
    private readonly config: ConfigService,
    private readonly clock: Clock,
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
    const started = performance.now();
    const deadline = this.namerTimeoutMs;
    const utility = await this.utilityWithin(session.organizationId, deadline);
    // Whole milliseconds, down: a timeout takes no fraction, and the deadline is not passed.
    const left =
      deadline === undefined ? undefined : Math.floor(deadline - (performance.now() - started));
    const name =
      left !== undefined && left <= 0
        ? null
        : await this.askModel(utility, sessionTitleRequest(text), left, (error) =>
            this.logger.warn(
              sessionNamingLog(
                'No model title; naming the session from its prompt',
                session.id,
                error,
              ),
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
      this.logger.warn(sessionNamingLog('Naming a session failed', session.id, error));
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
   * Titles the session again from the person's prompts when its conversation
   * is due one (`conversationRenameDue`: two prompts, then each doubling), and
   * records it as `conversation` with the mark it was made at.
   *
   * Only over a derived title: a session a person named is left alone without
   * reading anything. It needs a model: the prompt's own words already named
   * the session, and guessing again without one would only churn the name. The
   * conversation is read from its end first, and its start only once that
   * shows a title is due. The write is conditional, under the session's lock,
   * on the name still being derived (a rename typed while the model was
   * thinking wins) and on no newer title having landed meanwhile.
   */
  async renameFromConversation(session: WorkSessionEntity): Promise<void> {
    if (!isDerivedName(session.nameSource) || !this.conversations.readable(session)) return;
    if (this.renaming.has(session.id)) return;
    this.renaming.add(session.id);

    try {
      const utility = await this.utility.for(session.organizationId, this.clock.now().toDate());
      if (!utility || !this.modelFor(utility)) return;
      const last = await this.sessions.findConversationNameMark(session);
      const read = await this.conversations.read(session, (mark, prompts) =>
        conversationRenameDue(last.into(null), mark, prompts),
      );
      if (!read) return;

      const name = await this.askModel(
        utility,
        conversationTitleRequest(read.prompts, {
          gapAfter: read.gapAfter,
          current: session.name,
        }),
        CONVERSATION_TIMEOUT_MS,
        (error) =>
          this.logger.warn(
            sessionNamingLog('No conversation title for a session', session.id, error),
          ),
      );
      if (!name) return;
      await this.sessions.appendConversationName(
        session,
        {
          idempotencyKey: conversationNamedKey(read.mark),
          source: 'api',
          kind: SESSION_EVENT_KINDS.NAMED,
          payload: {
            name,
            source: 'conversation',
            extent: read.mark.extent,
            conversation: read.mark.conversation,
          },
        },
        read.mark,
      );
    } catch (error) {
      this.logger.warn(sessionNamingLog('Renaming a session failed', session.id, error));
    } finally {
      this.renaming.delete(session.id);
    }
  }

  /**
   * The workspace's utility model, or `null` when finding it takes longer than
   * `timeoutMs`; the lookup is left to finish on its own.
   */
  private async utilityWithin(
    organizationId: OrganizationId,
    timeoutMs: number | undefined,
  ): Promise<UtilityLlm | null> {
    const lookup = this.utility.for(organizationId, this.clock.now().toDate());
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
