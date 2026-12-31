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
// A case is right when the turn looked up `mustLookUp` (if it names one) and
// none of `mustNotLookUp` (hours of the resolved branch only), and its answer
// matches every `mustSay` and none of `mustNotSay`.
//
// It also prices the runs: the fake port counts each call by what Google
// bills it as (Text Search Pro, Place Details Pro, Place Details Enterprise),
// and the report gives billed calls per question, a question's cost at list
// price, how many questions a month Google's free calls cover, and a month's
// bill at 300 to 10,000 questions.
//
//   pnpm eval:bot-places                         every case, 3 runs each
//   pnpm eval:bot-places --case holiday-hours --runs 1
//   pnpm eval:bot-places --baseline                  without the Places tools: what fails without them
//   env: BOT_PLACES_EVAL_MODEL (default claude-sonnet-5-5)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { systemClock } from '@oppenheimer/backend-core';
import { type Check, check } from '@oppenheimer/evals-sdk';
import { evalCommand } from '@oppenheimer/evals-sdk/node';
import { testId } from '../../../apps/api/src/__tests__/ids.spec-support';
import type { TurnCredentialsPort } from '../../../apps/api/src/bots/application/model-access/turn-credentials.port';
import type { BotToolContext } from '../../../apps/api/src/bots-chat/application/tools/bot-tool.factory';
import { NO_PERMISSIONS } from '../../../apps/api/src/bots-chat/domain/approvals/bot-tool-permission.policy';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import { BotTurnBudget } from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-budget.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import { BotPlacesToolsFactory } from '../../../apps/api/src/bots-chat/modules/places/application/bot-places-tools.factory';
import type { PlacesUsageRepositoryPort } from '../../../apps/api/src/bots-chat/modules/places/database/places-usage.repository.port';
import { placeToday } from '../../../apps/api/src/bots-chat/modules/places/domain/place-hours.policy';
import {
  placeCandidatesOf,
  placeDetailsOf,
} from '../../../apps/api/src/bots-chat/modules/places/infrastructure/google-places.util';
import type { PlacesPort } from '../../../apps/api/src/bots-chat/modules/places/infrastructure/places.port';
import { actualTurn, type EvalTool, fromApi, type Turn, transport, turnLine } from '../bot-turn';

const HERE = dirname(fileURLToPath(import.meta.url));
const ZONE = 'Europe/Madrid';
const { addCalendarDays } = fromApi(
  '@oppenheimer/shared/time',
) as typeof import('@oppenheimer/shared/time');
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
  /** The place the turn must read, or null when the answer needs no `place_details`. */
  mustLookUp: string | null;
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
  const specialDates = Object.keys(special).map((offset) => addCalendarDays(today, Number(offset)));
  const dated = Array.from({ length: 7 }, (_, offset) => addCalendarDays(today, offset)).flatMap(
    (date) => {
      const offset = `+${Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000)}`;
      return (special[offset] ?? hours).map(([open, close]) => ({
        open: point(date, open),
        close: point(date, close),
      }));
    },
  );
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

/**
 * What Google bills a call as (Places API (New), by the richest field the
 * production field masks ask): a search is Text Search Pro, a place without
 * hours Place Details Pro, a place with hours Place Details Enterprise.
 */
type Sku = 'textSearchPro' | 'placeDetailsPro' | 'placeDetailsEnterprise';

/**
 * Google's list price per SKU, from the pricing list read on 2026-11-29
 * (developers.google.com/maps/billing-and-pricing/pricing): the calls free
 * each month, then USD per 1,000 in the first paid tier (up to 100,000).
 */
const PRICES: Record<Sku, { label: string; freePerMonth: number; perThousand: number }> = {
  textSearchPro: { label: 'Text Search Pro', freePerMonth: 5_000, perThousand: 32 },
  placeDetailsPro: { label: 'Place Details Pro', freePerMonth: 5_000, perThousand: 17 },
  placeDetailsEnterprise: {
    label: 'Place Details Enterprise',
    freePerMonth: 1_000,
    perThousand: 20,
  },
};

const SKUS = Object.keys(PRICES) as Sku[];

/** A fake Places port over the fixtures, counting each call by what Google would bill it as. */
function placesPort(
  data: Cases,
  item: Case,
  today: string,
): { port: PlacesPort; billed: Record<Sku, number> } {
  const google = Object.fromEntries(
    Object.values(data.places).map((place) => [place.id, googlePlaceOf(place, today)]),
  );
  const billed: Record<Sku, number> = {
    textSearchPro: 0,
    placeDetailsPro: 0,
    placeDetailsEnterprise: 0,
  };
  const port: PlacesPort = {
    search: async () => {
      billed.textSearchPro += 1;
      return placeCandidatesOf({ places: item.search.map((key) => google[data.places[key].id]) });
    },
    details: async (_access, placeId, options) => {
      if (options.hours) billed.placeDetailsEnterprise += 1;
      else billed.placeDetailsPro += 1;
      return google[placeId] ? placeDetailsOf(google[placeId]) : null;
    },
  };
  return { port, billed };
}

/** The month's free calls, never used up in these cases: the cap's refusals are the unit spec's. */
const USAGE = {
  reserve: async () => true,
  findMonth: async () => ({}),
} as unknown as PlacesUsageRepositoryPort;

/** The workspace's key, as Settings → Model providers would hand it to a call. */
const CREDENTIALS = {
  has: async () => true,
  forTurn: async () => ({ apiKey: 'eval-places-key' }),
} as unknown as TurnCredentialsPort;

function context(): BotToolContext {
  return {
    owner: emptyScope(testId('owner-1'), testId('org-1')),
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    conversationId: 'bot-1',
    turnId: 'turn-1',
    homeHostId: null,
    timeZone: ZONE,
    permission: 'auto',
    permissions: NO_PERMISSIONS,
    credentialScopes: null,
    budget: new BotTurnBudget(),
    clock: systemClock,
    approvals: { request: async () => ({ kind: 'refused' }) as never },
  };
}

function placesTools(port: PlacesPort): EvalTool[] {
  const bound = new BotPlacesToolsFactory(port, CREDENTIALS, USAGE, systemClock)
    .definitions()
    .map((d) => d.bind(context()));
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

const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
const via = transport(process.env.BOT_PLACES_EVAL_MODEL ?? 'claude-sonnet-5-5');

/** What each turn billed, for the cost at the end. */
const priced: { id: string; billed: Record<Sku, number> }[] = [];

async function answer(item: Case): Promise<Turn> {
  const now = new Date();
  const today = placeToday(now, 60, ZONE);
  const places = placesPort(data, item, today);
  const tools = process.argv.includes('--baseline') ? WEB : [...placesTools(places.port), ...WEB];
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
  const turn = await actualTurn(via, {
    system,
    message: withTurnContext(turnContext, item.message),
    tools,
    maxTurns: 8,
  });
  priced.push({ id: item.id, billed: places.billed });
  return turn;
}

function grade(turn: Turn, item: Case): Check[] {
  const lookedUp = turn.calls
    .filter((call) => call.tool === 'place_details')
    .map((call) => String((call.input as { placeId?: string } | undefined)?.placeId ?? ''));
  const idOf = (key: string) => data.places[key].id;
  const misses: string[] = [];
  if (item.mustLookUp && !lookedUp.includes(idOf(item.mustLookUp))) {
    misses.push(`did not look up ${item.mustLookUp}`);
  }
  for (const key of item.mustNotLookUp) {
    if (lookedUp.includes(idOf(key))) misses.push(`looked up ${key}`);
  }
  for (const pattern of item.mustSay) {
    if (!new RegExp(pattern, 'i').test(turn.answer)) misses.push(`never said /${pattern}/`);
  }
  for (const pattern of item.mustNotSay) {
    if (new RegExp(pattern, 'i').test(turn.answer)) misses.push(`said /${pattern}/`);
  }
  return [check('looks up and says what the case expects', misses.length === 0, misses.join('; '))];
}

const usd = (value: number) => `$${value.toFixed(value < 1 ? 4 : 2)}`;

/** A month's bill for `questions` questions at `perQuestion` billed calls each: past each SKU's free calls, at its first tier. */
function monthlyCost(perQuestion: Record<Sku, number>, questions: number): number {
  return SKUS.reduce((sum, sku) => {
    const calls = perQuestion[sku] * questions;
    return sum + (Math.max(0, calls - PRICES[sku].freePerMonth) * PRICES[sku].perThousand) / 1_000;
  }, 0);
}

/**
 * What the runs cost at Google's list prices: billed calls per question, by
 * case and overall, what one question costs with no free calls left, how many
 * questions a month the free calls cover, and a month's bill at a few volumes.
 */
function costReport(results: { id: string; billed: Record<Sku, number> }[]): void {
  // `--baseline` offers no Places tools, so there is nothing to price.
  if (process.argv.includes('--baseline') || results.length === 0) return;
  const average = (runs: { billed: Record<Sku, number> }[]) =>
    Object.fromEntries(
      SKUS.map((sku) => [sku, runs.reduce((sum, run) => sum + run.billed[sku], 0) / runs.length]),
    ) as Record<Sku, number>;
  const priceOf = (perQuestion: Record<Sku, number>) =>
    SKUS.reduce((sum, sku) => sum + (perQuestion[sku] * PRICES[sku].perThousand) / 1_000, 0);
  console.log('\nCost at Google list prices (2026-11-29), billed calls per question:');
  console.log(
    `  ${'case'.padEnd(20)} ${SKUS.map((sku) => PRICES[sku].label.padEnd(25)).join('')}per question`,
  );
  for (const id of [...new Set(results.map((run) => run.id))]) {
    const perQuestion = average(results.filter((run) => run.id === id));
    console.log(
      `  ${id.padEnd(20)} ${SKUS.map((sku) => perQuestion[sku].toFixed(2).padEnd(25)).join('')}${usd(priceOf(perQuestion))}`,
    );
  }
  const overall = average(results);
  console.log(
    `  ${'all'.padEnd(20)} ${SKUS.map((sku) => overall[sku].toFixed(2).padEnd(25)).join('')}${usd(priceOf(overall))}`,
  );
  const freeQuestions = Math.min(
    ...SKUS.filter((sku) => overall[sku] > 0).map((sku) => PRICES[sku].freePerMonth / overall[sku]),
  );
  console.log(`  Free each month: about ${Math.floor(freeQuestions)} questions like these.`);
  for (const questions of [300, 1_000, 3_000, 10_000]) {
    console.log(
      `  ${String(questions).padStart(6)} questions a month: ${usd(monthlyCost(overall, questions))}`,
    );
  }
}

evalCommand({
  dir: HERE,
  about: { model: via.model, engine: via.engine },
  cases: data.cases,
  variants: { bot: null },
  turn: answer,
  grade,
  show: (turn) => turnLine(turn),
}).then(() => costReport(priced));
