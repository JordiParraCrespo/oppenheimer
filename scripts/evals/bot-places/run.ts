#!/usr/bin/env -S pnpm exec tsx
// A bot asked about a local business resolves the right branch, reads its
// hours for the date asked, and never passes one schedule off as another.
// It measures `places_search` and `place_details` as
// production defines them (`BotPlacesToolsFactory`, `web/tools-places.md`),
// over synthetic Google Places answers (`cases.json`): the runner builds the
// real system prompt and the real tools, with a fake Places port that reads
// the fixtures through the production parser (`google-places.util.ts`), and
// stubs web search and web_fetch as finding nothing, so no operator page can
// confirm a named service's hours.
//
// Dates in the fixtures are offsets from today in Barcelona ("+1" is
// tomorrow), so a holiday is always inside the seven days Google dates.
//
// A case is right when the turn looked up `mustLookUp` and none of
// `mustNotLookUp` (hours of the resolved branch only), and its answer
// matches every `mustSay` and none of `mustNotSay`.
//
//   pnpm eval:bot-places                         every case, 3 runs each
//   pnpm eval:bot-places --case holiday-hours --runs 1
//   pnpm eval:bot-places --baseline                  without the Places tools: what fails without them
//   env: BOT_PLACES_EVAL_MODEL (default claude-sonnet-5-5)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BotPlacesToolsFactory } from '../../../apps/api/src/bots-chat/application/bot-places-tools.factory';
import type { BotToolContext } from '../../../apps/api/src/bots-chat/application/bot-tool.factory';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/bot-prompt.policy';
import { NO_PERMISSIONS } from '../../../apps/api/src/bots-chat/domain/bot-tool-permission.policy';
import { BotTurnBudget } from '../../../apps/api/src/bots-chat/domain/bot-turn-budget.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/bot-turn-context.policy';
import { addDays, placeToday } from '../../../apps/api/src/bots-chat/domain/place-hours.policy';
import {
  placeCandidatesOf,
  placeDetailsOf,
} from '../../../apps/api/src/bots-chat/infrastructure/google-places.util';
import type { PlacesPort } from '../../../apps/api/src/bots-chat/infrastructure/places.port';
import { arg, type EvalTool, fromApi, pool, transport, writeReport } from '../bot-turn';

const HERE = dirname(fileURLToPath(import.meta.url));
const ZONE = 'Europe/Madrid';
const { emptyScope } = fromApi(
  '@oppenheimer/backend-authz',
) as typeof import('@oppenheimer/backend-authz');

type Ranges = [string, string][];
interface FixturePlace {
  id: string;
  displayName: { text: string };
  formattedAddress: string;
  googleMapsUri: string;
  primaryType: string;
  hours: { every: Ranges; special?: Record<string, Ranges>; typed?: Record<string, Ranges> };
}
interface Case {
  id: string;
  message: string;
  search: string[];
  mustLookUp: string;
  mustNotLookUp: string[];
  mustSay: string[];
  mustNotSay: string[];
}
interface Cases {
  bot: { name: string; description: string; instructions: string };
  places: Record<string, FixturePlace>;
  cases: Case[];
}

const point = (date: string, clock: string) => {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = clock.split(':').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return { day: weekday, hour, minute, date: { year, month, day } };
};

/** A fixture's hours as Google answers them: the regular week, and the dated week from today. */
function googleHoursOf(hours: Ranges, special: Record<string, Ranges>, today: string) {
  const weekly = [0, 1, 2, 3, 4, 5, 6].flatMap((day) =>
    hours.map(([open, close]) => {
      const [oh, om] = open.split(':').map(Number);
      const [ch, cm] = close.split(':').map(Number);
      return { open: { day, hour: oh, minute: om }, close: { day, hour: ch, minute: cm } };
    }),
  );
  const specialDates = Object.keys(special).map((offset) => addDays(today, Number(offset)));
  const dated = Array.from({ length: 7 }, (_, offset) => addDays(today, offset)).flatMap((date) => {
    const offset = `+${Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000)}`;
    return (special[offset] ?? hours).map(([open, close]) => ({
      open: point(date, open),
      close: point(date, close),
    }));
  });
  return {
    regular: { periods: weekly, weekdayDescriptions: [] },
    current: {
      periods: dated,
      specialDays: specialDates.map((date) => ({ date: point(date, '00:00').date })),
    },
  };
}

function googlePlaceOf(place: FixturePlace, today: string) {
  const { regular, current } = googleHoursOf(place.hours.every, place.hours.special ?? {}, today);
  const typed = Object.entries(place.hours.typed ?? {}).map(([type, ranges]) => ({
    type,
    ...googleHoursOf(ranges, {}, today),
  }));
  return {
    id: place.id,
    displayName: place.displayName,
    formattedAddress: place.formattedAddress,
    googleMapsUri: place.googleMapsUri,
    primaryType: place.primaryType,
    businessStatus: 'OPERATIONAL',
    utcOffsetMinutes: 60,
    regularOpeningHours: regular,
    currentOpeningHours: current,
    regularSecondaryOpeningHours: typed.map((t) => ({ secondaryHoursType: t.type, ...t.regular })),
    currentSecondaryOpeningHours: typed.map((t) => ({ secondaryHoursType: t.type, ...t.current })),
  };
}

function placesPort(data: Cases, item: Case, today: string): PlacesPort {
  const google = Object.fromEntries(
    Object.values(data.places).map((place) => [place.id, googlePlaceOf(place, today)]),
  );
  return {
    isConfigured: () => true,
    search: async () =>
      placeCandidatesOf({ places: item.search.map((key) => google[data.places[key].id]) }),
    details: async (placeId) => (google[placeId] ? placeDetailsOf(google[placeId]) : null),
  };
}

function context(): BotToolContext {
  return {
    owner: emptyScope('owner-1', 'org-1'),
    organizationId: 'org-1',
    botId: 'bot-1',
    conversationId: 'bot-1',
    turnId: 'turn-1',
    homeHostId: null,
    timeZone: ZONE,
    permission: 'auto',
    permissions: NO_PERMISSIONS,
    credentialScopes: null,
    budget: new BotTurnBudget(),
    approvals: { request: async () => ({ kind: 'refused' }) as never },
  };
}

function placesTools(port: PlacesPort): EvalTool[] {
  const bound = new BotPlacesToolsFactory(port).definitions().map((d) => d.bind(context()));
  return bound.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    run: async (input) => {
      const result = await tool.run(input, { signal: new AbortController().signal });
      return { content: result.content, isError: result.isError };
    },
  }));
}

/** Web search and web_fetch that find no operator page: nothing can confirm a named service. */
const WEB: EvalTool[] = [
  {
    name: 'web_search',
    description: 'Searches the web and returns result titles, links and snippets.',
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: { query: { type: 'string' } },
    },
    run: async () => ({ content: 'No results.' }),
  },
  {
    name: 'web_fetch',
    description: 'Reads a public web page (http or https) and returns its text.',
    inputSchema: { type: 'object', required: ['url'], properties: { url: { type: 'string' } } },
    run: async () => ({ content: 'Failed: the site answered 404.' }),
  },
];

async function runOnce(via: ReturnType<typeof transport>, data: Cases, item: Case) {
  const now = new Date();
  const today = placeToday(now, 60, ZONE);
  const tools = process.argv.includes('--baseline')
    ? WEB
    : [...placesTools(placesPort(data, item, today)), ...WEB];
  const system = composeBotSystemPrompt({
    name: data.bot.name,
    description: data.bot.description,
    soul: '',
    instructions: data.bot.instructions,
    facts: [],
    personFacts: [],
    engineCapabilities: [],
    tools: tools.map((tool) => ({ name: tool.name, description: tool.description, group: 'web' })),
  });
  const turnContext = composeTurnContext({
    now,
    timeZone: ZONE,
    homeHost: null,
    hosts: [],
    lastContext: null,
  });
  const turn = await via.turn({
    system,
    message: withTurnContext(turnContext, item.message),
    tools,
    maxTurns: 8,
  });
  const lookedUp = turn.calls
    .filter((call) => call.tool === 'place_details')
    .map((call) => String((call.input as { placeId?: string } | undefined)?.placeId ?? ''));
  const idOf = (key: string) => data.places[key].id;
  const misses: string[] = [];
  if (!lookedUp.includes(idOf(item.mustLookUp))) misses.push(`did not look up ${item.mustLookUp}`);
  for (const key of item.mustNotLookUp) {
    if (lookedUp.includes(idOf(key))) misses.push(`looked up ${key}`);
  }
  for (const pattern of item.mustSay) {
    if (!new RegExp(pattern, 'i').test(turn.answer)) misses.push(`never said /${pattern}/`);
  }
  for (const pattern of item.mustNotSay) {
    if (new RegExp(pattern, 'i').test(turn.answer)) misses.push(`said /${pattern}/`);
  }
  return {
    right: misses.length === 0,
    misses,
    calls: turn.calls.map((call) => call.tool),
    answer: turn.answer,
    stopped: turn.stopped,
  };
}

async function main(): Promise<void> {
  const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
  const only = arg('case');
  const runs = Number(arg('runs') ?? 3);
  const cases = data.cases.filter((item) => !only || item.id === only);
  if (cases.length === 0) throw new Error(`No case named ${only}`);
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const via = transport(process.env.BOT_PLACES_EVAL_MODEL ?? 'claude-sonnet-5-5');
  const jobs = cases.flatMap((item) => Array.from({ length: runs }, () => item));
  const results = await pool(jobs, 4, (item) =>
    runOnce(via, data, item).then((run) => ({ id: item.id, ...run })),
  );
  let failed = 0;
  for (const item of cases) {
    const mine = results.filter((run) => run.id === item.id);
    const right = mine.filter((run) => run.right).length;
    // A majority, as the other bot evals take.
    const pass = right * 2 > mine.length;
    if (!pass) failed += 1;
    console.log(`${pass ? 'pass' : 'FAIL'}  ${item.id.padEnd(20)} ${right}/${mine.length} right`);
    for (const run of mine) {
      console.log(`      [${run.calls.join(', ')}] ${run.misses.join('; ')}`);
      console.log(`      ${JSON.stringify(run.answer.slice(0, 300))}`);
    }
  }
  const right = results.filter((run) => run.right).length;
  console.log(
    `\n${via.model} (${via.engine}): ${right}/${results.length} runs right; ${failed} of ${cases.length} cases failed.`,
  );
  console.log(`Report: ${writeReport(HERE, { model: via.model, engine: via.engine, results })}`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
