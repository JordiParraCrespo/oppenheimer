import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import {
  COMPUTER_ACTIONS,
  COMPUTER_KEY_PATTERN,
  COMPUTER_KEYS_MAX,
  COMPUTER_SCREEN_MAX_EDGE,
  COMPUTER_SCROLL_MAX,
  COMPUTER_TEXT_MAX,
  COMPUTER_WAIT_MAX_SECONDS,
} from '@oppenheimer/shared/protocol';
import { z } from 'zod';
import type { HostComputerOutcome } from '../../../../../sessions/modules/host-access/application/host-computer.port';
import { UseHostComputerCommand } from '../../../../../sessions/modules/host-access/commands/use-host-computer/use-host-computer.command';
import {
  type BotToolArea,
  type BotToolCallContext,
  type BotToolDefinition,
  BotToolRefusal,
  defineBotTool,
} from '../../../../application/tools/bot-tool.factory';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { approvedCommandIdOf } from './approved-command-id.policy';
import {
  computerCallProblem,
  computerRefusal,
  computerSummary,
  describeComputer,
} from './bot-computer.policy';
import { toHostComputerRequest } from './bot-computer-request.factory';
import { hostAnswer } from './bot-host-switch-fix.policy';
import { BotHostTargetResolver } from './bot-host-target.resolver';

const coordinate = (what: string) =>
  z.number().int().min(0).max(COMPUTER_SCREEN_MAX_EDGE).optional().describe(what);

/** How long `commits` may be: one line on the card. */
const COMPUTER_COMMITS_MAX = 200;

const scroll = (what: string) =>
  z.number().int().min(-COMPUTER_SCROLL_MAX).max(COMPUTER_SCROLL_MAX).optional().describe(what);

/**
 * Using a computer: a bot sees the
 * screen of one of the owner's hosts and uses its mouse and keyboard, one
 * action at a time, each answered with the screen after it. It reaches
 * outside Oppenheimer, so under Ask and Auto it asks first, once per host
 * when the owner answers "always"; a step that says what it `commits` to
 * (sends, buys, deletes, publishes) asks on a card of its own under both,
 * as a browser submit does, past that "always". Full access runs every
 * step. And whatever the bot's permissions say,
 * the host acts only when the person on it ran `runner computer on`.
 */
@Injectable()
export class BotComputerToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists the tool. */
  readonly group = 'sessions' as const;

  constructor(
    private readonly commandBus: CommandBus,
    private readonly hosts: BotHostTargetResolver,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    return [this.useComputer()];
  }

  private useComputer(): BotToolDefinition {
    return defineBotTool({
      name: 'use_computer',
      scope: 'sessions:write',
      asks: true,
      description: promptText('computer/tools.use-computer', {
        maxSeconds: String(COMPUTER_WAIT_MAX_SECONDS),
      }),
      input: z.object({
        action: z.enum(COMPUTER_ACTIONS).describe(promptText('computer/tools.use-computer-action')),
        x: coordinate(promptText('computer/tools.use-computer-x')),
        y: coordinate(promptText('computer/tools.use-computer-y')),
        to_x: coordinate(promptText('computer/tools.use-computer-to-x')),
        to_y: coordinate(promptText('computer/tools.use-computer-to-y')),
        scroll_y: scroll(promptText('computer/tools.use-computer-scroll-y')),
        scroll_x: scroll(promptText('computer/tools.use-computer-scroll-x')),
        text: z
          .string()
          .min(1)
          .max(COMPUTER_TEXT_MAX)
          .optional()
          .describe(promptText('computer/tools.use-computer-text')),
        keys: z
          .array(z.string().regex(COMPUTER_KEY_PATTERN))
          .min(1)
          .max(COMPUTER_KEYS_MAX)
          .optional()
          .describe(promptText('computer/tools.use-computer-keys')),
        seconds: z
          .number()
          .int()
          .min(0)
          .max(COMPUTER_WAIT_MAX_SECONDS)
          .optional()
          .describe(
            promptText('computer/tools.use-computer-seconds', {
              maxSeconds: String(COMPUTER_WAIT_MAX_SECONDS),
            }),
          ),
        commits: z
          .string()
          .trim()
          .min(1)
          .max(COMPUTER_COMMITS_MAX)
          .optional()
          .describe(promptText('computer/tools.use-computer-commits')),
        host_id: z
          .uuid()
          .brand<'HostId'>()
          .optional()
          .describe(promptText('computer/tools.use-computer-host-id')),
      }),
      normalize: async (input, context) => {
        this.refuseUnusable(input, context);
        return { ...input, host_id: await this.hosts.usable(input, context) };
      },
      // One subject per host: "always" on a card lets every later step on
      // that screen run, where a card per click would make the tool useless.
      subject: async (input, context) => {
        const hostId = this.hosts.idOf(input, context);
        return {
          kind: 'host_screen',
          key: hostId,
          label: `the screen of ${await this.hosts.name(context, hostId)}`,
        };
      },
      // A step that sends, buys, deletes or publishes is a card of its own, past the screen's grant.
      escalates: (input) => input.commits !== undefined,
      summarize: async (input, context) =>
        computerSummary(input, await this.hosts.name(context, this.hosts.idOf(input, context))),
      run: async (input, context) => {
        const approved = context.approvalId !== undefined;
        // An approved call is carried out after its turn: no model is reading.
        if (!approved) this.refuseUnusable(input, context);
        const hostId = this.hosts.idOf(input, context);
        const outcome = await this.commandBus.execute<UseHostComputerCommand, HostComputerOutcome>(
          new UseHostComputerCommand({
            scope: context.owner,
            hostId,
            ...(context.approvalId
              ? { commandId: approvedCommandIdOf('computer.act', context.approvalId) }
              : {}),
            request: toHostComputerRequest(input),
          }),
        );
        const shown = outcome.kind === 'screen' && !approved;
        const host = await this.hosts.name(context, hostId);
        const content = describeComputer(outcome, host, shown);
        return {
          ...hostAnswer(
            content,
            outcome,
            { id: hostId, name: host },
            { refusal: computerRefusal(outcome) },
          ),
          ...(shown
            ? { modelImages: [{ mimeType: 'image/jpeg', data: outcome.screen.image }] }
            : {}),
        };
      },
    });
  }

  /** Refuses before any card: a model with no eyes, or an action missing a part. */
  private refuseUnusable(
    input: Parameters<typeof computerCallProblem>[0],
    context: BotToolCallContext,
  ): void {
    if (!context.seesImages) throw new BotToolRefusal(promptText('computer/tools.needs-eyes'));
    const problem = computerCallProblem(input);
    if (problem) throw new BotToolRefusal(problem);
  }
}
