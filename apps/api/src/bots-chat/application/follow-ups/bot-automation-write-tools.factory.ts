import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import {
  AUTOMATION_RUNS_PER_HOUR_MAX,
  type AutomationId,
  CLOUD_AGENT_IDS,
  type CreateAutomationDto,
  createAutomationSchema,
  FIELD_BOUNDS,
  fitsPromptBound,
  MAX_AUTOMATION_REPOSITORIES,
  MAX_AUTOMATION_TRIGGERS,
  MODEL_ID_MAX,
} from '@oppenheimer/shared';
import { CODING_AGENT_IDS } from '@oppenheimer/shared/agents';
import {
  AUTOMATION_OVERLAP_POLICIES,
  AUTOMATION_PERMISSIONS,
  AUTOMATION_PLACES,
} from '@oppenheimer/shared/automations';
import { z } from 'zod';
import { CreateAutomationCommand } from '../../../automations/commands/create-automation/create-automation.command';
import { RunAutomationCommand } from '../../../automations/commands/run-automation/run-automation.command';
import type { AutomationTarget } from '../../../automations/domain/automation.types';
import type { AutomationDetail } from '../../../automations/domain/automation-read.types';
import { FindAutomationQuery } from '../../../automations/queries/find-automation/find-automation.query';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import { idempotencyKeyOf } from '../../domain/tools/bot-tool-idempotency.policy';
import { cut } from '../../domain/tools/bot-tool-text.policy';
import { BotMailAccountsResolver } from '../tools/bot-mail-accounts.resolver';
import {
  type BotToolArea,
  type BotToolCallContext,
  type BotToolDefinition,
  BotToolRefusal,
  defineBotTool,
} from '../tools/bot-tool.factory';
import { toCreateAutomationInput } from './bot-automation-input.factory';
import { describePlace, describeState, describeTrigger } from './bot-automation-tools.factory';
import { automationTriggerSchema } from './bot-routine-tools.factory';
import { routineTriggers } from './bot-routine-triggers.factory';

/** How much of an automation's prompt the card that saves it shows, in characters. */
const PROMPT_ON_CARD_MAX = 300;

const NAME_MAX = 200;

const createInput = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(NAME_MAX)
    .describe(promptText('routines/tools-automation-write.automations-create-name')),
  prompt: z
    .string()
    .trim()
    .min(FIELD_BOUNDS.prompt.min)
    .max(FIELD_BOUNDS.prompt.maxBytes)
    .refine(fitsPromptBound, {
      message: promptText('routines/tools-automation-write.automations-create-prompt-too-long', {
        maxBytes: String(FIELD_BOUNDS.prompt.maxBytes),
      }),
    })
    .describe(
      promptText('routines/tools-automation-write.automations-create-prompt', {
        maxBytes: String(FIELD_BOUNDS.prompt.maxBytes),
      }),
    ),
  project_id: z
    .uuid()
    .brand<'ProjectId'>()
    .describe(promptText('routines/tools-automation-write.automations-create-project-id')),
  agent: z
    .enum([...CODING_AGENT_IDS, ...CLOUD_AGENT_IDS])
    .describe(promptText('routines/tools-automation-write.automations-create-agent')),
  model: z
    .string()
    .trim()
    .min(1)
    .max(MODEL_ID_MAX)
    .optional()
    .describe(promptText('routines/tools-automation-write.automations-create-model')),
  place: z
    .enum(AUTOMATION_PLACES)
    .default('host')
    .describe(promptText('routines/tools-automation-write.automations-create-place')),
  host_id: z
    .uuid()
    .brand<'HostId'>()
    .optional()
    .describe(promptText('routines/tools-automation-write.automations-create-host-id')),
  repositories: z
    .array(z.object({ installation_id: z.uuid(), github_repo_id: z.number().int().positive() }))
    .min(1)
    .max(MAX_AUTOMATION_REPOSITORIES)
    .describe(promptText('routines/tools-automation-write.automations-create-repositories')),
  triggers: z
    .array(automationTriggerSchema)
    .min(1)
    .max(MAX_AUTOMATION_TRIGGERS)
    .describe(promptText('routines/tools-automation-write.automations-create-triggers')),
  permission: z
    .enum(AUTOMATION_PERMISSIONS)
    .default('auto')
    .describe(promptText('routines/tools-automation-write.automations-create-permission')),
  overlap: z
    .enum(AUTOMATION_OVERLAP_POLICIES)
    .optional()
    .describe(promptText('routines/tools-automation-write.automations-create-overlap')),
  active: z
    .boolean()
    .default(true)
    .describe(promptText('routines/tools-automation-write.automations-create-active')),
  max_runs_per_hour: z
    .number()
    .int()
    .min(1)
    .max(AUTOMATION_RUNS_PER_HOUR_MAX)
    .optional()
    .describe(promptText('routines/tools-automation-write.automations-create-max-runs-per-hour')),
});

type CreateCall = z.output<typeof createInput>;

/**
 * Automations, the writes a bot makes (#1352): `automations_create` saves one
 * over the API's create-automation command, and `automations_run` starts one
 * run now over run-automation. Both reach outside the chat (an agent runs in
 * a session as the owner), so both ask under Ask and Auto; an automation
 * whose agent runs at full permission is a card of its own there, past every
 * grant. What either saves or starts is checked as the console's own request
 * would be: the shared schema, then the command's own checks.
 */
@Injectable()
export class BotAutomationWriteToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists these tools. */
  readonly group = 'automations' as const;

  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly accounts: BotMailAccountsResolver,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    return [this.createAutomation(), this.runAutomation()];
  }

  private createAutomation(): BotToolDefinition {
    return defineBotTool({
      name: 'automations_create',
      scope: 'automations:write',
      asks: true,
      description: promptText('routines/tools-automation-write.automations-create', {
        triggersMax: String(MAX_AUTOMATION_TRIGGERS),
        repositoriesMax: String(MAX_AUTOMATION_REPOSITORIES),
      }),
      input: createInput,
      // A mail trigger's account is frozen to its connection id, so the card stores what it named.
      normalize: async (call, context) => {
        await this.planned(call, context);
        return { ...call, triggers: await this.frozenTriggers(call, context) };
      },
      escalates: (call) => call.permission === 'full',
      summarize: (call) => {
        const where = describePlace({ place: call.place, hostId: call.host_id ?? null });
        const full = call.permission === 'full' ? ', at full permission' : '';
        return `Save automation "${call.name}": ${call.agent} runs ${where}${full}: ${cut(call.prompt, PROMPT_ON_CARD_MAX)}`;
      },
      run: async (call, context) => {
        const input = await this.planned(call, context);
        const id = await this.commandBus.execute<CreateAutomationCommand, AutomationId>(
          new CreateAutomationCommand({ scope: context.owner, input }),
        );
        const { automation } = await this.queryBus.execute<FindAutomationQuery, AutomationDetail>(
          new FindAutomationQuery({ scope: context.owner, automationId: id }),
        );
        return promptText('routines/tools-automation-write.automations-create-saved', {
          id,
          name: automation.name,
          state: describeState(automation),
          agent: call.agent,
          where: describePlace({ place: call.place, hostId: call.host_id ?? null }),
          triggers: automation.triggers
            .map((trigger) => describeTrigger(trigger, context))
            .join(' or '),
        });
      },
    });
  }

  private runAutomation(): BotToolDefinition {
    return defineBotTool({
      name: 'automations_run',
      scope: 'automations:write',
      asks: true,
      description: promptText('routines/tools-automation-write.automations-run'),
      input: z.object({
        automation_id: z
          .uuid()
          .brand<'AutomationId'>()
          .describe(promptText('routines/tools-automation-write.automations-run-automation-id')),
      }),
      // A run of an automation at full permission is a card of its own under Ask and Auto.
      escalates: async (input, context) => {
        const automation = await this.sessionAutomation(input.automation_id, context).catch(
          () => null,
        );
        return automation !== null && atFullPermission(automation.target);
      },
      summarize: async (input, context) => {
        const automation = await this.sessionAutomation(input.automation_id, context);
        const full = atFullPermission(automation.target) ? ', at full permission' : '';
        return `Run automation "${automation.name}" now${full}`;
      },
      run: async (input, context) => {
        const automation = await this.sessionAutomation(input.automation_id, context);
        const runId = await this.commandBus.execute<RunAutomationCommand, AggregateID>(
          new RunAutomationCommand({
            scope: context.owner,
            automationId: input.automation_id,
            idempotencyKey: idempotencyKeyOf(context.turnId, input, context.approvalId),
          }),
        );
        return promptText('routines/tools-automation-write.automations-run-started', {
          name: automation.name,
          runId: String(runId),
        });
      },
    });
  }

  /** One of the workspace's session automations; a routine, or none, is refused by id. */
  private async sessionAutomation(automationId: AutomationId, context: BotToolCallContext) {
    const refusal = (cause?: unknown) =>
      new BotToolRefusal(
        promptText('routines/tools-automation-write.automations-run-not-one', { id: automationId }),
        { cause },
      );
    const detail = await this.queryBus
      .execute<FindAutomationQuery, AutomationDetail>(
        new FindAutomationQuery({ scope: context.owner, automationId }),
      )
      .catch((error: unknown) => {
        throw refusal(error);
      });
    if (detail.automation.target.kind !== 'session') throw refusal();
    return detail.automation;
  }

  /** The call as the create command's input, or the refusal that names what does not hold. */
  private async planned(
    call: CreateCall,
    context: BotToolCallContext,
  ): Promise<CreateAutomationDto> {
    const triggers = routineTriggers(await this.frozenTriggers(call, context), context.timeZone);
    if ('refusal' in triggers) throw new BotToolRefusal(triggers.refusal);
    const parsed = createAutomationSchema.safeParse(
      toCreateAutomationInput(call, triggers.triggers),
    );
    if (parsed.success) return parsed.data;
    const fields = parsed.error.issues.map((issue) => issue.path.join('.') || 'the call');
    throw new BotToolRefusal(
      promptText('routines/tools-automation-write.automations-create-invalid', {
        fields: [...new Set(fields)].join(', '),
      }),
    );
  }

  private frozenTriggers(call: CreateCall, context: BotToolCallContext) {
    return Promise.all(
      call.triggers.map(async (trigger) =>
        trigger.source === 'gmail'
          ? { ...trigger, account: (await this.accounts.one(context.owner, trigger.account)).id }
          : trigger,
      ),
    );
  }
}

/** Whether a session automation's agent runs at full permission. */
function atFullPermission(target: AutomationTarget): boolean {
  return target.kind === 'session' && target.revision.permission === 'full';
}
