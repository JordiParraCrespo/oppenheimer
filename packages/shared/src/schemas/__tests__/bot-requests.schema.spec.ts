import { describe, expect, it } from 'vitest';
import { BOT_HOME_PATH_MAX_CHARS } from '../../protocol/bot-turn.js';
import {
  answerBotQuestionSchema,
  BOT_APPROVAL_NOTE_MAX,
  BOT_DESCRIPTION_MAX,
  BOT_DOCUMENT_MAX,
  BOT_FORM_TEXTAREA_MAX,
  BOT_GROUP_NAME_MAX,
  BOT_MESSAGE_IMAGES_MAX,
  BOT_MESSAGE_MAX,
  BOT_NAME_MAX,
  BOT_PERMISSION_RULE_MAX,
  BOT_PROVIDER_KEY_MAX,
  BOT_QUESTION_ANSWER_MAX,
  BOT_QUESTION_OPTIONS_MAX,
  BOT_QUESTIONS_MAX,
  BOT_REACTION_MAX,
  BOT_REVISION_NOTE_MAX,
  BOT_ROUTINE_NAME_MAX,
  BOT_ROUTINE_PROMPT_MAX,
  BOT_SECTIONS,
  CHATGPT_LOGIN_FLOW_MAX,
  createBotGroupSchema,
  createBotPermissionRuleSchema,
  createBotSchema,
  decideBotApprovalSchema,
  dismissBotFormSchema,
  dismissBotQuestionSchema,
  PERSON_ABOUT_MAX,
  pollChatgptLoginSchema,
  putModelProviderCredentialSchema,
  reactToBotMessageSchema,
  sendBotMessageSchema,
  submitBotFormSchema,
  updateBotDocumentSchema,
  updateBotGroupSchema,
  updateBotMemoryFactSchema,
  updateBotRoutineSchema,
  updateBotSchema,
  updatePersonAboutSchema,
} from '../bot.schema.js';
import { findBotComputerFileQuerySchema } from '../bot-computer.schema.js';
import { MODEL_ID_MAX } from '../primitives.js';
import {
  heldAt,
  letters,
  limitsHeldBy,
  listOf,
  refusedAt,
  uuidAt,
} from './refused-at.spec-support.js';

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

describe('what is sent about a bot', () => {
  const bot = (over: number) => ({
    name: letters(BOT_NAME_MAX + over),
    description: letters(BOT_DESCRIPTION_MAX + over),
    model: letters(MODEL_ID_MAX + over),
    position: 10_000 + over,
  });
  const group = (over: number) => ({
    name: letters(BOT_GROUP_NAME_MAX + over),
    position: 10_000 + over,
  });
  const note = (over: number) => ({
    decision: 'deny',
    note: letters(BOT_APPROVAL_NOTE_MAX + over),
  });
  const answers = (over: number) => ({
    answers: [
      {
        picks: listOf(BOT_QUESTION_OPTIONS_MAX + over, () => 0),
        other: letters(BOT_QUESTION_ANSWER_MAX + over),
      },
      { picks: [BOT_QUESTION_OPTIONS_MAX - 1 + over] },
      ...listOf(BOT_QUESTIONS_MAX - 2 + over, () => ({ picks: [] })),
    ],
  });

  it.each([
    ['a new bot', createBotSchema, bot, ['name', 'description']],
    ['a bot', updateBotSchema, bot, ['name', 'description', 'position', 'model']],
    ['a new group', createBotGroupSchema, group, ['name']],
    ['a group', updateBotGroupSchema, group, ['name', 'position']],
    [
      'a document',
      updateBotDocumentSchema,
      (over: number) => ({
        content: letters(BOT_DOCUMENT_MAX + over),
        baseRevision: 1,
        note: letters(BOT_REVISION_NOTE_MAX + over),
      }),
      ['content', 'note'],
    ],
    [
      'a message',
      sendBotMessageSchema,
      (over: number) => ({
        content: letters(BOT_MESSAGE_MAX + over),
        attachmentIds: listOf(BOT_MESSAGE_IMAGES_MAX + over, uuidAt),
      }),
      ['content', 'attachmentIds'],
    ],
    [
      'a routine',
      updateBotRoutineSchema,
      (over: number) => ({
        name: letters(BOT_ROUTINE_NAME_MAX + over),
        prompt: letters(BOT_ROUTINE_PROMPT_MAX + over),
      }),
      ['name', 'prompt'],
    ],
    [
      'the answers to its questions',
      answerBotQuestionSchema,
      answers,
      ['answers.0.picks', 'answers.0.other', 'answers.1.picks.0', 'answers'],
    ],
    ['a question dismissed', dismissBotQuestionSchema, note, ['note']],
    [
      'a form',
      submitBotFormSchema,
      (over: number) => ({ values: { notes: letters(BOT_FORM_TEXTAREA_MAX + over) } }),
      ['values.notes'],
    ],
    ['a form dismissed', dismissBotFormSchema, note, ['note']],
    ['a decision', decideBotApprovalSchema, note, ['note']],
    [
      'a rule',
      createBotPermissionRuleSchema,
      (over: number) => ({ effect: 'ask', text: letters(BOT_PERMISSION_RULE_MAX + over) }),
      ['text'],
    ],
    [
      'what a person says of themselves',
      updatePersonAboutSchema,
      (over: number) => ({ about: letters(PERSON_ABOUT_MAX + over) }),
      ['about'],
    ],
    [
      'the path of a file of its home',
      findBotComputerFileQuerySchema,
      (over: number) => ({ path: letters(BOT_HOME_PATH_MAX_CHARS + over) }),
      ['path'],
    ],
    [
      'a provider’s key',
      putModelProviderCredentialSchema,
      (over: number) => ({ apiKey: letters(BOT_PROVIDER_KEY_MAX + over) }),
      ['apiKey'],
    ],
    [
      'a ChatGPT sign-in',
      pollChatgptLoginSchema,
      (over: number) => ({ flowId: letters(CHATGPT_LOGIN_FLOW_MAX + over) }),
      ['flowId'],
    ],
  ])('holds %s to its limits', (_, schema, holding, fields) => {
    expect(limitsHeldBy(schema, holding)).toEqual(heldAt(...fields));
  });
});
