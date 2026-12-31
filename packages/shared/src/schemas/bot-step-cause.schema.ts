import { z } from 'zod';

/** What a host refuses a tool with, by the runner's own code: nothing was done. */
export const BOT_HOST_REFUSALS = [
  'EXEC_001',
  'EXEC_002',
  'EXEC_003',
  'EXEC_004',
  'EXEC_005',
  'EXEC_006',
  'EXEC_007',
  'SESS_001',
  'SESS_003',
  'INVALID_PATTERN',
  'BROWSER_001',
  'BROWSER_002',
  'BROWSER_003',
  'BROWSER_005',
  'BROWSER_006',
  'BROWSER_007',
  'BROWSER_008',
  'BROWSER_009',
  'COMPUTER_001',
  'COMPUTER_002',
  'COMPUTER_003',
  'COMPUTER_005',
] as const;
export type BotHostRefusal = (typeof BOT_HOST_REFUSALS)[number];

/**
 * Why a bot's call did not do its work, as a code a client says in its own
 * language (`bots.chat.cause.*` in the translations). The API's words for each
 * are in `bot-step-cause.policy.ts`, for a client that does not know the code.
 */
export const BOT_STEP_CAUSES = [
  ...BOT_HOST_REFUSALS,
  'hostOffline',
  'hostTooOld',
  'hostSilent',
  'hostRefused',
  'hostUnsure',
  'hostFailed',
  'sessionHostOffline',
  'sessionHostTooOld',
  'sessionHostSilent',
  'sessionHostQuiet',
  'sessionHostUnsure',
  'sessionHostUnread',
  'fileUnknown',
  'fileNotImage',
  'fileNotGiven',
  'cloudVendor',
  'agentKeepsNone',
  'timeLimit',
  'signal',
  'exitCode',
  'unconfirmed',
  'cardWaiting',
  'formInvalid',
  'rateLimited',
  'forecastsSpent',
  'placeSearchesSpent',
  'placeLookupsSpent',
  'pagesSpent',
  'imagesSpent',
  'attachmentsSpent',
  'placeAmbiguous',
  'placeUnknown',
  'notATime',
  'windowOrder',
  'windowWide',
  'windowPast',
  'forecastStale',
  'forecastOutside',
  'forecastEmpty',
  'placesNoKey',
  'freeSearchesUsed',
  'freeLookupsUsed',
  'freeHoursUsed',
  'placeNotFound',
  'urlInvalid',
  'urlNotWeb',
  'urlHasPassword',
  'addressPrivate',
  'nameUnresolved',
  'webNoAnswer',
  'connectionFailed',
  'connectionFailedCode',
  'tooManyRedirects',
  'addressAnswered',
  'pageAnswered',
  'pageNotText',
  'imageTooLarge',
  'imageWrongType',
  'noPageRead',
  'noPageReadBecause',
  'noImageShown',
  'noImageShownBecause',
  'pricesNotCovered',
  'attachmentDamaged',
  'attachmentType',
  'attachmentScan',
  'refusedUnnamed',
  'attachmentNoType',
  'pageNoType',
  'catalogError',
  'inputInvalid',
  'unexpected',
  'toolGone',
  'toolOff',
  'toolNoPlace',
  'ownerGone',
  'ownerLacksScope',
  'credentialLacksScope',
  'needsOwner',
  'commentUnconfirmed',
  'approvalRunning',
  'loopGuard',
  'resultNotSaved',
  'sendUnconfirmed',
  'changedMeanwhile',
  'notFound',
] as const;
export type BotStepCauseCode = (typeof BOT_STEP_CAUSES)[number];

/** The values of a cause that are instants (ISO), which a client writes in its reader's zone. */
export const BOT_STEP_CAUSE_INSTANTS = {
  /** Within the hour or so: a time says it. */
  time: 'until',
  /** Days away: a date says it. */
  day: 'day',
} as const;

const plainCause = z.object({
  code: z.enum(BOT_STEP_CAUSES),
  /** What its words name: a host, an exit code, the most a turn may ask for. */
  values: z.record(z.string(), z.string()),
});

/** A cause as it is stored; `because` is the one behind it (what a host refused with). */
export const botStepCauseSchema = plainCause.extend({ because: plainCause.optional() });
export type BotStepCause = z.infer<typeof botStepCauseSchema>;
