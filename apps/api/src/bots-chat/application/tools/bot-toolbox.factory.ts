import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { BotEngineTool } from '@oppenheimer/backend-agents';
import { loggedError } from '@oppenheimer/backend-core';
import {
  BOT_ATTENDED_ORIGINS,
  type BotPermission,
  type BotTurnLane,
  type BotTurnOrigin,
  expandScopes,
  type Scope,
} from '@oppenheimer/shared';
import { waitingForApproval } from '../../domain/approvals/bot-approval.policy';
import { ownerLacksPermission } from '../../domain/approvals/bot-owner-permission.policy';
import {
  type BotPermissions,
  toolDecision,
} from '../../domain/approvals/bot-tool-permission.policy';
import { BOT_BUILT_IN_SKILLS } from '../../domain/skills/bot-skill.policy';
import {
  BotSkillNudge,
  carrySkillNudge,
  opensWithSkill,
} from '../../domain/skills/bot-skill-learning.policy';
import type { BotPromptTool } from '../../domain/tools/bot-prompt.policy';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import { currentToolCall } from '../../domain/tools/bot-tool-names.policy';
import { offeredWhereTurnRuns } from '../../domain/turns/bot-turn-runtime.policy';
import { BotTelegramToolsFactory } from '../channels/bot-telegram-tools.factory';
import { BotWhatsappGrantToolsFactory } from '../channels/bot-whatsapp-grant-tools.factory';
import { BotWhatsappToolsFactory } from '../channels/bot-whatsapp-tools.factory';
import { BotAutomationToolsFactory } from '../follow-ups/bot-automation-tools.factory';
import { BotAutomationWriteToolsFactory } from '../follow-ups/bot-automation-write-tools.factory';
import { BotCheckBackToolsFactory } from '../follow-ups/bot-check-back-tools.factory';
import { BotGoalToolsFactory } from '../follow-ups/bot-goal-tools.factory';
import { BotLoopToolsFactory } from '../follow-ups/bot-loop-tools.factory';
import { BotRoutineToolsFactory } from '../follow-ups/bot-routine-tools.factory';
import { BotGithubToolsFactory } from '../github/bot-github-tools.factory';
import { BotIssueToolsFactory } from '../github/bot-issue-tools.factory';
import { BotPullRequestToolsFactory } from '../github/bot-pull-request-tools.factory';
import { BotPullRequestWatchToolsFactory } from '../github/bot-pull-request-watch-tools.factory';
import { BotBrowserToolsFactory } from '../hosts/bot-browser-tools.factory';
import { BotComputerToolsFactory } from '../hosts/bot-computer-tools.factory';
import { BotHostCommandToolsFactory } from '../hosts/bot-host-command-tools.factory';
import { BotHostSettingsToolsFactory } from '../hosts/bot-host-settings-tools.factory';
import { BotHostToolsFactory } from '../hosts/bot-host-tools.factory';
import { BotMailOrganizeToolsFactory } from '../mail/bot-mail-organize-tools.factory';
import { BotMailToolsFactory } from '../mail/bot-mail-tools.factory';
import { BotMailWriteToolsFactory } from '../mail/bot-mail-write-tools.factory';
import { BotArtifactToolsFactory } from '../messages/bot-artifact-tools.factory';
import { BotEffectToolsFactory } from '../messages/bot-effect-tools.factory';
import { BotImageToolsFactory } from '../messages/bot-image-tools.factory';
import { BotVisualToolsFactory } from '../messages/bot-visual-tools.factory';
import { BotNoticeToolsFactory } from '../notices/bot-notice-tools.factory';
import { BotPeerToolsFactory } from '../peers/bot-bots-tools.factory';
import { BotPlanToolsFactory } from '../projects/bot-plan-tools.factory';
import { BotPlanWatchToolsFactory } from '../projects/bot-plan-watch-tools.factory';
import { BotProjectToolsFactory } from '../projects/bot-project-tools.factory';
import { BotFormToolsFactory } from '../questions/bot-form-tools.factory';
import { BotQuestionToolsFactory } from '../questions/bot-question-tools.factory';
import { BotSessionFileToolsFactory } from '../sessions/bot-session-file-tools.factory';
import { BotSessionToolsFactory } from '../sessions/bot-session-tools.factory';
import { BotTerminalToolsFactory } from '../sessions/bot-terminal-tools.factory';
import { BotSkillToolsFactory } from '../skills/bot-skill-tools.factory';
import { BotWatchToolsFactory } from '../subscriptions/bot-watch-tools.factory';
import { BotSubagentToolsFactory } from '../turns/bot-subagent-tools.factory';
import { BotProductToolsFactory } from '../web/bot-product-tools.factory';
import { BotWebToolsFactory } from '../web/bot-web-tools.factory';
import { BotGuideToolsFactory } from './bot-guide-tools.factory';
import { BotSelfToolsFactory } from './bot-self-tools.factory';
import {
  type ApprovedCallContext,
  type BotFixRequester,
  type BotToolArea,
  type BotToolContext,
  type BotToolDefinition,
  type BotToolFix,
  type BotToolResult,
  inChannel,
  ownersOwnTurn,
  raisedCard,
} from './bot-tool.factory';
import { BotToolAreaRegistry } from './bot-tool-area.registry';
import type { BotToolCatalog } from './bot-tool-catalog.port';

/**
 * Every tool a bot's turn is offered, area by area. A tool
 * is offered only here: the prompt's list of what the bot can do is read
 * from the same definitions, so the two never disagree.
 */
@Injectable()
export class BotToolboxFactory implements BotToolCatalog, OnApplicationBootstrap {
  private readonly logger = new Logger(BotToolboxFactory.name);
  private readonly readAreas: () => readonly BotToolArea[];

  constructor(
    self: BotSelfToolsFactory,
    skills: BotSkillToolsFactory,
    guide: BotGuideToolsFactory,
    hosts: BotHostToolsFactory,
    sessions: BotSessionToolsFactory,
    hostCommands: BotHostCommandToolsFactory,
    hostSettings: BotHostSettingsToolsFactory,
    terminals: BotTerminalToolsFactory,
    computers: BotComputerToolsFactory,
    browsers: BotBrowserToolsFactory,
    sessionFiles: BotSessionFileToolsFactory,
    watches: BotWatchToolsFactory,
    plan: BotPlanToolsFactory,
    projects: BotProjectToolsFactory,
    github: BotGithubToolsFactory,
    pullRequests: BotPullRequestToolsFactory,
    pullRequestWatches: BotPullRequestWatchToolsFactory,
    issues: BotIssueToolsFactory,
    automations: BotAutomationToolsFactory,
    automationWrites: BotAutomationWriteToolsFactory,
    routines: BotRoutineToolsFactory,
    mail: BotMailToolsFactory,
    mailWrites: BotMailWriteToolsFactory,
    mailOrganizing: BotMailOrganizeToolsFactory,
    whatsapp: BotWhatsappToolsFactory,
    whatsappGrants: BotWhatsappGrantToolsFactory,
    telegram: BotTelegramToolsFactory,
    peers: BotPeerToolsFactory,
    web: BotWebToolsFactory,
    products: BotProductToolsFactory,
    visuals: BotVisualToolsFactory,
    subagents: BotSubagentToolsFactory,
    goals: BotGoalToolsFactory,
    loops: BotLoopToolsFactory,
    questions: BotQuestionToolsFactory,
    forms: BotFormToolsFactory,
    notices: BotNoticeToolsFactory,
    planWatches: BotPlanWatchToolsFactory,
    checkBacks: BotCheckBackToolsFactory,
    images: BotImageToolsFactory,
    artifacts: BotArtifactToolsFactory,
    effects: BotEffectToolsFactory,
    contributed: BotToolAreaRegistry,
  ) {
    // Read after boot: a submodule contributes its areas once this module is built.
    this.readAreas = () => [
      self,
      skills,
      guide,
      goals,
      loops,
      checkBacks,
      questions,
      forms,
      notices,
      hosts,
      sessions,
      hostCommands,
      hostSettings,
      terminals,
      computers,
      browsers,
      sessionFiles,
      watches,
      plan,
      planWatches,
      projects,
      github,
      pullRequests,
      pullRequestWatches,
      issues,
      automations,
      automationWrites,
      routines,
      mail,
      mailWrites,
      mailOrganizing,
      whatsapp,
      whatsappGrants,
      telegram,
      peers,
      web,
      contributed.get('weather'),
      contributed.get('places'),
      products,
      visuals,
      effects,
      artifacts,
      images,
      subagents,
    ];
  }

  /** Fails the start when a contributed area is missing, rather than a bot's first turn. */
  onApplicationBootstrap(): void {
    this.readAreas();
  }

  private get areas(): readonly BotToolArea[] {
    return this.readAreas();
  }

  /**
   * The tools a turn is offered, as the prompt names them. `granted` is the
   * scopes of the credential the turn was sent with: null for a browser
   * session (every tool), or a token's scopes (only the tools they cover).
   */
  catalog(granted: readonly Scope[] | null, standing: BotStanding): BotPromptTool[] {
    const groups = new Map(
      this.areas.flatMap((area) => area.definitions().map((tool) => [tool.name, area.group])),
    );
    return this.offered(granted, standing).map(({ name, description }) => ({
      name,
      description,
      group: groups.get(name),
    }));
  }

  /**
   * The same tools, bound to one turn. `held` reads what the owner's roles
   * let them do now (`BotOwnerPermissionsResolver`), at every call, so a role
   * removed mid-turn stops the next call: a tool outside it stays offered,
   * and its call is refused before it runs or raises a card, in words the
   * bot passes on. A turn a person waits on that is offered `save_skill`
   * is reminded once to save its work as a skill after enough calls
   * (`BotSkillNudge`).
   */
  tools(
    context: BotToolContext,
    granted: readonly Scope[] | null,
    held: HeldScopes,
  ): BotEngineTool[] {
    const standing = standingOf(context);
    const offered = this.offered(granted, standing);
    const names = new Set(offered.map((definition) => definition.name));
    const requestFix: BotFixRequester = (fix) =>
      this.requestFix(fix, { ...context, credentialScopes: granted }, held, names);
    const tools = this.bind(offered, { ...context, requestFix }, held);
    if (!offered.some((definition) => definition.name === 'save_skill')) return tools;
    const nudge = new BotSkillNudge({
      openedWithSkill: opensWithSkill(context.ranCommand),
      attended: standing.origin === undefined || isAttended(standing.origin),
    });
    return nudging(tools, nudge);
  }

  /**
   * What a `delegate` child is offered: the same tools
   * as its turn, behind the same scopes and the same owner's roles, keeping
   * only those that read. None asks and none is `delegate`, so a child can
   * neither raise a card nor start a child of its own.
   */
  readOnlyTools(
    context: BotToolContext,
    granted: readonly Scope[] | null,
    held: HeldScopes,
  ): BotEngineTool[] {
    // Only what runs without asking: a child cannot raise a card.
    const standing = standingOf(context);
    const reading = this.offered(granted, standing).filter(
      (definition) =>
        definition.readOnly &&
        toolDecision(standing.permissions, definition.traits, standing.preset) === 'allow',
    );
    return this.bind(reading, { ...context, subagents: undefined, requestFix: undefined }, held);
  }

  /**
   * Asks the owner, on a card, for the fix a refused call named, and answers
   * what the model reads of it. Null, with no card, leaves the refusal's own
   * words to stand:
   *
   * - the turn could make the fix itself with no card (`offered`, under Full
   *   access): the bot does it on the person's word, as the refusal says;
   * - the owner turned the fix's tool Off, or their roles do not cover it;
   * - the turn was sent with a token: a change kept to the owner's own turns
   *   would not run for it (`runApproved`);
   * - the card could not be raised.
   */
  async requestFix(
    fix: BotToolFix,
    context: BotToolContext,
    held: HeldScopes,
    offered: ReadonlySet<string> = new Set(),
  ): Promise<string | null> {
    const definition = this.definitions(null).find((candidate) => candidate.name === fix.tool);
    if (!definition || context.credentialScopes !== null) return null;
    const decision = toolDecision(context.permissions, definition.traits, context.permission);
    if (decision === 'off') return null;
    if (decision === 'allow' && offered.has(definition.name)) return null;
    try {
      if (await refusalFor(definition, held)) return null;
      const card = await definition.ask(fix.input, context, fix.why);
      return card.status === 'requested'
        ? promptText(
            // The report of a yes runs in the console's chat, which never saw a channel's request.
            inChannel(context)
              ? 'core/tools-approval.asked-for-fix-in-channel'
              : 'core/tools-approval.asked-for-fix',
            { summary: card.summary },
          )
        : waitingForApproval(card.summary);
    } catch (error) {
      this.logger.warn({
        message: 'No card could be raised for a fix',
        botId: context.botId,
        tool: fix.tool,
        error: loggedError(error),
      });
      return null;
    }
  }

  private bind(
    definitions: readonly BotToolDefinition[],
    context: BotToolContext,
    held: HeldScopes,
  ): BotEngineTool[] {
    const loaded = alwaysLoaded(this.areas);
    return definitions.map((definition) => {
      const tool = definition.bind(context);
      // The permission comes before asking: a refused tool raises no card.
      return {
        ...tool,
        deferrable: !loaded.has(definition.name),
        run: async (input, options) =>
          (await refusalFor(definition, held)) ?? tool.run(input, options),
      };
    });
  }

  /**
   * Carries out what the owner approved: the stored input,
   * validated when the card was raised, straight to the tool's run. Only if
   * `granted` (what the asking turn's and the deciding credential's scopes
   * both cover; null for none narrower than the owner) covers the tool's
   * scope, and the owner's roles still do (`held`, read when it runs, so a
   * role removed while the card waited stops it); otherwise nothing runs. A
   * tool gone since is a failed run, and so is one kept to the owner's own
   * turns (`ownerOnlyOn`) when a token sent or approved the call.
   */
  async runApproved(
    context: ApprovedCallContext,
    granted: readonly Scope[] | null,
    held: HeldScopes,
    call: { tool: string; input: Record<string, unknown> },
    signal: AbortSignal,
    standing: BotStanding,
  ): Promise<BotToolResult> {
    // A card raised under a tool's old name runs as the tool that does its work now.
    const current = currentToolCall(call);
    const definition = this.definitions(null).find((candidate) => candidate.name === current.tool);
    if (!definition)
      return {
        content: promptText('core/tools-toolbox.run-approved-content-run-longer-tool', {
          tool: current.tool,
        }),
        isError: true,
      };
    // Where the call stands: the tool's, or the place's for a tool kept apart per place.
    const traits = definition.traitsFor(current.input);
    if (!traits) {
      return {
        content: promptText('core/tools-toolbox.no-place', { tool: current.tool }),
        isError: true,
      };
    }
    // Turned Off while the card waited: the owner's latest word stands.
    if (toolDecision(standing.permissions, traits, standing.preset) === 'off') {
      return {
        content: promptText('core/tools-toolbox.run-approved-content-run-turned-off', {
          tool: traits.name,
        }),
        isError: true,
      };
    }
    if (granted !== null && !expandScopes(granted).has(definition.scope)) {
      return {
        content: promptText('core/tools-toolbox.approved-not-covered-by-credential', {
          scope: definition.scope,
        }),
        isError: true,
      };
    }
    // Kept to the owner's own turns, so a token's yes does not reach it either.
    if (granted !== null && definition.ownerOnlyOn !== null) {
      return {
        content: promptText('core/tools-toolbox.approved-not-by-owner', { tool: definition.name }),
        isError: true,
      };
    }
    return (
      (await refusalFor(definition, held)) ?? definition.runApproved(current.input, context, signal)
    );
  }

  /**
   * Every tool, as Settings → Permissions lists it: the group it is listed
   * under beside each definition, whatever the bot's settings say. A tool
   * kept apart per place is one row per place (`definition.permissions`).
   */
  listed(): { group: BotToolArea['group']; definition: BotToolDefinition }[] {
    return this.areas.flatMap((area) =>
      area.definitions().map((definition) => ({ group: area.group, definition })),
    );
  }

  allowable(): ReadonlySet<string> {
    return new Set(
      this.listed().flatMap(({ definition }) =>
        definition.traits.perCallOnly ? [] : [definition.name],
      ),
    );
  }

  /** The tools a turn may be offered: its credential's, less the ones the owner turned Off. */
  private offered(granted: readonly Scope[] | null, standing: BotStanding): BotToolDefinition[] {
    const { origin } = standing;
    return this.definitions(granted).filter(
      (definition) =>
        // A tool kept apart per place stays offered while any place is on.
        definition.permissions.some(
          (traits) => toolDecision(standing.permissions, traits, standing.preset) !== 'off',
        ) &&
        !(origin && definition.notOn.includes(origin)) &&
        ownersOwnTurn(definition, { ...standing, credentialScopes: granted }) &&
        !(origin && definition.attendedOnly && !isAttended(origin)) &&
        offeredWhereTurnRuns(definition.name, standing.onHost === true),
    );
  }

  private definitions(granted: readonly Scope[] | null): BotToolDefinition[] {
    const all = this.areas.flatMap((area) => area.definitions());
    if (granted === null) return all;
    const covered = expandScopes(granted);
    return all.filter((definition) => covered.has(definition.scope));
  }
}

/**
 * The turn's tools, each call counted toward the skill reminder: the one result
 * it is due on carries it after its words, and the chat takes it back off
 * (`withoutSkillNudge`). Every result of such a turn has the reminder's tag
 * neutralised, so only Oppenheimer's own line can carry it (`carrySkillNudge`).
 * One count for the turn's own tools only: a `delegate` child's are bound apart
 * (`readOnlyTools`) and never reminded.
 */
function nudging(tools: readonly BotEngineTool[], nudge: BotSkillNudge): BotEngineTool[] {
  return tools.map((tool) => ({
    ...tool,
    run: async (input, options) => {
      const result = await tool.run(input, options);
      const due = nudge.finished(tool.name, { asked: raisedCard(result) });
      return { ...result, content: carrySkillNudge(result.content, due) };
    },
  }));
}

/**
 * The tools never left waiting behind the tool search: the
 * bot's own (memory, skills, questions, notices), which it reaches for
 * unprompted, and every tool a built-in skill's steps call. An eval found a
 * bot that read `watch-inbox` and skipped its first step, the check with
 * `update_routine`, when that tool was deferred, then offered a watch that
 * already ran. Any other tool is a capability's and may wait.
 */
export function alwaysLoaded(areas: readonly BotToolArea[]): ReadonlySet<string> {
  return new Set([
    ...areas
      .filter((area) => area.group === 'self')
      .flatMap((area) => area.definitions().map((definition) => definition.name)),
    ...BOT_BUILT_IN_SKILLS.flatMap((skill) => skill.needsTools),
  ]);
}

/** Where a bot's tools stand: its preset and what its owner set. */
export interface BotStanding {
  preset: BotPermission;
  permissions: BotPermissions;
  /** Why the turn exists, for the tools offered only to some turns (`notOn`, `ownerOnlyOn`, `attendedOnly`). */
  origin?: BotTurnOrigin;
  /** Whose words the turn answers; `ownerOnlyOn` tools are offered only in the owner's. */
  lane?: BotTurnLane;
  /** The turn runs on the bot's home host (`offeredWhereTurnRuns`). */
  onHost?: boolean;
}

function standingOf(context: BotToolContext): BotStanding {
  return {
    preset: context.permission,
    permissions: context.permissions,
    origin: context.origin,
    lane: context.lane,
    onHost: context.onHost,
  };
}

/** Whether a person is waiting on a turn of this origin (`BOT_ATTENDED_ORIGINS`). */
function isAttended(origin: BotTurnOrigin): boolean {
  return (BOT_ATTENDED_ORIGINS as readonly BotTurnOrigin[]).includes(origin);
}

/** Reads the owner's scopes as their roles stand at the moment of the call. */
export type HeldScopes = () => Promise<ReadonlySet<Scope>>;

/**
 * The one gate between a tool and its owner's roles, for a live call and an
 * approved one alike, read when the call is made: the refusal when the
 * owner lacks the tool's scope, else nothing and the tool's own run path
 * decides.
 */
async function refusalFor(
  definition: BotToolDefinition,
  held: HeldScopes,
): Promise<{ content: string; isError: true } | null> {
  if ((await held()).has(definition.scope)) return null;
  return { content: ownerLacksPermission(definition.name, definition.scope), isError: true };
}
