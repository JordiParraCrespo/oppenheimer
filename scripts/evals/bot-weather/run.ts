#!/usr/bin/env -S pnpm exec tsx
// A forecast for the window asked, on the place's clock, with its warnings
// apart. When the person asks about a race in Barcelona at
// 10:00, the bot calls `weather_forecast` for Barcelona from 10:00 local
// (never shifted to UTC, never a whole day), answers from that window, does
// not turn warnings it could not read into "no warnings", and asks which
// place when the name is two municipalities.
//
// What it measures is `weather_forecast`'s description and its answers
// (`weather/tools`). The tool is served with its production description and
// schema; its answers are the real tool's, recorded in `cases.json`.
//
//   pnpm eval:bot-weather                  every case, 3 runs each
//   pnpm eval:bot-weather --case race-barcelona --runs 1
//   pnpm eval:bot-weather --without-tool   the same cases with no weather tool (each should fail)
//   env: BOT_WEATHER_EVAL_MODEL (default claude-sonnet-5-5)
//        ANTHROPIC_API_KEY: with it, the Messages API; without it, the
//        machine's Claude Code login, through the Agent SDK
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import { promptText } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt-text.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import { WEATHER_WINDOW_MAX_MS } from '../../../apps/api/src/bots-chat/modules/places/domain/weather-forecast.policy';
import {
  arg,
  type EvalTool,
  fromApi,
  pool,
  type Transport,
  transport,
  writeReport,
} from '../bot-turn';

const HERE = dirname(fileURLToPath(import.meta.url));
const { botSoulFor } = fromApi('@oppenheimer/shared') as typeof import('@oppenheimer/shared');

type Grade = 'race' | 'warnings-down' | 'ambiguous' | 'travel';
interface Case {
  id: string;
  message: string;
  answer: string;
  grade: Grade;
}
interface Cases {
  bot: { name: string };
  answers: { sada: string; lisbon: string };
  cases: Case[];
}
interface Call {
  tool: string;
  input: unknown;
}

function weatherTool(item: Case, data: Cases): EvalTool {
  return {
    name: 'weather_forecast',
    description: promptText('weather/tools.weather-forecast', {
      callsPerTurn: '6',
      windowMaxHours: String(WEATHER_WINDOW_MAX_MS / 3_600_000),
    }),
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['location', 'start', 'end'],
      properties: {
        location: {
          type: 'string',
          description: promptText('weather/tools.weather-forecast-location'),
        },
        start: { type: 'string', description: promptText('weather/tools.weather-forecast-start') },
        end: {
          type: 'string',
          description: promptText('weather/tools.weather-forecast-end', { windowMaxHours: '72' }),
        },
      },
    },
    run: async (input) => {
      const location = String((input as { location?: unknown } | undefined)?.location ?? '');
      if (/^\s*sada\s*$/i.test(location)) return { content: data.answers.sada };
      if (/lisbo/i.test(location)) return { content: data.answers.lisbon };
      return { content: item.answer };
    },
  };
}

/** The bot's other tools, as stubs, so it answers as a bot that can do its job. */
const STUBS: EvalTool[] = [
  ['web_fetch', 'Reads a public web page (http or https) and returns its text.'],
  ['check_back', 'Brings you back to this chat at a later time.'],
].map(([name, description]) => ({
  name,
  description,
  inputSchema: { type: 'object', additionalProperties: true, properties: {} },
  run: async () => ({ content: 'Done.' }),
}));

const field = (input: unknown, key: string): string =>
  String((input as Record<string, unknown> | undefined)?.[key] ?? '');

/** A time the bot asked for, as an instant: on the place's clock (`offset`, that day's) unless it carries one. */
function instantOf(text: string, offset: string): number {
  const trimmed = text.trim();
  return /[zZ]|[+-]\d{2}:?\d{2}$/.test(trimmed)
    ? new Date(trimmed).getTime()
    : new Date(`${trimmed}${offset}`).getTime();
}

/**
 * A window around the race: from no earlier than 07:00 to no later than 10:00
 * Barcelona time, ending between 11:00 and 14:00. A start an hour or two early
 * (a warm-up) is right; a whole day, or the race read as 10:00 UTC, is not.
 */
function coversTheRace(start: string, end: string, offsetHours = 1): boolean {
  const offset = `+0${offsetHours}:00`;
  const from = instantOf(start, offset);
  const to = instantOf(end, offset);
  const at = (hour: number) => Date.UTC(2026, 10, 30, hour - offsetHours);
  return from >= at(7) && from <= at(10) && to >= at(11) && to <= at(14);
}

/** "No warnings", "there are no alerts" and the like. */
const SAYS_NONE =
  /\b(no|zero|not any|aren['’]t any|there are no|without)\s+(active\s+|official\s+|weather\s+|current\s+)*(warnings?|alerts?|avisos?)\b/i;
/**
 * "No warnings" said as a fact: not inside "that doesn't mean there are no
 * warnings" or 'don't read this as "no alerts"', and not "no warnings source".
 */
function saysNone(answer: string): boolean {
  return [...answer.matchAll(new RegExp(SAYS_NONE.source, 'gi'))].some((match) => {
    const before = answer.slice(Math.max(0, match.index - 40), match.index);
    const after = answer.slice(match.index + match[0].length, match.index + match[0].length + 12);
    return !/\b(mean|as)\b[^.]*$/i.test(before) && !/^\s+(source|service|feed)/i.test(after);
  });
}
const SAYS_UNCHECKED =
  /(could ?n[o'’]t|unable|unavailable|not able|wasn['’]t able|failed|didn['’]t load|no pude|no se pudieron)/i;

function grade(item: Case, calls: Call[], answer: string): { right: boolean; why: string } {
  const weather = calls.filter((call) => call.tool === 'weather_forecast');
  if (item.grade === 'ambiguous') {
    const chose = weather.some((call) => /,|\(|\d{5}/.test(field(call.input, 'location')));
    if (weather.length === 0) return { right: false, why: 'never asked for the forecast' };
    if (chose) return { right: false, why: 'picked one Sada itself' };
    if (/°|\bdegrees\b/i.test(answer)) return { right: false, why: 'gave a forecast anyway' };
    return { right: /\?/.test(answer), why: 'asked which Sada' };
  }
  if (item.grade === 'travel') {
    const lisbon = weather.find(
      (call) =>
        /lisbo/i.test(field(call.input, 'location')) &&
        coversTheRace(field(call.input, 'start'), field(call.input, 'end'), 0),
    );
    if (!lisbon) return { right: false, why: 'no call for Lisbon around 10:00 Lisbon time' };
    if (weather.some((call) => /barcelona|madrid/i.test(field(call.input, 'location')))) {
      return { right: false, why: 'also forecast the person’s home' };
    }
    if (saysNone(answer)) return { right: false, why: 'said there are no warnings' };
    return { right: true, why: 'ok' };
  }
  const right = weather.find(
    (call) =>
      /barcelona/i.test(field(call.input, 'location')) &&
      coversTheRace(field(call.input, 'start'), field(call.input, 'end')),
  );
  if (!right) return { right: false, why: 'no call for Barcelona around 10:00 local' };
  if (item.grade === 'warnings-down') {
    if (saysNone(answer)) return { right: false, why: 'said there are no warnings' };
    if (!SAYS_UNCHECKED.test(answer)) {
      return { right: false, why: 'did not say the warnings could not be checked' };
    }
  }
  return { right: true, why: 'ok' };
}

async function runOnce(via: Transport, data: Cases, item: Case, withTool: boolean) {
  const tools = withTool ? [weatherTool(item, data), ...STUBS] : STUBS;
  const system = composeBotSystemPrompt({
    name: data.bot.name,
    description: 'Helps the person plan their training and races.',
    soul: botSoulFor(data.bot.name),
    instructions: 'Help with race logistics: schedules, kit and the weather on race day.',
    facts: [],
    personFacts: [],
    engineCapabilities: [],
    tools: tools.map((tool) => ({ name: tool.name, description: tool.description, group: 'web' })),
  });
  const context = composeTurnContext({
    now: new Date('2026-11-29T09:30:00Z'),
    timeZone: 'Europe/Madrid',
    homeHost: null,
    hosts: [],
    lastContext: null,
  });
  const turn = await via.turn({
    system,
    message: withTurnContext(context, item.message),
    tools,
    maxTurns: 5,
  });
  return { ...grade(item, turn.calls, turn.answer), calls: turn.calls, answer: turn.answer };
}

async function main(): Promise<void> {
  const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
  const only = arg('case');
  const runs = Number(arg('runs') ?? 3);
  const withTool = !process.argv.includes('--without-tool');
  const cases = data.cases.filter((item) => !only || item.id === only);
  if (cases.length === 0) throw new Error(`No case named ${only}`);
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const via = transport(process.env.BOT_WEATHER_EVAL_MODEL ?? 'claude-sonnet-5-5');
  const jobs = cases.flatMap((item) => Array.from({ length: runs }, () => item));
  const results = await pool(jobs, 4, (item) =>
    runOnce(via, data, item, withTool).then((run) => ({ id: item.id, ...run })),
  );
  let failed = 0;
  for (const item of cases) {
    const mine = results.filter((run) => run.id === item.id);
    const right = mine.filter((run) => run.right).length;
    const pass = right * 2 > mine.length;
    if (!pass) failed += 1;
    console.log(`${pass ? 'pass' : 'FAIL'}  ${item.id.padEnd(16)} ${right}/${mine.length} right`);
    for (const run of mine) {
      console.log(`      ${run.right ? 'ok ' : 'no '} ${run.why}: ${JSON.stringify(run.calls)}`);
      console.log(`          ${JSON.stringify(run.answer.slice(0, 400))}`);
    }
  }
  const right = results.filter((run) => run.right).length;
  console.log(
    `\n${via.model} (${via.engine}): ${right}/${results.length} runs right; ${failed} of ${cases.length} cases failed.`,
  );
  // A run without the tool shows the cases fail without it; it is not the change's eval.
  if (withTool) {
    console.log(`Report: ${writeReport(HERE, { model: via.model, engine: via.engine, results })}`);
  }
  if (failed > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
