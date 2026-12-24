import type {
  BotDocumentRevisionEntity,
  BotEntity,
  BotGroupEntity,
} from '@oppenheimer/frontend-consumer';
import { botGroupSections } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { composerTopOf } from '../bot-composer/lib/composer-top';
import {
  botEffort,
  botEngineValue,
  botModel,
  botProviderOptions,
  keyedProviderFor,
  providerOfMark,
} from '../lib/bot-engine';
import {
  firstBot,
  groupOrder,
  groupPosition,
  inGroupOrder,
  inOrder,
  sectionOrder,
  ungroupedDropIn,
} from '../lib/bot-groups';
import { revisionNote } from '../screens/bot-instructions/bot-documents/lib/revision-note';

/**
 * What the Employees sidebar draws from the bots and the groups, and the two
 * readings the chat and the revision history make of the API's rows.
 */

const bot = (id: string, groupId: string | null, position: number, name = id) =>
  ({ id, name, groupId, position }) as BotEntity;
const group = (id: string, position: number, name = id) =>
  ({ id, name, position }) as BotGroupEntity;

const ids = (sections: ReturnType<typeof botGroupSections>) =>
  sections.map((section) => [section.id, section.bots.map((row) => row.id)]);

describe('botGroupSections', () => {
  const groups = [group('research', 1), group('engineering', 0)];
  const bots = [
    bot('quota', 'engineering', 1, 'Quota Bot'),
    bot('release', 'engineering', 0, 'Release Bot'),
    bot('fresh', null, 0, 'New Bot'),
    bot('scholar', 'research', 0, 'Research Bot'),
  ];

  it('draws the groups in their order, each bot by position, and Ungrouped last', () => {
    expect(ids(botGroupSections(bots, groups, ''))).toEqual([
      ['engineering', ['release', 'quota']],
      ['research', ['scholar']],
      [null, ['fresh']],
    ]);
  });

  it('keeps an empty group, somewhere to move a bot, but no empty Ungrouped', () => {
    const sections = botGroupSections([bot('release', 'engineering', 0)], [...groups], '');
    expect(ids(sections)).toEqual([
      ['engineering', ['release']],
      ['research', []],
    ]);
  });

  it('keeps an empty Ungrouped while a drag is held, somewhere to drop a bot out of its group', () => {
    const grouped = [bot('release', 'engineering', 0)];
    expect(ids(botGroupSections(grouped, groups, '', { keepUngrouped: true }))).toEqual([
      ['engineering', ['release']],
      ['research', []],
      [null, []],
    ]);
  });

  it('draws a dropped bot in the section and place the drag put it, the others closing up', () => {
    const sections = botGroupSections(bots, groups, '');
    expect(sectionOrder(sections)).toEqual({
      engineering: ['release', 'quota'],
      research: ['scholar'],
      ungrouped: ['fresh'],
    });
    const dropped = inOrder(sections, {
      engineering: ['release'],
      research: ['quota', 'scholar'],
      ungrouped: ['fresh'],
    });
    expect(ids(dropped)).toEqual([
      ['engineering', ['release']],
      ['research', ['quota', 'scholar']],
      [null, ['fresh']],
    ]);
  });

  it('draws the sections in the order a group drag put them, Ungrouped among them', () => {
    const sections = botGroupSections(bots, groups, '');
    expect(groupOrder(sections)).toEqual(['engineering', 'research', 'ungrouped']);
    const dropped = inGroupOrder(sections, ['ungrouped', 'research', 'engineering']);
    expect(dropped.map((section) => section.id)).toEqual([null, 'research', 'engineering']);
  });

  it('draws Ungrouped above the group the reader dropped it on, and last once that group is gone', () => {
    const above = botGroupSections(bots, groups, '', { ungroupedBefore: 'research' });
    expect(above.map((section) => section.id)).toEqual(['engineering', null, 'research']);
    const gone = botGroupSections(bots, groups, '', { ungroupedBefore: 'deleted' });
    expect(gone.map((section) => section.id)).toEqual(['engineering', 'research', null]);
  });

  it('reads where a drop left Ungrouped, and a group’s place among the groups alone', () => {
    expect(ungroupedDropIn(['engineering', 'ungrouped', 'research'])).toEqual({
      kind: 'before',
      id: 'research',
    });
    expect(ungroupedDropIn(['engineering', 'research', 'ungrouped'])).toEqual({ kind: 'last' });
    // Ungrouped not drawn: the drop says nothing of its place, which stays as stored.
    expect(ungroupedDropIn(['engineering', 'research'])).toEqual({ kind: 'absent' });
    expect(groupPosition(['ungrouped', 'research', 'engineering'], 'engineering')).toBe(1);
  });

  it('leaves a hidden bot out of its group, but a search still finds it', () => {
    expect(ids(botGroupSections(bots, groups, '', { hidden: ['quota'] }))).toEqual([
      ['engineering', ['release']],
      ['research', ['scholar']],
      [null, ['fresh']],
    ]);
    expect(ids(botGroupSections(bots, groups, 'quota', { hidden: ['quota'] }))).toEqual([
      ['engineering', ['quota']],
    ]);
  });

  it('counts the hidden bots of a group, so one with all of them hidden is not called empty', () => {
    const sections = botGroupSections(bots, groups, '', { hidden: ['scholar', 'quota'] });
    expect(sections.map((section) => [section.id, section.hiddenCount])).toEqual([
      ['engineering', 1],
      ['research', 1],
      [null, 0],
    ]);
  });

  it('narrows to the bots whose name matches, whatever its case, and drops empty sections', () => {
    expect(ids(botGroupSections(bots, groups, '  RESEARCH '))).toEqual([['research', ['scholar']]]);
    expect(botGroupSections(bots, groups, 'nobody')).toEqual([]);
  });

  it('counts a bot whose group the groups read does not hold yet as Ungrouped', () => {
    expect(ids(botGroupSections([bot('moved', 'brand-new', 0)], [], ''))).toEqual([
      [null, ['moved']],
    ]);
  });
});

describe('botModel and botEffort', () => {
  it('names the provider’s default model for a bot that has not picked one', () => {
    expect(botModel('anthropic', null)).toBe('claude-opus-5-6');
    expect(botModel('glm', null)).toBe('glm-5.4');
    expect(botModel('anthropic', 'claude-haiku-4-5')).toBe('claude-haiku-4-5');
  });

  it('shows the bot’s level when its model offers it, the model’s default when not', () => {
    expect(botEffort('anthropic', 'claude-fable-5-1', 'low')?.value).toBe('low');
    expect(botEffort('anthropic', 'claude-fable-5-1', 'ultra')?.value).toBe('high');
  });

  // What breaks this: the chip says Low for a bot on Auto on GPT-6.2 Sol while
  // its turns run at medium, the bot floor.
  it('shows what a bot on Auto runs at: the floor above a low default, the model’s default otherwise', () => {
    expect(botEffort('chatgpt', 'gpt-6.2-sol', null)?.value).toBe('medium');
    expect(botEffort('anthropic', 'claude-fable-5-2', null)?.value).toBe('high');
  });

  it('draws no effort for a model that takes none', () => {
    expect(botEffort('anthropic', 'claude-haiku-4-5', 'medium')).toBeNull();
  });
});

describe('the model button', () => {
  it('maps a pick back to the provider whose group it is in', () => {
    expect(providerOfMark(botEngineValue('openai', null).agent)).toBe('openai');
    expect(providerOfMark(botEngineValue('glm', null).agent)).toBe('glm');
    expect(providerOfMark(botEngineValue('xai', null).agent)).toBe('xai');
    expect(providerOfMark('shell')).toBeUndefined();
    expect(botEngineValue('anthropic', null)).toEqual({
      agent: 'claude-code',
      model: 'claude-opus-5-6',
    });
  });
});

describe('revisionNote', () => {
  const t = ((key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key) as unknown as TFunction;
  const revision = (patch: Partial<BotDocumentRevisionEntity>) =>
    ({
      name: 'instructions',
      revision: 2,
      note: '',
      revertedFrom: null,
      ...patch,
    }) as BotDocumentRevisionEntity;

  it('prefers what the writer said', () => {
    expect(revisionNote(revision({ note: 'Tone down' }), t)).toBe('Tone down');
  });

  it('says a revert restored which revision, revision 1 is the creation, any other an edit', () => {
    expect(revisionNote(revision({ revertedFrom: 1, revision: 4 }), t)).toBe(
      'bots.settings.instructions.reverted:{"revision":1}',
    );
    expect(revisionNote(revision({ revision: 1 }), t)).toBe('bots.settings.instructions.created');
    expect(revisionNote(revision({}), t)).toBe(
      'bots.settings.instructions.edited:{"file":"INSTRUCTIONS.md"}',
    );
  });
});

describe('botProviderOptions', () => {
  const groups = (options: ReturnType<typeof botProviderOptions>) =>
    options.map((option) => providerOfMark(option.id));

  it('offers only the providers the workspace has set up, in catalog order', () => {
    expect(groups(botProviderOptions(['openai', 'anthropic'], 'anthropic'))).toEqual([
      'anthropic',
      'openai',
    ]);
  });

  it('never offers a provider with no key beside one that has', () => {
    expect(groups(botProviderOptions(['openai'], 'anthropic'))).toEqual(['openai']);
  });

  it("keeps the bot's own provider when none has a key, so its model still shows", () => {
    expect(groups(botProviderOptions([], 'anthropic'))).toEqual(['anthropic']);
  });
});

describe('keyedProviderFor', () => {
  it('moves a bot with no key to the first provider, in preference order, that has one', () => {
    expect(keyedProviderFor(['openai', 'glm'], 'anthropic')).toBe('openai');
    expect(keyedProviderFor(['glm', 'chatgpt'], 'anthropic')).toBe('chatgpt');
  });

  it('leaves a bot whose provider has a key, or when no provider has one', () => {
    expect(keyedProviderFor(['anthropic', 'openai'], 'anthropic')).toBeUndefined();
    expect(keyedProviderFor([], 'anthropic')).toBeUndefined();
  });
});

describe('firstBot', () => {
  it('is the bot the sidebar draws first: the first group by position, then Ungrouped', () => {
    const groups = [group('later', 1), group('first', 0)];
    const bots = [bot('loose', null, 0), bot('b', 'first', 1), bot('a', 'first', 0)];
    expect(firstBot(bots, groups, [])?.id).toBe('a');
    expect(firstBot([bot('loose', null, 0)], groups, [])?.id).toBe('loose');
    expect(firstBot(bots, groups, [], 'first')?.id).toBe('loose');
  });

  it('is the top pinned bot when one is pinned, since Pinned is drawn above the groups', () => {
    const groups = [group('first', 0)];
    const bots = [bot('a', 'first', 0), bot('b', 'first', 1)];
    expect(firstBot(bots, groups, ['gone', 'b'])?.id).toBe('b');
  });

  it('is undefined for a workspace with no bots, which keeps the greeting', () => {
    expect(firstBot([], [group('g', 0)], [])).toBeUndefined();
  });
});

describe('composerTopOf', () => {
  it('puts one thing on the composer’s top edge: the queue, else the missing key, else a command that cannot be sent, else the goal, else the loop', () => {
    const none = { waiting: 0, noKey: false, command: false, goal: false, loop: false };
    expect(composerTopOf({ ...none, waiting: 2, noKey: true, goal: true })).toBe('queue');
    expect(composerTopOf({ ...none, noKey: true, command: true, goal: true })).toBe('noKey');
    expect(composerTopOf({ ...none, command: true, goal: true })).toBe('command');
    expect(composerTopOf({ ...none, goal: true, loop: true })).toBe('goal');
    expect(composerTopOf({ ...none, loop: true })).toBe('loop');
    expect(composerTopOf(none)).toBeNull();
  });
});
