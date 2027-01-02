/**
 * When a turn's skills are reviewed, and what of the reviewer's answer is
 * written. What breaks this: a model call paid after every short turn, or
 * none after the turn the person corrected a skill's work in; a review that
 * redoes what the turn already saved; an answer with prose before its JSON
 * dropped; and, whatever the answer says, a person's skill or Oppenheimer's
 * changed, a name already taken saved over, or a secret written into a
 * skill. Whether the model answers the right change is the eval's
 * (`scripts/evals/bot-skill-review`).
 */
import { Duration, Time } from '@oppenheimer/backend-core';
import { BOT_SKILL_NUDGE_AFTER_STEPS } from '../domain/skills/bot-skill-learning.policy';
import {
  BOT_SKILL_REVIEW_INTERVAL_MS,
  composeSkillReviewRequest,
  readSkillReview,
  reviewTranscript,
  type SkillReviewMessage,
  type SkillReviewSkill,
  shouldReviewSkills,
  skillReviewChange,
  skillsUsed,
} from '../domain/skills/bot-skill-review.policy';

const at = new Date('2026-12-19T10:00:00Z');

function message(
  turnId: string,
  role: SkillReviewMessage['role'],
  content: string,
  steps: string[] = [],
  input: unknown = {},
): SkillReviewMessage {
  return {
    role,
    turnId,
    content,
    steps: steps.map((name) => ({ name, input, isError: false })),
    createdAt: at,
  };
}

const calls = (count: number) => Array.from({ length: count }, () => 'run_host_command');

const own: SkillReviewSkill = {
  name: 'deploy-staging',
  description: 'Deploy to staging.',
  body: '1. Pull.\n2. Build.\n3. Deploy.',
  source: 'bot',
};
const theirs: SkillReviewSkill = { ...own, name: 'pr-review', source: 'user' };

describe('shouldReviewSkills', () => {
  it('reviews a turn of real work, and not one short of it', () => {
    const work = [
      message('t1', 'user', 'go'),
      message('t1', 'activity', '', calls(BOT_SKILL_NUDGE_AFTER_STEPS)),
    ];
    const short = [
      message('t1', 'user', 'go'),
      message('t1', 'activity', '', calls(BOT_SKILL_NUDGE_AFTER_STEPS - 1)),
    ];
    expect(shouldReviewSkills(work, 't1', [], null, at)).toBe(true);
    expect(shouldReviewSkills(short, 't1', [], null, at)).toBe(false);
  });

  it('reviews the short turn after one that used a skill: where a correction comes', () => {
    const messages = [
      message('t1', 'activity', '', ['use_skill'], { name: 'deploy-staging' }),
      message('t1', 'assistant', 'Deployed.'),
      message('t2', 'user', 'No, always run the migrations first.'),
      message('t2', 'assistant', 'Understood: migrations first from now on.'),
    ];
    expect(shouldReviewSkills(messages, 't2', ['deploy-staging'], null, at)).toBe(true);
  });

  it('reviews a short turn the person opened with one of the skills', () => {
    const messages = [
      message('t1', 'user', '/deploy-staging now'),
      message('t1', 'activity', '', ['run_host_command']),
    ];
    expect(shouldReviewSkills(messages, 't1', ['deploy-staging'], null, at)).toBe(true);
    expect(shouldReviewSkills(messages, 't1', [], null, at)).toBe(false);
  });

  it('does not reach back past the turn before', () => {
    const messages = [
      message('t1', 'activity', '', ['use_skill'], { name: 'deploy-staging' }),
      message('t2', 'user', 'thanks'),
      message('t3', 'user', 'and the weather?'),
      message('t3', 'activity', '', ['weather_forecast']),
    ];
    expect(shouldReviewSkills(messages, 't3', ['deploy-staging'], null, at)).toBe(false);
  });

  it('leaves a turn that already saved or fixed a skill, however long', () => {
    const messages = [message('t1', 'activity', '', [...calls(8), 'save_skill'])];
    expect(shouldReviewSkills(messages, 't1', [], null, at)).toBe(false);
  });

  it('leaves a turn a newer one followed: that one is reviewed, with this one in view', () => {
    const messages = [
      message('t1', 'activity', '', calls(BOT_SKILL_NUDGE_AFTER_STEPS)),
      message('t2', 'user', 'thanks'),
    ];
    expect(shouldReviewSkills(messages, 't1', [], null, at)).toBe(false);
  });

  it('waits out the interval after a review, but never for the turn after a skill', () => {
    const work = [message('t1', 'activity', '', calls(BOT_SKILL_NUDGE_AFTER_STEPS))];
    const justNow = Time.fromDate(at).subtract(Duration.minutes(1)).toDate();
    const longAgo = Time.fromDate(at)
      .subtract(Duration.milliseconds(BOT_SKILL_REVIEW_INTERVAL_MS))
      .toDate();
    expect(shouldReviewSkills(work, 't1', [], justNow, at)).toBe(false);
    expect(shouldReviewSkills(work, 't1', [], longAgo, at)).toBe(true);
    const correction = [
      message('t1', 'activity', '', ['use_skill'], { name: 'deploy-staging' }),
      message('t2', 'user', 'No, migrations first.'),
    ];
    expect(shouldReviewSkills(correction, 't2', ['deploy-staging'], justNow, at)).toBe(true);
  });

  it('leaves a turn it cannot find in what it read', () => {
    expect(shouldReviewSkills([message('t1', 'activity', '', calls(9))], 't2', [], null, at)).toBe(
      false,
    );
  });
});

describe('skillsUsed', () => {
  it('names a skill read with use_skill, but not one the call failed on', () => {
    const failed: SkillReviewMessage = {
      ...message('t1', 'activity', ''),
      steps: [{ name: 'use_skill', input: { name: 'gone' }, isError: true }],
    };
    expect(
      skillsUsed([message('t1', 'activity', '', ['use_skill'], { name: 'b' }), failed], []),
    ).toEqual(['b']);
  });
});

describe('composeSkillReviewRequest', () => {
  const big = (name: string): SkillReviewSkill => ({ ...own, name, body: 'step '.repeat(6_000) });
  const request = (used: string[], allowed = { save: true, patch: true }) =>
    composeSkillReviewRequest({
      skills: ['a-skill', 'b-skill', 'c-skill', 'z-used'].map(big),
      builtIns: [],
      used,
      allowed,
      messages: [],
    });

  it('sends the skill used whole and leaves bodies out past the budget', () => {
    const text = request(['z-used']);
    expect(text).toMatch(/<skill name="z-used" written_by="yours">/);
    expect(text).toMatch(/<skill name="c-skill" written_by="yours" body="left out">/);
    expect(text.length).toBeLessThan(5 * 6_000 * 3);
  });

  it('says when the owner allows only one of the two writes', () => {
    expect(request([], { save: false, patch: true })).toContain('saving a new one is not allowed');
    expect(request([], { save: true, patch: false })).toContain('changing one is not allowed');
  });
});

describe('reviewTranscript', () => {
  it('reads each call under its message, its input cut without splitting a character', () => {
    const long = { command: `${'x'.repeat(399)}😀tail` };
    const text = reviewTranscript([message('t1', 'activity', '', ['run_host_command'], long)]);
    expect(text).toContain('called run_host_command');
    expect(text).not.toContain('tail');
    expect(text).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });
});

describe('readSkillReview', () => {
  it('reads a fix, and a save', () => {
    expect(
      readSkillReview(
        '{"action":"patch","skill":"deploy-staging","old_text":"2. Build.","new_text":"2. Build.\\n3. Migrate.","why":"w"}',
      ),
    ).toMatchObject({ action: 'patch', skill: 'deploy-staging', oldText: '2. Build.' });
    expect(
      readSkillReview(
        '{"action":"save","skill":"release-prep","description":"Prep a release.","body":"1. Test.","why":"w"}',
      ),
    ).toMatchObject({ action: 'save', skill: 'release-prep' });
  });

  it('reads the last fence of an answer that thought aloud first', () => {
    const answer =
      'Thinking: save it.\n\n```json\n{"action":"save","skill":"a","description":"d","body":"b"}\n```';
    expect(readSkillReview(answer)).toMatchObject({ action: 'save', skill: 'a' });
  });

  it('reads a fenced answer whose skill body holds a fence of its own', () => {
    const json = JSON.stringify({
      action: 'save',
      skill: 'a',
      description: 'd',
      body: 'Steps:\n```bash\npnpm build\n```\nthen deploy',
    });
    expect(readSkillReview(`\`\`\`json\n${json}\n\`\`\``)).toMatchObject({
      action: 'save',
      skill: 'a',
    });
    expect(readSkillReview(`I will save it.\n\n\`\`\`json\n${json}\n\`\`\``)).toMatchObject({
      skill: 'a',
    });
  });

  it('takes NUL out of what it would write, so Postgres takes it', () => {
    const plan = readSkillReview(
      '{"action":"save","skill":"a","description":"d\\u0000","body":"b\\u0000c"}',
    );
    expect(plan).toMatchObject({ description: 'd', body: 'bc' });
  });

  it('answers nothing for none, prose, an unknown action or a name a skill cannot have', () => {
    expect(readSkillReview('{"action":"none","why":"one-off"}')).toBeNull();
    expect(readSkillReview('I would save a skill.')).toBeNull();
    expect(readSkillReview('{"action":"delete","skill":"a"}')).toBeNull();
    expect(
      readSkillReview('{"action":"save","skill":"Release Prep","description":"d","body":"b"}'),
    ).toBeNull();
    expect(readSkillReview('{"action":"save","skill":"a","description":"","body":"b"}')).toBeNull();
  });
});

describe('skillReviewChange', () => {
  const patch = (skill: string, oldText = '2. Build.') => ({
    action: 'patch' as const,
    skill,
    oldText,
    newText: '2. Build.\n3. Migrate.',
    why: '',
  });
  const save = (skill: string, body = '1. Test.') => ({
    action: 'save' as const,
    skill,
    description: 'Prep a release.',
    body,
    why: '',
  });

  it('fixes a skill the bot wrote', () => {
    expect(skillReviewChange(patch('deploy-staging'), [own])).toEqual({
      ok: true,
      change: {
        kind: 'patch',
        skill: 'deploy-staging',
        body: '1. Pull.\n2. Build.\n3. Migrate.\n3. Deploy.',
      },
    });
  });

  it("never changes the person's skill, by a fix or by a save over it", () => {
    expect(skillReviewChange(patch('pr-review'), [theirs])).toEqual({
      ok: false,
      reason: 'theirs',
    });
    expect(skillReviewChange(save('pr-review'), [theirs])).toEqual({ ok: false, reason: 'theirs' });
  });

  it("never saves over one of Oppenheimer's names, nor over a skill of the bot's", () => {
    expect(skillReviewChange(save('recap'), [])).toEqual({ ok: false, reason: 'oppenheimers' });
    expect(skillReviewChange(save('deploy-staging'), [own])).toEqual({
      ok: false,
      reason: 'taken',
    });
  });

  it('refuses a fix of a skill that is gone, or whose passage is not there once', () => {
    expect(skillReviewChange(patch('gone'), [own])).toEqual({ ok: false, reason: 'missing' });
    expect(skillReviewChange(patch('deploy-staging', 'not in it'), [own])).toEqual({
      ok: false,
      reason: 'patch_absent',
    });
  });

  it('never writes a secret into a skill', () => {
    expect(
      skillReviewChange(
        save('release-prep', 'Use token ghp_0123456789abcdefghijABCDEFGHIJ012345'),
        [],
      ),
    ).toEqual({
      ok: false,
      reason: 'secret',
    });
  });

  it('saves a new skill under a free name', () => {
    expect(skillReviewChange(save('release-prep'), [own])).toMatchObject({
      ok: true,
      change: { kind: 'save', skill: 'release-prep' },
    });
  });
});
