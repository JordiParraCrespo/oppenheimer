import {
  BOT_STEP_CAUSE_INSTANTS,
  type BotStepCause,
  type BotStepCauseCode,
  botStepCauseSchema,
} from '@oppenheimer/shared/schemas/bot-step-cause';
import { firstLine, startOf } from '../tools/bot-tool-text.policy';

export type { BotStepCause };

/**
 * Why a call did not do its work or waits for its owner, or why a subagent stopped, in words for the person: what is stored
 * beside the cause's code, for a client that does not say the code itself. The
 * console's own are `bots.chat.cause` in `@oppenheimer/translations`, which the
 * domain may not import; the spec holds the two together.
 */
export const CAUSE_WORDS = {
  EXEC_001: 'running commands is switched off on this host',
  EXEC_002: 'this program is not on the host’s allowlist',
  EXEC_003: 'the folder to run in is missing or unusable',
  EXEC_004:
    'the program could not be started, or the host is already running as many commands as it allows',
  EXEC_005: 'the host’s own exec policy file cannot be read',
  EXEC_006: 'this host does not let bots drive a terminal: its exec mode is not full',
  EXEC_007: 'that session is not a blank terminal',
  SESS_001: 'that session is not on this host',
  SESS_003: 'the terminal is not running',
  INVALID_PATTERN: 'the text to wait for is not a valid pattern',
  BROWSER_001: 'browsers for bots are switched off on this host',
  BROWSER_002: 'this host has no browser the runner can start',
  BROWSER_003: 'the action does not fit the page as it is now',
  BROWSER_005: 'the host’s own browser setting cannot be read',
  BROWSER_006: 'that control submits something, and the bot has to ask for that apart',
  BROWSER_007: 'the page changed since the bot read it',
  BROWSER_008: 'the person on the host has the browser',
  BROWSER_009: 'this host has no screen to show the browser on',
  COMPUTER_001: 'using the screen is switched off on this host',
  COMPUTER_002: 'this host has no screen the runner can use',
  COMPUTER_003: 'the action does not fit the screen',
  COMPUTER_005: 'the host’s own computer setting cannot be read',
  hostOffline: '{{host}} is offline',
  hostTooOld: 'The runner on {{host}} is too old for this',
  hostSilent: '{{host}} did not answer in time; it may have done it',
  hostRefused: '{{host}} refused: {{because}}',
  hostUnsure: 'It may have been done, but {{host}} failed: {{detail}}',
  hostFailed: '{{host}} failed: {{detail}}',
  sessionStopped: 'The session is stopped',
  sessionHostOffline: 'The session’s host is offline',
  sessionHostTooOld: 'The runner on the session’s host is too old for this',
  sessionHostSilent: 'The session’s host did not answer in time; it may have done it',
  sessionHostQuiet: 'The session’s host did not answer in time',
  sessionHostUnsure: 'It may have been done, but the session’s host failed: {{detail}}',
  sessionHostUnread: 'The session’s host could not read it',
  fileUnknown: 'The session lists no such file',
  fileNotImage: 'The file is not an image that can be shown',
  fileNotGiven: 'The host could not give the file',
  cloudVendor: 'Its conversation is in its vendor’s cloud',
  agentKeepsNone: 'Its agent keeps no conversation to read',
  timeLimit: 'Stopped at its time limit',
  signal: 'Ended by a signal',
  exitCode: 'Exit code {{exit}}',
  unconfirmed: 'Pressed, but the page did not confirm it; it may have gone through',
  cardWaiting: 'Another card is still waiting for an answer',
  formInvalid: 'The form it wrote was not valid',
  rateLimited: '{{system}} is limiting requests until {{until}}, so some of it may not be done.',
  forecastsSpent: 'Over the {{max}} forecasts one turn may ask for',
  placeSearchesSpent: 'Over the {{max}} searches one turn may make',
  placeLookupsSpent: 'Over the {{max}} places one turn may look up',
  pagesSpent: 'Over the {{max}} pages one turn may open',
  imagesSpent: 'Over the {{max}} images one turn may show',
  attachmentsSpent: 'Over the {{max}} attachments one turn may open',
  placeAmbiguous: 'More than one place has that name',
  placeUnknown: 'No such place',
  notATime: 'Not a time: {{value}}',
  windowOrder: 'The end is not after the start',
  windowWide: 'Longer than {{hours}} hours',
  windowPast: 'That time has passed',
  forecastStale: 'The latest forecast is too old to use',
  forecastOutside: 'The forecast does not reach that time',
  forecastEmpty: 'The forecast held no hourly values',
  placesNoKey: 'No Google Places key is set',
  freeSearchesUsed: 'The month’s free searches are used up until {{day}}',
  freeLookupsUsed: 'The month’s free lookups are used up until {{day}}',
  freeHoursUsed: 'The month’s free lookups with hours are used up until {{day}}',
  placeNotFound: 'Google knows no such place',
  urlInvalid: 'That is not a valid URL.',
  urlNotWeb: 'Only http and https pages can be fetched, not {{protocol}}.',
  urlHasPassword: 'A URL with a user name or password is refused.',
  addressPrivate: 'That address is not on the public internet.',
  nameUnresolved: 'The name {{host}} does not resolve.',
  webNoAnswer: 'No answer within {{seconds}} seconds.',
  connectionFailed: 'The connection failed.',
  connectionFailedCode: 'The connection failed ({{code}}).',
  tooManyRedirects: 'More than {{max}} redirects.',
  addressAnswered: 'The address answered {{status}}.',
  pageAnswered: 'The page answered {{status}}.',
  pageNotText: 'Not a text page ({{type}}); it was not read.',
  imageTooLarge: 'The image is too large to show',
  imageWrongType: 'Not a PNG, JPEG, GIF or WebP image',
  noPageRead: 'None of the {{count}} pages was read',
  noPageReadBecause: 'None of the {{count}} pages was read: {{because}}',
  noImageShown: 'None of the {{count}} images could be shown',
  noImageShownBecause: 'None of the {{count}} images could be shown: {{because}}',
  pricesNotCovered: 'Prices in {{country}} are not covered',
  attachmentDamaged: 'The file could not be read; it may be damaged.',
  attachmentType: 'Files of type {{type}} are not opened.',
  attachmentScan: 'The PDF is a scan with no text in it, which is not read.',
  refusedUnnamed: 'Not done: {{because}}',
  attachmentNoType: 'The file does not say what type it is, so it is not opened.',
  pageNoType: 'The page does not say what type it is; it was not read.',
  catalogError: 'Error {{error}}',
  inputInvalid: 'What the bot asked for was not valid',
  unexpected: 'It failed unexpectedly',
  toolGone: 'Not run: bots no longer have {{tool}}',
  toolOff: 'Not run: {{tool}} is turned off for this bot',
  toolNoPlace: 'Not run: the call did not say where to run',
  ownerGone: 'Not run: the bot’s owner can no longer act in this workspace',
  ownerLacksScope: 'Not run: the bot’s owner does not have the {{scope}} permission',
  credentialLacksScope: 'Not run: the API token does not cover {{scope}}',
  needsOwner: 'Not run: this has to be approved signed in to Oppenheimer, not with an API token',
  commentUnconfirmed: 'The comment may already be on GitHub, but nothing confirmed it',
  approvalRunning: 'Not run yet: the call that was approved is still running',
  loopGuard: 'Not run: the bot kept making the same call',
  resultNotSaved: 'What it answered could not be saved',
  sendUnconfirmed: 'The host did not answer in time; the message may still have gone',
  changedMeanwhile: 'It changed while the bot was working on it',
  notFound: 'There is no such thing',
  rulePaused: 'Paused by your rule “{{rule}}”',
  rulesUnchecked: 'Your rules could not be checked just now, so this asks.',
  autoLeft: 'Auto left this to you: {{reason}}',
  autoLeftUnsaid: 'Auto left this to you',
  autoTooLong: 'Auto cannot read all of this call at once, so it asks.',
  autoUnchecked: 'Auto could not review this just now, so it asks.',
  stoppedWithTurn: 'Stopped with the turn',
  notStarted: 'It could not start',
  failedUnsaid: 'It failed without saying why',
} as const satisfies Record<BotStepCauseCode, string>;

/** The names in a sentence's `{{…}}`. */
type NamesIn<Words extends string> = Words extends `${string}{{${infer Name}}}${infer Rest}`
  ? Name | NamesIn<Rest>
  : never;

/** What a code's words name: a text each, and `because`, the cause behind it. */
type ValuesOf<Code extends BotStepCauseCode> = {
  [Name in NamesIn<(typeof CAUSE_WORDS)[Code]>]: Name extends 'because' ? BotStepCause : string;
};

/** The most of one value that is kept: a host's own words can be a page. */
const VALUE_MAX = 300;

/** A cause with everything its words name; the compiler asks for what is missing. */
export function causeOf<Code extends BotStepCauseCode>(
  code: Code,
  ...[named]: [keyof ValuesOf<Code>] extends [never] ? [] : [ValuesOf<Code>]
): BotStepCause {
  const { because, ...texts } = (named ?? {}) as Record<string, string> & {
    because?: BotStepCause;
  };
  const values = Object.fromEntries(
    Object.entries(texts).map(([name, text]) => [name, startOf(firstLine(text), VALUE_MAX)]),
  );
  return {
    code,
    values,
    ...(because ? { because: { code: because.code, values: because.values } } : {}),
  };
}

/** A cause in the API's own words. An instant is said in UTC: the API does not know the reader's zone. */
export function causeWords({ code, values, because }: BotStepCause): string {
  const named: Record<string, string> = {
    ...values,
    ...(because ? { because: causeWords(because) } : {}),
  };
  return CAUSE_WORDS[code].replace(/{{(\w+)}}/g, (_, name: string) => {
    const said = named[name] ?? '';
    if (name === BOT_STEP_CAUSE_INSTANTS.time) return `${said.slice(11, 16)} UTC`;
    return name === BOT_STEP_CAUSE_INSTANTS.day ? said.slice(0, 10) : said;
  });
}

/** A cause as it is stored, or null when it is not one this API knows. */
export function causeOfRecord(value: unknown): BotStepCause | null {
  const read = botStepCauseSchema.safeParse(value);
  return read.success ? read.data : null;
}
