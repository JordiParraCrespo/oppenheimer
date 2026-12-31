import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import type { HostId } from '@oppenheimer/shared';
import {
  BROWSER_REF_PATTERN,
  BROWSER_SNAPSHOT_PATTERN,
  BROWSER_SUBMIT_DETAILS_MAX,
  BROWSER_SUBMIT_TEXT_MAX,
  BROWSER_URL_MAX,
  BROWSER_VIEWPORT_HEIGHT,
  BROWSER_VIEWPORT_WIDTH,
  COMPUTER_KEY_PATTERN,
  COMPUTER_KEYS_MAX,
  COMPUTER_SCROLL_MAX,
  COMPUTER_TEXT_MAX,
  COMPUTER_WAIT_MAX_SECONDS,
} from '@oppenheimer/shared/protocol';
import { z } from 'zod';
import { botHomeName } from '../../../../../bots/domain/home/bot-home.policy';
import type { HostBrowserOutcome } from '../../../../../sessions/modules/host-access/application/host-browser.port';
import { UseHostBrowserCommand } from '../../../../../sessions/modules/host-access/commands/use-host-browser/use-host-browser.command';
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
  type BrowserCall,
  browserCallProblem,
  browserRefusal,
  browserSummary,
  describeBrowser,
  describeSubmit,
  submitFailure,
  USE_BROWSER_ACTIONS,
} from './bot-browser.policy';
import { toHostBrowserRequest } from './bot-browser-request.factory';
import { hostAnswer } from './bot-host-switch-fix.policy';
import { BotHostTargetResolver } from './bot-host-target.resolver';

/** A page state, as `browser.page` names it and a later act gives it back. */
const snapshotField = z.string().regex(BROWSER_SNAPSHOT_PATTERN);

/**
 * Using a browser: a bot drives a
 * browser of its own on one of the owner's hosts. It reads a page as a list
 * of what can be acted on, each with a ref, acts on a ref, and gets a picture
 * of the page when its model reads images. It reaches outside Oppenheimer,
 * so under Auto it asks first, once per host when the owner
 * answers "always"; and whatever the bot's permissions say, the host acts
 * only when the person on it ran `runner browser on`.
 */
@Injectable()
export class BotBrowserToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists the tool. */
  readonly group = 'sessions' as const;

  constructor(
    private readonly commandBus: CommandBus,
    private readonly hosts: BotHostTargetResolver,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    return [this.useBrowser(), this.submitInBrowser()];
  }

  private useBrowser(): BotToolDefinition {
    return defineBotTool({
      name: 'use_browser',
      scope: 'sessions:write',
      asks: true,
      description: promptText('browser/tools.use-browser', {
        maxSeconds: String(COMPUTER_WAIT_MAX_SECONDS),
      }),
      input: z.object({
        action: z
          .enum(USE_BROWSER_ACTIONS)
          .describe(promptText('browser/tools.use-browser-action')),
        url: z
          .string()
          .min(1)
          .max(BROWSER_URL_MAX)
          .optional()
          .describe(promptText('browser/tools.use-browser-url')),
        ref: z
          .string()
          .regex(BROWSER_REF_PATTERN)
          .optional()
          .describe(promptText('browser/tools.use-browser-ref')),
        snapshot: snapshotField
          .optional()
          .describe(promptText('browser/tools.use-browser-snapshot')),
        x: z
          .number()
          .int()
          .min(0)
          .max(BROWSER_VIEWPORT_WIDTH)
          .optional()
          .describe(
            promptText('browser/tools.use-browser-x', {
              viewportWidth: String(BROWSER_VIEWPORT_WIDTH),
              viewportHeight: String(BROWSER_VIEWPORT_HEIGHT),
            }),
          ),
        y: z
          .number()
          .int()
          .min(0)
          .max(BROWSER_VIEWPORT_HEIGHT)
          .optional()
          .describe(promptText('browser/tools.use-browser-y')),
        scroll_y: z
          .number()
          .int()
          .min(-COMPUTER_SCROLL_MAX)
          .max(COMPUTER_SCROLL_MAX)
          .optional()
          .describe(promptText('browser/tools.use-browser-scroll-y')),
        text: z
          .string()
          .min(1)
          .max(COMPUTER_TEXT_MAX)
          .optional()
          .describe(promptText('browser/tools.use-browser-text')),
        keys: z
          .array(z.string().regex(COMPUTER_KEY_PATTERN))
          .min(1)
          .max(COMPUTER_KEYS_MAX)
          .optional()
          .describe(promptText('browser/tools.use-browser-keys')),
        seconds: z
          .number()
          .int()
          .min(0)
          .max(COMPUTER_WAIT_MAX_SECONDS)
          .optional()
          .describe(
            promptText('browser/tools.use-browser-seconds', {
              maxSeconds: String(COMPUTER_WAIT_MAX_SECONDS),
            }),
          ),
        host_id: z
          .uuid()
          .brand<'HostId'>()
          .optional()
          .describe(promptText('browser/tools.use-browser-host-id')),
      }),
      normalize: async (input, context) => {
        this.refuseUnusable(input, context, true);
        return { ...input, host_id: await this.hosts.usable(input, context) };
      },
      // One subject per host: "always" on a card lets every later step in
      // that browser run, where a card per click would make the tool useless.
      subject: async (input, context) => {
        const hostId = this.hosts.idOf(input, context);
        return {
          kind: 'host_browser',
          key: hostId,
          label: `its browser on ${await this.hosts.name(context, hostId)}`,
        };
      },
      summarize: async (input, context) =>
        browserSummary(input, await this.hosts.name(context, this.hosts.idOf(input, context))),
      run: async (input, context) => {
        const approved = context.approvalId !== undefined;
        this.refuseUnusable(input, context, !approved);
        const hostId = this.hosts.idOf(input, context);
        // A picture only where a model reads it: not for a model without
        // image input, and not for an approved call carried out after its turn.
        const picture = context.seesImages === true && !approved;
        const outcome = await this.act(input, context, hostId, picture);
        const image = outcome.kind === 'page' ? outcome.page.image : undefined;
        const host = await this.hosts.name(context, hostId);
        const content = describeBrowser(outcome, host, image !== undefined, input.action);
        return {
          ...hostAnswer(
            content,
            outcome,
            { id: hostId, name: host },
            { refusal: browserRefusal(outcome) },
          ),
          ...(image ? { modelImages: [{ mimeType: 'image/jpeg', data: image }] } : {}),
        };
      },
    });
  }

  /**
   * Submitting in the browser: what pays, books, sends or posts. Kept apart
   * from `use_browser`, so being let to browse a host is never being let to
   * submit there: under Ask and Auto every call is a card of its own, and no
   * "always" makes the next one run; Full access runs it without one, as it
   * runs every tool. The card shows the control and the details it commits
   * to, and the host presses it only while the page still shows them, on the
   * page state the bot read.
   */
  private submitInBrowser(): BotToolDefinition {
    const text = z.string().trim().min(1).max(BROWSER_SUBMIT_TEXT_MAX);
    return defineBotTool({
      name: 'submit_in_browser',
      scope: 'sessions:write',
      asks: 'pinned',
      perCallOnly: true,
      description: promptText('browser/tools.submit-in-browser'),
      input: z.object({
        ref: z
          .string()
          .regex(BROWSER_REF_PATTERN)
          .describe(promptText('browser/tools.submit-in-browser-ref')),
        snapshot: snapshotField.describe(promptText('browser/tools.submit-in-browser-snapshot')),
        label: text.describe(promptText('browser/tools.submit-in-browser-label')),
        details: z
          .array(text)
          .min(1)
          .max(BROWSER_SUBMIT_DETAILS_MAX)
          .describe(promptText('browser/tools.submit-in-browser-details')),
        confirm: text.describe(promptText('browser/tools.submit-in-browser-confirm')),
        host_id: z
          .uuid()
          .brand<'HostId'>()
          .optional()
          .describe(promptText('browser/tools.use-browser-host-id')),
      }),
      normalize: async (input, context) => ({
        ...input,
        host_id: await this.hosts.usable(input, context),
      }),
      summarize: async (input, context) =>
        browserSummary(
          { action: 'submit', ...input },
          await this.hosts.name(context, this.hosts.idOf(input, context)),
        ),
      run: async (input, context) => {
        const call: BrowserCall = { action: 'submit', ...input };
        const hostId = this.hosts.idOf(input, context);
        const outcome = await this.act(call, context, hostId, false);
        const host = await this.hosts.name(context, hostId);
        return {
          ...hostAnswer(describeSubmit(outcome, host, call), outcome, { id: hostId, name: host }),
          outcome: submitFailure(outcome, host),
        };
      },
    });
  }

  /**
   * One action on the host. An approved call names its command after the
   * approval, so a retried job gets the page the host left instead of a
   * second action (a second press of a submit included).
   */
  private act(
    call: BrowserCall,
    context: BotToolCallContext & { approvalId?: string },
    hostId: HostId,
    picture: boolean,
  ): Promise<HostBrowserOutcome> {
    return this.commandBus.execute<UseHostBrowserCommand, HostBrowserOutcome>(
      new UseHostBrowserCommand({
        scope: context.owner,
        hostId,
        ...(context.approvalId
          ? { commandId: approvedCommandIdOf('browser.act', context.approvalId) }
          : {}),
        request: toHostBrowserRequest(call, botHomeName(context.botId), picture),
      }),
    );
  }

  /** Refuses before any card: an action missing a part, or a picture nobody could read. */
  private refuseUnusable(input: BrowserCall, context: BotToolCallContext, inTurn: boolean): void {
    const problem = browserCallProblem(input);
    if (problem) throw new BotToolRefusal(problem);
    if (inTurn && input.action === 'screenshot' && !context.seesImages) {
      throw new BotToolRefusal(promptText('browser/tools.no-eyes'));
    }
  }
}
