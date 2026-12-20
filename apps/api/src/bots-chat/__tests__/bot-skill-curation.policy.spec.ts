/**
 * What the skill curator may touch, and what of its answer is written. What
 * breaks this: a person's skill or a pinned one archived or merged; a skill
 * used last week archived as unused; a merge naming a skill the curator was
 * not sent whole (it could not have kept that skill's steps), one skill in
 * two merges, a merge of one, a secret written into the kept skill, or more
 * merges than the cap. Whether the model merges the right skills is the
 * eval's (`scripts/evals/bot-skill-curation`).
 */
import {
  BOT_SKILL_MERGES_MAX,
  BOT_SKILL_UNUSED_MS,
  type CurationSkill,
  composeCurationRequest,
  curationCandidates,
  mergeable,
  mergedUsedAt,
  readCuration,
  unusedSkills,
} from '../domain/bot-skill-curation.policy';

const now = new Date('2026-12-19T10:00:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60_000);

function skill(name: string, over: Partial<CurationSkill> = {}): CurationSkill {
  return {
    name,
    description: `Does ${name}.`,
    body: `Steps for ${name}.`,
    source: 'bot',
    pinned: false,
    archivedAt: null,
    lastUsedAt: daysAgo(1),
    commandRunAt: null,
    createdAt: daysAgo(400),
    updatedAt: daysAgo(400),
    ...over,
  };
}

const merge = (into: string, from: string[], body = 'Merged steps.') => ({
  into,
  from,
  description: 'Deploys to staging.',
  body,
  why: '',
});

describe('curationCandidates', () => {
  it("takes the bot's own skills in use, never the person's, a pinned or an archived one", () => {
    const skills = [
      skill('mine'),
      skill('theirs', { source: 'user' }),
      skill('pinned', { pinned: true }),
      skill('gone', { archivedAt: daysAgo(2) }),
    ];
    expect(curationCandidates(skills).map((each) => each.name)).toEqual(['mine']);
  });
});

describe('unusedSkills', () => {
  const window = BOT_SKILL_UNUSED_MS / (24 * 60 * 60_000);

  it('archives a skill not used, saved or fixed for the whole window', () => {
    const skills = [
      skill('used-lately', { lastUsedAt: daysAgo(window - 1) }),
      skill('stale', { lastUsedAt: daysAgo(window) }),
      skill('fixed-lately', { lastUsedAt: daysAgo(window + 10), updatedAt: daysAgo(2) }),
      skill('saved-lately', { lastUsedAt: null, createdAt: daysAgo(3), updatedAt: daysAgo(3) }),
    ];
    expect(unusedSkills(skills, now).map((each) => each.name)).toEqual(['stale']);
  });

  it('never archives a skill the person runs as a command, however long since', () => {
    const run = skill('monthly-close', {
      lastUsedAt: daysAgo(window + 30),
      commandRunAt: daysAgo(window + 30),
    });
    expect(unusedSkills([run], now)).toEqual([]);
  });

  it('waits a quarter, so a monthly task keeps its skill between runs', () => {
    expect(window).toBeGreaterThanOrEqual(90);
  });
});

describe('mergedUsedAt', () => {
  it('keeps the latest use of the skills merged, or a save for one never used', () => {
    const merged = [
      skill('old', { lastUsedAt: daysAgo(29) }),
      skill('fresh', { lastUsedAt: daysAgo(1) }),
      skill('new', { lastUsedAt: null, createdAt: daysAgo(3), updatedAt: daysAgo(3) }),
    ];
    expect(mergedUsedAt(merged)).toEqual(daysAgo(1));
  });
});

describe('composeCurationRequest', () => {
  it("lists the person's and the pinned skills apart, as ones to leave", () => {
    const skills = [
      skill('a'),
      skill('b'),
      skill('theirs', { source: 'user' }),
      skill('kept', { pinned: true }),
    ];
    const text = composeCurationRequest(skills, mergeable(curationCandidates(skills)));
    expect(text).toContain('<skill name="a">');
    expect(text).toContain("- theirs (the person's)");
    expect(text).toContain('- kept (pinned)');
  });
});

describe('readCuration', () => {
  const whole = [skill('deploy-web'), skill('deploy-api'), skill('deploy-docs'), skill('triage')];
  const answer = (merges: unknown[]) => JSON.stringify({ merges });

  it('reads a merge of skills it was sent whole', () => {
    expect(readCuration(answer([merge('deploy-web', ['deploy-api'])]), whole)).toEqual([
      merge('deploy-web', ['deploy-api']),
    ]);
  });

  it('drops a merge naming a skill it was not sent, one of one, or a skill already merged', () => {
    const merges = readCuration(
      answer([
        merge('deploy-web', ['theirs']),
        merge('deploy-web', []),
        merge('deploy-web', ['deploy-web']),
        merge('deploy-api', ['deploy-docs']),
        merge('triage', ['deploy-docs']),
      ]),
      whole,
    );
    expect(merges.map((each) => each.into)).toEqual(['deploy-api']);
  });

  it('drops a merge whose words hold a secret, and takes NUL out of the rest', () => {
    const secret = merge(
      'deploy-web',
      ['deploy-api'],
      'Use ghp_0123456789abcdefghijABCDEFGHIJ012345',
    );
    expect(readCuration(answer([secret]), whole)).toEqual([]);
    const nul = merge('deploy-web', ['deploy-api'], 'Pull\u0000 then deploy.');
    expect(readCuration(answer([nul]), whole)[0]?.body).toBe('Pull then deploy.');
  });

  it('makes at most the cap of merges, and none from an answer that is not JSON', () => {
    const many = Array.from({ length: 6 }, (_, i) => skill(`s${i}`));
    const pairs = [0, 2, 4].flatMap((i) => [merge(`s${i}`, [`s${i + 1}`])]);
    const extra = [...pairs, merge('s0', ['s1'])];
    expect(readCuration(answer(extra), many).length).toBeLessThanOrEqual(BOT_SKILL_MERGES_MAX);
    expect(readCuration('Merge deploy-web and deploy-api.', whole)).toEqual([]);
  });
});
