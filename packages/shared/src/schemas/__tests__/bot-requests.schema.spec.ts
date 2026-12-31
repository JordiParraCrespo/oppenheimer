import { describe, expect, it } from 'vitest';
import {
  BOT_REACTION_MAX,
  BOT_SECTIONS,
  reactToBotMessageSchema,
  sendBotMessageSchema,
  updateBotMemoryFactSchema,
  updateBotRoutineSchema,
  updateBotSchema,
} from '../bot.schema.js';
import { refusedAt } from './refused-at.spec-support.js';

const IMAGE = '5b0f7a56-0b9e-4a52-9d0c-1f6f5a2f3c11';

describe('sendBotMessageSchema', () => {
  it('takes words, images or both, and never neither', () => {
    expect(refusedAt(sendBotMessageSchema, { content: 'Hi' })).toEqual([]);
    expect(refusedAt(sendBotMessageSchema, { attachmentIds: [IMAGE] })).toEqual([]);
    expect(refusedAt(sendBotMessageSchema, { content: 'Hi', attachmentIds: [IMAGE] })).toEqual([]);
    expect(refusedAt(sendBotMessageSchema, {})).toEqual(['content']);
    // What breaks this: measuring the words before they are trimmed.
    expect(refusedAt(sendBotMessageSchema, { content: ' \n ' })).toEqual(['content']);
  });

  it('refuses one image sent twice', () => {
    expect(refusedAt(sendBotMessageSchema, { attachmentIds: [IMAGE, IMAGE] })).toEqual([
      'attachmentIds',
    ]);
  });

  it('refuses a time zone no calendar knows', () => {
    expect(refusedAt(sendBotMessageSchema, { content: 'Hi', timeZone: 'Europe/Madrid' })).toEqual(
      [],
    );
    expect(refusedAt(sendBotMessageSchema, { content: 'Hi', timeZone: 'Mars/Olympus' })).toEqual([
      'timeZone',
    ]);
  });
});

describe('a change to what a bot keeps', () => {
  it.each([{ content: 'Likes tea' }, { tier: 'profile' }, { scope: 'person' }])(
    'to a fact takes %j alone',
    (change) => {
      expect(refusedAt(updateBotMemoryFactSchema, change)).toEqual([]);
    },
  );

  it.each([{ enabled: false }, { name: 'Morning' }, { prompt: 'Read the news' }])(
    'to a routine takes %j alone',
    (change) => {
      expect(refusedAt(updateBotRoutineSchema, change)).toEqual([]);
    },
  );

  it('names something to change', () => {
    expect(refusedAt(updateBotMemoryFactSchema, {})).toEqual(['']);
    expect(refusedAt(updateBotRoutineSchema, {})).toEqual(['enabled']);
  });

  it('names each section it shows in once', () => {
    const [section] = BOT_SECTIONS;
    expect(refusedAt(updateBotSchema, { sections: [section] })).toEqual([]);
    expect(refusedAt(updateBotSchema, { sections: [section, section] })).toEqual(['sections']);
  });
});

describe('reactToBotMessageSchema', () => {
  it.each(['👍', '👍🏽', '👨‍👩‍👧‍👦', '🇪🇸', '1️⃣', null])('takes %j', (emoji) => {
    expect(refusedAt(reactToBotMessageSchema, { emoji })).toEqual([]);
  });

  it.each(['', 'ok', '👍👍', '👍 ', `👍${'‍👍'.repeat(BOT_REACTION_MAX)}`])(
    'refuses %j',
    (emoji) => {
      expect(refusedAt(reactToBotMessageSchema, { emoji })).toEqual(['emoji']);
    },
  );
});
