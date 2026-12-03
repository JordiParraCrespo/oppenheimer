import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { CommandBus, type ICommand } from '@nestjs/cqrs';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import type { Job } from 'bullmq';
import { ContinueBotGoalCommand } from '../commands/continue-bot-goal/continue-bot-goal.command';
import { DeliverBotAnswerCommand } from '../commands/deliver-bot-answer/deliver-bot-answer.command';
import { DeliverChannelReplyCommand } from '../commands/deliver-channel-reply/deliver-channel-reply.command';
import { DeliverGithubAnswerCommand } from '../commands/deliver-github-answer/deliver-github-answer.command';
import { DeliverGroupChatReplyCommand } from '../commands/deliver-group-chat-reply/deliver-group-chat-reply.command';
import { FinishBotLoopRunCommand } from '../commands/finish-bot-loop-run/finish-bot-loop-run.command';
import { RunBotLoopCommand } from '../commands/run-bot-loop/run-bot-loop.command';
import { RunBotTurnCommand } from '../commands/run-bot-turn/run-bot-turn.command';
import { RUN_BOT_LOOP_JOB } from '../database/bot-loop.repository';
import {
  CONTINUE_BOT_GOAL_JOB,
  DELIVER_BOT_ANSWER_JOB,
  DELIVER_CHANNEL_REPLY_JOB,
  DELIVER_GITHUB_ANSWER_JOB,
  DELIVER_GROUP_CHAT_REPLY_JOB,
  DELIVER_TELEGRAM_REPLY_JOB,
  FINISH_BOT_LOOP_RUN_JOB,
  RUN_BOT_TURN_JOB,
} from '../database/bot-turn.repository';

/** The command each job about one turn runs, by its name; a new one is a row. */
const TURN_JOBS: ReadonlyMap<string, (turnId: string) => ICommand> = new Map<
  string,
  (turnId: string) => ICommand
>([
  [RUN_BOT_TURN_JOB, (turnId) => new RunBotTurnCommand({ turnId })],
  [DELIVER_BOT_ANSWER_JOB, (turnId) => new DeliverBotAnswerCommand({ turnId })],
  [DELIVER_CHANNEL_REPLY_JOB, (turnId) => new DeliverChannelReplyCommand({ turnId })],
  [DELIVER_TELEGRAM_REPLY_JOB, (turnId) => new DeliverChannelReplyCommand({ turnId })],
  [DELIVER_GITHUB_ANSWER_JOB, (turnId) => new DeliverGithubAnswerCommand({ turnId })],
  [DELIVER_GROUP_CHAT_REPLY_JOB, (turnId) => new DeliverGroupChatReplyCommand({ turnId })],
  [CONTINUE_BOT_GOAL_JOB, (turnId) => new ContinueBotGoalCommand({ turnId })],
  [FINISH_BOT_LOOP_RUN_JOB, (turnId) => new FinishBotLoopRunCommand({ turnId })],
]);

/** How many turns one API process runs at once, across every bot. */
const TURNS_PER_PROCESS = 8;

/**
 * The `bot-turns` worker: one job per turn, staged on the outbox when the turn
 * becomes due, and one per ask that ended, which queues its answer on the
 * bot that asked (`DELIVER_BOT_ANSWER_JOB`), and one per channel turn
 * (Telegram, WhatsApp) that ended, which sends its answer to the chat
 * (`DELIVER_CHANNEL_REPLY_JOB`, or the Telegram slice's name for it, still
 * in flight for one release), and one per ask on GitHub that ended, which
 * posts its answer there (`DELIVER_GITHUB_ANSWER_JOB`), and one per group
 * chat member's turn that ended, which posts its answer to the room and has
 * the next member answer (`DELIVER_GROUP_CHAT_REPLY_JOB`). A turn runs for as long as the model works, so the job is not
 * retried on a failure: the turn records it, and a worker that died under one
 * leaves it running for the next pickup to fail. A turn of a bot with a goal
 * that ended owes one more, which decides whether the goal goes on
 * (`CONTINUE_BOT_GOAL_JOB`), and so does a run of a loop, which decides
 * whether the loop ends (`FINISH_BOT_LOOP_RUN_JOB`). A loop's next run is a
 * job held until it is due (`RUN_BOT_LOOP_JOB`).
 */
@Processor(QUEUE_NAMES.BOT_TURNS, { concurrency: TURNS_PER_PROCESS })
export class BotTurnsProcessor extends WorkerHost {
  private readonly logger = new Logger(BotTurnsProcessor.name);

  constructor(private readonly commandBus: CommandBus) {
    super();
  }

  async process(
    job: Job<{ turnId?: string; loopId?: string; run?: number; at?: string }>,
  ): Promise<void> {
    const { turnId, loopId, run, at } = job.data;
    if (loopId && Number.isInteger(run) && at && job.name === RUN_BOT_LOOP_JOB) {
      await this.commandBus.execute(
        new RunBotLoopCommand({ loopId, run: run as number, at: new Date(at) }),
      );
      return;
    }
    const command = turnId ? TURN_JOBS.get(job.name)?.(turnId) : undefined;
    if (command) {
      await this.commandBus.execute(command);
      return;
    }
    this.logger.warn({ message: 'Unknown bot-turns job', jobName: job.name, jobId: job.id });
  }
}
