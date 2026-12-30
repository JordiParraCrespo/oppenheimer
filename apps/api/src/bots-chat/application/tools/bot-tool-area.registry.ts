import { Injectable } from '@nestjs/common';
import type { BotToolArea } from './bot-tool.factory';

/**
 * The areas of tools that a submodule contributes, by the name the toolbox
 * lists them under. The toolbox decides where each stands, because the prompt
 * lists the tools in that order.
 */
export const BOT_CONTRIBUTED_AREAS = [
  'notices',
  'hosts',
  'sessions',
  'hostCommands',
  'hostSettings',
  'terminals',
  'computers',
  'browsers',
  'sessionFiles',
  'watches',
  'plan',
  'planWatches',
  'projects',
  'github',
  'pullRequests',
  'pullRequestWatches',
  'issues',
  'mail',
  'mailWrites',
  'mailOrganizing',
  'web',
  'weather',
  'places',
  'products',
] as const;
export type BotContributedArea = (typeof BOT_CONTRIBUTED_AREAS)[number];

/**
 * The tool areas other modules contributed at boot, through
 * {@link BotsChatModule.contributeTools}. A submodule depends on this module,
 * so this module cannot inject its tools.
 */
@Injectable()
export class BotToolAreaRegistry {
  private readonly areas = new Map<BotContributedArea, BotToolArea>();

  register(name: BotContributedArea, area: BotToolArea): void {
    // allow(plain-error): two modules wired to one name stop the start, before any client
    if (this.areas.has(name)) throw new Error(`Two modules contribute the bot tools "${name}".`);
    this.areas.set(name, area);
  }

  /** Throws for an area nobody contributed: a bot must not lose its tools without a word. */
  get(name: BotContributedArea): BotToolArea {
    const area = this.areas.get(name);
    // allow(plain-error): a module left out of app.module.ts stops the start, before any client
    if (!area) throw new Error(`No module contributes the bot tools "${name}".`);
    return area;
  }
}
