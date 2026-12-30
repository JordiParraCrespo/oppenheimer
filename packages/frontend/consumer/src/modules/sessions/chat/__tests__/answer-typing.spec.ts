// @vitest-environment node
import { type ChatAnswer, questionPickerOf } from '@oppenheimer/shared/sessions';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readAgentPicker } from '../agent-screens';
import { pickOption, typeCheckedAnswer } from '../answer-typing';

/**
 * An answer typed into a stand-in for ZCode's picker (CLI 0.18.0: its
 * `app-question-state.ts` and `app-question-panel.tsx`), which drops a key that
 * comes before it has drawn the last one, and whose screen is read a quarter
 * of a second late (`READ_EVERY_MS`), as the real one's is.
 */

const WIDTH = 24;
const READ_LATE_MS = 250;
/** The rows ZCode keeps for what the box says. */
const ROOM = 6;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

interface Asked {
  header: string;
  multiSelect: boolean;
  options: { label: string }[];
}

const asked = (header: string, multiSelect: boolean, ...labels: string[]): Asked => ({
  header,
  multiSelect,
  options: labels.map((label) => ({ label })),
});
const COLOUR = asked('Colour', false, 'Red', 'Blue');
const SIZE = asked('Size', false, 'Small', 'Large');
const CHECKS = asked('Checks', true, 'Lint', 'Types', 'Tests');

interface Host {
  /** Whether it loses this key, the `count`th, `since` milliseconds after the last. */
  drops?: (key: string, count: number, since: number) => boolean;
  /** Keys pressed in the terminal before the answer. */
  before?: string[];
  /** Keys pressed there while it is typed, and when. */
  meanwhile?: { keys: string[]; afterMs: number };
  /** How long the screen takes to show a key. */
  late?: number;
  /** Whether a reading of the screen finds no box. */
  hides?: () => boolean;
  /** How the terminal draws a row. */
  drawsAs?: (row: string) => string;
  /** How many rows the question's own words take over its field. */
  crowds?: number;
  /** The question's words end short of its field, which is drawn whole. */
  clear?: boolean;
  /** The first option is drawn over the question's words, which are left in its spaces. */
  covers?: boolean;
  /** Whether what it draws now comes in two parts, the edge first. */
  splits?: (count: number) => boolean;
  /** The third and fourth options are drawn on one row, as four are at phone width. */
  shares?: boolean;
}

/** A row drawn over another, whose letters stay in its spaces. */
const drawnOver = (row = '', under = '') =>
  [...row].map((c, at) => (c === ' ' ? (under[at] ?? c) : c)).join('');

const wrapped = (text: string) =>
  (text.match(new RegExp(`.{1,${WIDTH}}(?=\\s|$)|.{1,${WIDTH}}`, 'g')) ?? ['']).map((row) =>
    row.trim(),
  );

function zcode(
  questions: readonly Asked[],
  {
    drops = () => false,
    hides = () => false,
    drawsAs = (row) => row,
    crowds = 0,
    shares = false,
    covers = false,
    late = READ_LATE_MS,
    clear = false,
    splits = () => false,
  }: Host = {},
) {
  let at = 0;
  let cursor = 0;
  let field: string | null = null;
  let ticks = new Set<string>();
  let own = '';
  const answers: string[] = [];
  const seen = { sent: null as string[] | null, declined: false, typed: [] as string[] };

  const options = ({ multiSelect, options }: Asked) =>
    [...options.map(({ label }) => label), 'Other'].map((label, index) => {
      const [left, right] = multiSelect ? '[]' : '()';
      const mark = multiSelect ? 'x' : '*';
      const on = multiSelect ? ticks.has(label) : cursor === index;
      return `${cursor === index ? '>' : ' '} ${left}${on ? mark : ' '}${right} ${label}`;
    });
  const review = () => [
    ...questions.flatMap(({ header }, index) => wrapped(`${header}: ${answers[index]}`)),
    'Enter submits, Tab',
    'edits, Esc declines',
  ];
  const draw = (): string[] => {
    if (seen.sent || seen.declined) return ['  esc to interrupt'];
    const question = questions[at];
    let said = question ? options(question) : review();
    if (question && field === null && shares) {
      const [first = '', second = '', third, fourth, ...rest] = said;
      said = ['Which of these', 'should it be?', first, second, drawnOver(fourth, third), ...rest];
    }
    if (question && field === null && covers)
      said[0] = drawnOver(said[0], 'choose one of these now');
    if (field !== null) {
      const asks = Array<string>(crowds).fill('Which?');
      const [first = '', ...rest] = wrapped(`Other: ${field}`);
      // Its first row over one of the question's, longer than it.
      const over = crowds > 0 && !clear ? drawnOver(first.padEnd(WIDTH), 'x'.repeat(WIDTH)) : first;
      said = [...asks, over, ...rest, 'Type custom answer.'];
    }
    const edge = question
      ? `Question ${at + 1}/${questions.length}: ${question.header}`
      : 'Review answers';
    // The rows past the end of the box: the first is drawn in the spaces of the last that fits.
    const over = drawnOver(said.at(-1), said[ROOM - 1]);
    const kept = said.length > ROOM ? [...said.slice(0, ROOM - 1), over, '+'] : said;
    const rows = ['', ...kept, ...Array<string>(ROOM + 2).fill('')].slice(0, ROOM + 2);
    return [
      ` ┌─${edge.padEnd(WIDTH + 1, '─')}┐`,
      ...rows.map((row) => ` │ ${drawsAs(row).padEnd(WIDTH)} │`),
      ` └${'─'.repeat(WIDTH + 2)}┘`,
    ];
  };

  const toggle = (label: string) => void (ticks.delete(label) || ticks.add(label));
  const next = (answer: string) => {
    answers[at] = answer;
    at += 1;
    cursor = 0;
    ticks = new Set();
    own = '';
  };
  const take = (key: string) => {
    const question = questions[at];
    if (!question) {
      if (key === '\r') seen.sent = [...answers];
      return;
    }
    if (field !== null) {
      if (key === '\u0015') field = '';
      else if (key === '\u001b') field = null;
      else if (key !== '\r') field += key;
      else if (field) {
        own = field;
        field = null;
        cursor = question.options.length;
        if (question.multiSelect) ticks.add('Other');
      }
    } else if (key === '\u001b') seen.declined = true;
    else if (key === 'o') field = own;
    else if (key === 's') next('(not answered)');
    else if (/^\d$/.test(key)) {
      cursor = Number(key) - 1;
      const label = question.options[cursor]?.label;
      if (question.multiSelect && label) toggle(label);
    } else if (key === '\r') {
      const labels = question.multiSelect
        ? [...ticks]
        : [question.options[cursor]?.label ?? 'Other'];
      if (labels.length > 0) next(labels.map((l) => (l === 'Other' ? own : l)).join(', '));
    }
  };

  let shown = draw();
  let last = 0;
  const type = (key: string) => {
    seen.typed.push(key);
    const since = Date.now() - last;
    last = Date.now();
    if (!drops(key, seen.typed.length, since)) take(key);
    const drawn = draw();
    if (splits(seen.typed.length)) {
      setTimeout(() => {
        shown = [...drawn.slice(0, 2), ...shown.slice(2)];
      }, READ_LATE_MS);
      setTimeout(() => {
        shown = drawn;
      }, 2 * READ_LATE_MS);
      return;
    }
    setTimeout(() => {
      shown = drawn;
    }, late);
  };
  return {
    type,
    take,
    redraw: () => (shown = draw()),
    read: () => (hides() ? null : readAgentPicker(shown, 'zcode')),
    seen,
  };
}

const pick = (...picks: number[]): ChatAnswer => ({ picks, other: null });
const own = (other: string, ...picks: number[]): ChatAnswer => ({ picks, other });

async function answered(questions: Asked[], answers: ChatAnswer[], host: Host = {}) {
  const { type, take, redraw, read, seen } = zcode(questions, host);
  for (const key of host.before ?? []) take(key);
  redraw();
  const { keys, gapMs, checked } = questionPickerOf('zcode');
  if (!checked) throw new Error('ZCode is checked');
  const dropped = vi.fn();
  const answer = () =>
    void typeCheckedAnswer({
      keys: keys(questions, answers),
      gapMs,
      type,
      stands: () => !seen.sent && !seen.declined,
      picker: read,
      ...checked,
      fits: (width) => checked.fits(width, questions, answers),
      reviews: (shown) => checked.reviews(shown, questions, answers),
      onDropped: dropped,
    });
  answer();
  if (host.meanwhile) {
    await vi.advanceTimersByTimeAsync(host.meanwhile.afterMs);
    host.meanwhile.keys.forEach(take);
    redraw();
  }
  await vi.advanceTimersByTimeAsync(120_000);
  return { ...seen, dropped: dropped.mock.calls.flat() };
}

const WORDS = 'use the one we run now';
const lost = (lostCount: number) => (_: string, count: number) => count === lostCount;

describe("ZCode's question", () => {
  it('gets each answer once, however late the screen is read', async () => {
    const { sent, typed, dropped } = await answered(
      [COLOUR, CHECKS, SIZE],
      [pick(1), pick(0, 2), own(WORDS)],
    );
    expect(sent).toEqual(['Blue', 'Lint, Tests', WORDS]);
    expect(dropped).toEqual([]);
    expect(typed.join('')).toBe(`2\r13\ro\u0015${WORDS}\r\r\r`);
    expect((await answered([CHECKS], [own('and mine', 1)])).sent).toEqual(['Types, and mine']);
    expect((await answered([CHECKS, COLOUR], [pick(), pick(0)])).sent).toEqual([
      '(not answered)',
      'Red',
    ]);
  });

  // What breaks this: a choice sent that the person did not make, or a card that
  // says it is on its way for good, for one key lost on a busy host.
  it('is sent as answered or not at all, whichever key is lost', async () => {
    const questions = [CHECKS, COLOUR];
    const answers = [pick(0, 2), pick(1)];
    for (let count = 1; count <= 6; count++) {
      const { sent, dropped, declined } = await answered(questions, answers, {
        drops: lost(count),
      });
      expect({ sent, dropped, declined }, `key ${count}`).toEqual({
        sent: null,
        dropped: ['lost'],
        declined: false,
      });
    }
  });

  // What breaks this: the same, where the review leaves no row of its box empty.
  it('is sent as answered or not at all also when the review fills its box', async () => {
    const questions = [COLOUR, SIZE, CHECKS, asked('Wrap', false, 'On', 'Off')];
    const answers = [pick(1), pick(1), pick(0, 2), pick(1)];
    const right = ['Blue', 'Large', 'Lint, Tests', 'Off'];
    expect((await answered(questions, answers)).sent).toEqual(right);
    for (let count = 1; count <= 10; count++) {
      const { sent, dropped } = await answered(questions, answers, { drops: lost(count) });
      expect({ sent, dropped }, `key ${count}`).toEqual({ sent: null, dropped: ['lost'] });
    }
  });

  // What breaks this: a wrong answer sent from a review that cannot be read whole,
  // or a minute of typing for one that can never be sent.
  it('is not begun when its review has no room, and says so', async () => {
    const long = own(`${WORDS}, `.repeat(9));
    const { typed, sent, dropped } = await answered([COLOUR, SIZE], [pick(1), long]);
    expect({ typed, sent, dropped }).toEqual({ typed: [], sent: null, dropped: ['cramped'] });
  });

  // What breaks this: the option under the cursor sent in place of the one picked,
  // where the first cannot be told from the question's words.
  it('has the option picked where the cursor is on another and the first cannot be read', async () => {
    const five = asked('Colour', false, 'Red', 'Blue', 'Green', 'Pink', 'Grey');
    const { take, redraw, read } = zcode([five], { covers: true });
    take('3');
    redraw();
    // The second option reads as the first, so what it is on says nothing.
    expect(read()).toMatchObject({ full: true, onOption: 2 });
    for (const [at, before] of [
      [1, '3'],
      [0, '2'],
    ] as const) {
      const host = { before: [before], covers: true };
      const { sent, dropped } = await answered([five, SIZE], [pick(at), pick(1)], host);
      expect([sent, dropped]).toEqual([[five.options[at]?.label, 'Large'], []]);
    }
    // One it reads as on already gets its key, and a slow host the time to draw it.
    const drops = (_: string, __: number, since: number) => since < 1000;
    const slow = await answered([five], [pick(1)], {
      covers: true,
      before: ['3'],
      late: 1000,
      drops,
    });
    expect(slow.sent).toEqual(['Blue']);
  });

  // What breaks this: an answer that is refused each time it is given, once its
  // option was left under the cursor.
  it('has the option that its cursor is already on picked with no key', async () => {
    const { sent, typed } = await answered([COLOUR], [pick(1)], { before: ['2'] });
    expect([sent, typed]).toEqual([['Blue'], ['\r', '\r']]);
  });

  // What breaks this: Enter pressed on what came after the question.
  it('gets no last key when the question goes while its review is waited for', async () => {
    const { checked } = questionPickerOf('zcode');
    if (!checked) throw new Error('ZCode is checked');
    const { take, redraw, read } = zcode([COLOUR]);
    ['2', '\r'].forEach(take);
    redraw();
    let stands = true;
    const type = vi.fn();
    const onDropped = vi.fn();
    const reviews = () => false;
    void typeCheckedAnswer({
      keys: ['\r'],
      gapMs: 1,
      type,
      stands: () => stands,
      picker: () => {
        const picker = read();
        return picker && { ...picker, begun: false };
      },
      ...checked,
      fits: () => true,
      reviews,
      onDropped,
    });
    await vi.advanceTimersByTimeAsync(500);
    stands = false;
    await vi.advanceTimersByTimeAsync(5000);
    expect(type).not.toHaveBeenCalled();
    expect(onDropped.mock.calls).toEqual([['gone']]);
  });

  // What breaks this: the rest of an earlier drawing taken for what a lost key did.
  it('is sent as answered or not at all when the screen is read half drawn', async () => {
    const splits = (count: number) => count % 2 === 0;
    const answers = [pick(1), pick(1), pick(1)];
    const whole = await answered([COLOUR, SIZE, COLOUR], answers, { splits });
    expect(whole.sent).toEqual(['Blue', 'Large', 'Blue']);
    for (const count of [1, 3, 5]) {
      const { sent } = await answered([COLOUR, SIZE, COLOUR], answers, {
        splits,
        drops: lost(count),
      });
      expect(sent, `key ${count}`).toBeNull();
    }
  });

  // What breaks this: a right answer that can never be sent from a phone, for a
  // tick drawn under another option; or a lost one sent, with a review that is cut.
  it('is left to its review where two options share a row', async () => {
    const four = asked('Checks', true, 'Lint', 'Types', 'Tests', 'None');
    const shares = true;
    const both = await answered([four], [pick(2, 3)], { shares });
    expect([both.sent, both.dropped]).toEqual([['Tests, None'], []]);
    const missing = await answered([four], [pick(2, 3)], { shares, drops: lost(2) });
    expect([missing.sent, missing.dropped]).toEqual([null, ['lost']]);
  });

  // What breaks this: the rest of the words taken as the picker's own keys, where
  // `s` skips a question and a digit picks.
  it('gets no more words once someone closes its field, nor an Enter on another question', async () => {
    const answers = [own('1 is the best answer'), pick(1)];
    for (const keys of [['\u001b'], ['\u001b', 's'], ['\u001b', 's', 's']]) {
      const meanwhile = { keys, afterMs: 1200 };
      const { sent, typed, dropped } = await answered([COLOUR, SIZE], answers, { meanwhile });
      expect({ sent, dropped }).toEqual({ sent: null, dropped: ['lost'] });

      expect(typed).not.toContain('\r');
    }
  });

  // What breaks this: a right answer held back for how a terminal draws it.
  it('is sent with a label that the terminal draws another way', async () => {
    const fast = asked('Pace', false, 'Slow', '🚀 Fast 🇪🇸');
    const drawsAs = (row: string) => row.replace(/🚀|🇪🇸/gu, ' ');
    const { sent, dropped } = await answered([fast, CHECKS], [pick(1), own('mine', 0)], {
      drawsAs,
    });
    expect(dropped).toEqual([]);
    expect(sent).toEqual(['🚀 Fast 🇪🇸', 'Lint, mine']);
  });

  // What breaks this: a key pressed before ZCode has drawn the last, which it drops.
  it('gets no key before it has drawn the last one', async () => {
    const drops = (_: string, __: number, since: number) => since < READ_LATE_MS;
    const { sent } = await answered([CHECKS, COLOUR], [pick(0, 2), pick(1)], { drops });
    expect(sent).toEqual(['Lint, Tests', 'Blue']);
    expect((await answered([COLOUR], [pick(0)], { drops })).sent).toEqual(['Red']);
  });

  // What breaks this: an answer given up on a slow link, which only took a second to show it.
  it('waits for a screen that shows each key late', async () => {
    const { sent, typed } = await answered([COLOUR, SIZE], [pick(1), pick(0)], { late: 1000 });
    expect([sent, typed.join('')]).toEqual([['Blue', 'Small'], '2\r\r\r']);
  });

  // What breaks this: keys typed into what is on the screen in its place.
  it('gets no key while it is not drawn, nor once it no longer is', async () => {
    const { keys, gapMs, checked } = questionPickerOf('zcode');
    if (!checked) throw new Error('ZCode is checked');
    const [questions, answers] = [[COLOUR], [pick(1)]];
    const { read } = zcode(questions);
    let shown: ReturnType<typeof read> = null;
    const typed: string[] = [];
    const dropped = vi.fn();
    const answer = async (stands = true) => {
      void typeCheckedAnswer({
        keys: keys(questions, answers),
        gapMs,
        type: (key) => {
          typed.push(key);
          shown = null;
        },
        stands: () => stands,
        picker: () => shown,
        ...checked,
        fits: (width) => checked.fits(width, questions, answers),
        reviews: (shown) => checked.reviews(shown, questions, answers),
        onDropped: dropped,
      });
      await vi.advanceTimersByTimeAsync(60_000);
    };
    await answer();
    expect(typed).toEqual([]);
    expect(dropped).toHaveBeenLastCalledWith('lost');
    shown = read();
    await answer(false);
    expect(typed).toEqual([]);
    expect(dropped).toHaveBeenLastCalledWith('gone');
    await answer();
    expect(typed).toEqual(['2']);
    // The question still stands, so it is said.
    expect(dropped).toHaveBeenLastCalledWith('lost');
  });

  // What breaks this: an answer given as the card appears, or over one reading
  // of a screen half drawn, that comes back for no reason.
  it('waits for a picker that is not drawn yet, or not for a moment', async () => {
    const started = Date.now();
    for (const hides of [
      () => Date.now() - started < 1000,
      () => (Date.now() - started) % 700 < 200,
    ]) {
      const { sent } = await answered([COLOUR, SIZE], [pick(1), own(WORDS)], { hides });
      expect(sent).toEqual(['Blue', WORDS]);
    }
  });

  // What breaks this: an answer sent with letters missing.
  it('has the words typed again when the field lost some, slower until it loses none', async () => {
    const drops = (_: string, count: number) => count === 6 || count === 9;
    expect((await answered([COLOUR], [own(WORDS)], { drops })).sent).toEqual([WORDS]);
    const slow = (key: string, _: number, since: number) => /\w/.test(key) && since < 150;
    expect((await answered([COLOUR], [own(WORDS)], { drops: slow })).sent).toEqual([WORDS]);
  });

  // What breaks this: the words read as the picker's own keys, where `s` skips.
  it('has its field opened again when it did not open', async () => {
    expect((await answered([COLOUR], [own(WORDS)], { drops: lost(1) })).sent).toEqual([WORDS]);
  });

  // What breaks this: an Enter pressed again that answers the next question, or
  // an Escape that declines this one, when the first was only slow.
  it('gets nothing after an Enter that was not seen to be taken', async () => {
    const enter = 2 + WORDS.length + 1;
    const { sent, typed, dropped } = await answered([COLOUR], [own(WORDS)], { drops: lost(enter) });
    expect(sent).toBeNull();
    expect(typed).toHaveLength(enter);
    expect(dropped).toEqual(['lost']);
  });

  // What breaks this: half an answer sent, or a question left in a field that
  // Dismiss would only close.
  it('gets no words that the field never holds, and has it closed', async () => {
    const { sent, typed, declined, dropped } = await answered([COLOUR], [own(WORDS)], {
      drops: (key) => key === 'w',
    });
    expect({ sent, declined, dropped }).toEqual({ sent: null, declined: false, dropped: ['lost'] });
    expect(typed.at(-1)).toBe('\u001b');
    expect(typed.filter((key) => key === '\u001b')).toHaveLength(1);

    // In a closed field Escape would decline the question.
    const closed = await answered([COLOUR], [own('mine')], { drops: (key) => key === 'o' });
    expect(closed).toMatchObject({ sent: null, declined: false, dropped: ['lost'] });
    expect(closed.typed).toEqual(['o', 'o', 'o']);
  });

  // What breaks this: a letter lost near the end, which the field showed only
  // after a reading of the words' right start.
  it('is sent with every letter, or not, when its field fills the box', async () => {
    const words = 'use port 8080';
    const right = await answered([COLOUR], [own(words)], { crowds: 4 });
    expect(right.sent).toEqual([words]);
    for (let count = 3; count < 3 + words.length; count++) {
      const { sent } = await answered([COLOUR], [own(words)], { crowds: 4, drops: lost(count) });
      expect(sent ?? [words], `key ${count}`).toEqual([words]);
    }
    // An Enter before ZCode has drawn the last letter is dropped.
    const drops = (key: string, _: number, since: number) => key === '\r' && since < READ_LATE_MS;
    const early = await answered([COLOUR], [own(words)], { crowds: 4, clear: true, drops });
    expect([early.sent, early.typed.filter((key) => key === 'o').length]).toEqual([[words], 2]);
  });

  // What breaks this: a field that shows none of the words taken to hold them.
  it('gets no Enter on words of which its full box shows none', async () => {
    const { typed, dropped } = await answered([COLOUR], [own('mine')], {
      drops: (key) => key.length === 1 && 'mine'.includes(key),
      crowds: 6,
    });
    expect(typed).not.toContain('\r');
    expect(dropped).toEqual(['lost']);
  });

  // What breaks this: an answer sent again from its first key, which unticks what
  // the last try ticked, or answers the second question with the first one's.
  it('is left alone once it is begun', async () => {
    const begun = [['1'], ['3', '2'], ['1', '\r'], ['o'], ['1', '\r', '\r']];
    for (const before of begun) {
      const { typed, dropped } = await answered([CHECKS, COLOUR], [pick(0), pick(1)], { before });
      expect(typed, before.join(' ')).toEqual([]);
      expect(dropped).toEqual(['lost']);
    }
  });
});

describe('an option picked with the arrows', () => {
  const [ONCE, ALWAYS, DENY] = [0, 1, 2];
  const steps = (cursor: number, to: number) => [
    ...Array<string>(Math.abs(to - cursor)).fill(to > cursor ? 'down' : 'up'),
    '\r',
  ];

  async function picked(
    to: number,
    drops: (count: number) => boolean = () => false,
    late = READ_LATE_MS,
  ) {
    let cursor = DENY;
    let shown: number | null = DENY;
    let count = 0;
    const seen = { took: null as number | null };
    const onDropped = vi.fn();
    void pickOption({
      keys: () => (shown === null ? null : steps(shown, to)),
      type: (key) => {
        count += 1;
        if (drops(count)) return;
        if (key === '\r') seen.took = cursor;
        else cursor = Math.max(ONCE, Math.min(DENY, cursor + (key === 'up' ? -1 : 1)));
        const drawn = seen.took === null ? cursor : null;
        setTimeout(() => {
          shown = drawn;
        }, late);
      },
      onDropped,
    });
    await vi.advanceTimersByTimeAsync(60_000);
    return { ...seen, dropped: onDropped.mock.calls.flat() };
  }

  // What breaks this: Enter on "Always allow", since one of two arrows was lost,
  // or on "Allow once" for one pressed again that was only late.
  it('is the one asked for or none, whichever arrow is lost, however late one is seen', async () => {
    for (const to of [ONCE, ALWAYS]) {
      const arrows = DENY - to;
      expect(await picked(to)).toEqual({ took: to, dropped: [] });
      for (let count = 1; count <= arrows; count++) {
        const { took } = await picked(to, (key) => key === count);
        expect(took, `${to} without arrow ${count}`).toBeNull();
      }
      expect((await picked(to, undefined, 3000)).took, `${to}, late`).toBe(to);
    }
  });

  // What breaks this: a card that says the answer is on its way for good.
  it('is none, and said, when the cursor does not move or the Enter is lost', async () => {
    expect(await picked(ONCE, () => true)).toEqual({ took: null, dropped: ['lost'] });
    expect(await picked(ALWAYS, (count) => count === 2)).toEqual({ took: null, dropped: ['lost'] });
  });
});
