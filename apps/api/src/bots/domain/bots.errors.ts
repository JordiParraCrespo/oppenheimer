import type { ErrorDefinition } from '@oppenheimer/backend-ddd';

export const BotErrors = {
  /** Also a bot in another workspace: the scoped read cannot see it. */
  NOT_FOUND: {
    code: 'BOTS_001',
    message: 'Bot not found',
    httpStatus: 404,
  },
  /** Also a group in another workspace. */
  GROUP_NOT_FOUND: {
    code: 'BOTS_003',
    message: 'Bot group not found',
    httpStatus: 404,
  },
  /** Group names are unique in a workspace, whatever their case. */
  GROUP_NAME_TAKEN: {
    code: 'BOTS_004',
    message: 'A group with that name already exists',
    httpStatus: 409,
  },
  /** A bot has two documents, `soul` and `instructions`; any other name is none of them. */
  DOCUMENT_NOT_FOUND: {
    code: 'BOTS_005',
    message: 'Bot document not found',
    httpStatus: 404,
  },
  /** Somebody saved the document since this editor loaded it. */
  DOCUMENT_CONFLICT: {
    code: 'BOTS_006',
    message: 'The document was changed since it was loaded',
    httpStatus: 409,
  },
  REVISION_NOT_FOUND: {
    code: 'BOTS_007',
    message: 'Revision not found',
    httpStatus: 404,
  },
  MEMORY_FACT_NOT_FOUND: {
    code: 'BOTS_008',
    message: 'Memory fact not found',
    httpStatus: 404,
  },
  /** The bot reads every fact before each turn, so a bot keeps a bounded number. */
  MEMORY_FULL: {
    code: 'BOTS_009',
    message: 'The bot remembers as much as it can',
    httpStatus: 422,
  },
  /** A bot's model is one its provider offers (`BOT_PROVIDER_CATALOG`). */
  MODEL_UNSUPPORTED: {
    code: 'BOTS_010',
    message: 'That model cannot run a bot',
    httpStatus: 422,
  },
  /** `BOTS_PROVIDER_KEY` is unset, so no provider key can be stored or read. */
  PROVIDERS_NOT_CONFIGURED: {
    code: 'BOTS_011',
    message: 'Model providers are not configured on this server',
    httpStatus: 503,
  },
  /** A provider the catalog does not list (`BOT_PROVIDERS`). */
  PROVIDER_NOT_FOUND: {
    code: 'BOTS_012',
    message: 'No such model provider',
    httpStatus: 404,
  },
  /** The bot's provider has no key in the workspace, so it cannot answer. */
  PROVIDER_KEY_MISSING: {
    code: 'BOTS_013',
    message: "The bot's model provider has no key",
    httpStatus: 409,
  },
  TURN_NOT_FOUND: {
    code: 'BOTS_014',
    message: 'Turn not found',
    httpStatus: 404,
  },
  /** Also an approval of another bot, or in another workspace. */
  APPROVAL_NOT_FOUND: {
    code: 'BOTS_015',
    message: 'Approval not found',
    httpStatus: 404,
  },
  /** It was approved, denied, or expired by a new message, before this decision arrived. */
  APPROVAL_DECIDED: {
    code: 'BOTS_016',
    message: 'The approval was already decided',
    httpStatus: 409,
  },
  /** ChatGPT runs on a sign-in to a subscription (`chatgpt/login`), never on a typed key. */
  CHATGPT_SIGN_IN_ONLY: {
    code: 'BOTS_017',
    message: 'ChatGPT connects by signing in, not with a key',
    httpStatus: 422,
  },
  /** The sign-in being polled ran past its time, or was started for another workspace. */
  CHATGPT_LOGIN_EXPIRED: {
    code: 'BOTS_018',
    message: 'The ChatGPT sign-in expired',
    httpStatus: 410,
  },
  /** OpenAI's sign-in server refused for rate, or too many calls to it were waiting. */
  CHATGPT_RATE_LIMITED: {
    code: 'BOTS_019',
    message: "ChatGPT's sign-in is busy; try again shortly",
    httpStatus: 429,
  },
  /** OpenAI's sign-in server did not answer, or answered something unusable. */
  CHATGPT_UNREACHABLE: {
    code: 'BOTS_020',
    message: "ChatGPT's sign-in could not be reached",
    httpStatus: 502,
  },
  /** Another replica is refreshing the workspace's ChatGPT sign-in; a turn that needs it now fails rather than waits. */
  CHATGPT_REFRESHING: {
    code: 'BOTS_021',
    message: 'The ChatGPT sign-in is being refreshed',
    httpStatus: 409,
  },
  /** Clear history while a turn is queued or running: the turn would write into a conversation that is gone. */
  CONVERSATION_BUSY: {
    code: 'BOTS_022',
    message: 'The bot has a turn queued or running',
    httpStatus: 409,
  },
  /** Only a provider the workspace has a key for can be the one new bots start on. */
  DEFAULT_PROVIDER_KEY_MISSING: {
    code: 'BOTS_023',
    message: 'That model provider has no key',
    httpStatus: 409,
  },
  /** An upload that is not a PNG, JPEG, GIF or WebP image (`BOT_IMAGE_MIME_TYPES`). */
  ATTACHMENT_TYPE_UNSUPPORTED: {
    code: 'BOTS_024',
    message: 'That file is not an image a bot takes',
    httpStatus: 415,
  },
  /** An upload past `BOT_IMAGE_MAX_BYTES`. */
  ATTACHMENT_TOO_LARGE: {
    code: 'BOTS_025',
    message: 'The image is too large',
    httpStatus: 413,
  },
  /** Also an image of another bot, in another workspace, or someone else's upload not sent yet. */
  ATTACHMENT_NOT_FOUND: {
    code: 'BOTS_026',
    message: 'Image not found',
    httpStatus: 404,
  },
  /** An image another message carries, someone else's upload, or one past the send window. */
  ATTACHMENT_UNSENDABLE: {
    code: 'BOTS_027',
    message: 'The image can no longer be sent',
    httpStatus: 409,
  },
  /** An image for a bot whose provider's models read none (GLM, DeepSeek). */
  MODEL_TAKES_NO_IMAGES: {
    code: 'BOTS_028',
    message: "The bot's model does not read images",
    httpStatus: 422,
  },
  /** A tool name the catalog does not have. */
  TOOL_UNKNOWN: {
    code: 'BOTS_029',
    message: 'No such tool',
    httpStatus: 404,
  },
  /** Allow, or an approval that reaches past one call, for a tool decided call by call (merging). */
  TOOL_PER_CALL: {
    code: 'BOTS_030',
    message: 'This tool is decided call by call',
    httpStatus: 422,
  },
  /** A rule past `BOT_PERMISSION_RULES_MAX`. */
  PERMISSION_RULES_FULL: {
    code: 'BOTS_031',
    message: 'The bot holds as many rules as it can',
    httpStatus: 409,
  },
  /** Also a rule of another bot, or in another workspace. */
  PERMISSION_RULE_NOT_FOUND: {
    code: 'BOTS_032',
    message: 'Rule not found',
    httpStatus: 404,
  },
  /** Also a grant of another bot, or in another workspace. */
  TOOL_GRANT_NOT_FOUND: {
    code: 'BOTS_033',
    message: 'Grant not found',
    httpStatus: 404,
  },
  /** A standing grant past `BOT_TOOL_GRANTS_MAX`. */
  TOOL_GRANTS_FULL: {
    code: 'BOTS_034',
    message: 'The bot holds as many grants as it can',
    httpStatus: 409,
  },
  /** A card of questions of another bot, or in another workspace. */
  QUESTION_NOT_FOUND: {
    code: 'BOTS_035',
    message: 'Questions not found',
    httpStatus: 404,
  },
  /** Answers that are not one per question, pick no option it has, or leave one unanswered. */
  ANSWERS_INVALID: {
    code: 'BOTS_036',
    message: 'The answers do not fit the questions',
    httpStatus: 422,
  },
  /** A card of questions already answered, dismissed, or retired by a new message. */
  QUESTION_DECIDED: {
    code: 'BOTS_037',
    message: 'The questions were already answered',
    httpStatus: 409,
  },
  /** Also a skill of another bot, or in another workspace. */
  SKILL_NOT_FOUND: {
    code: 'BOTS_038',
    message: 'Skill not found',
    httpStatus: 404,
  },
  /** A skill's name is its slash command, so one bot has one skill of each name. */
  SKILL_NAME_TAKEN: {
    code: 'BOTS_039',
    message: 'The bot already has a skill with that name',
    httpStatus: 409,
  },
  /** Every skill's name and description is in each turn's prompt, so a bot keeps a bounded number. */
  SKILLS_FULL: {
    code: 'BOTS_040',
    message: 'The bot has as many skills as it can keep',
    httpStatus: 422,
  },
  /** A bot whose memory was never dreamed, or whose latest dream was undone already. */
  DREAM_NOT_FOUND: {
    code: 'BOTS_041',
    message: 'The bot has no dream to undo',
    httpStatus: 404,
  },
  /**
   * A bot that answers on a Telegram bot is not deleted until another bot
   * answers there, or none.
   */
  ANSWERS_ON_TELEGRAM: {
    code: 'BOTS_042',
    message: 'The bot answers on a Telegram bot',
    httpStatus: 409,
  },
  /**
   * A bot that is a linked WhatsApp number's default, or answers in a chat it
   * allows, is not deleted: the owner first picks another bot, or none, in
   * Settings → WhatsApp.
   */
  ANSWERS_ON_WHATSAPP: {
    code: 'BOTS_043',
    message: 'The bot answers on a WhatsApp number',
    httpStatus: 409,
  },
  /** A message of another bot, or in another workspace. */
  MESSAGE_NOT_FOUND: {
    code: 'BOTS_044',
    message: 'Message not found',
    httpStatus: 404,
  },
  /** A reaction to an activity line or an event: only your messages and the bot's words take one. */
  MESSAGE_NOT_REACTABLE: {
    code: 'BOTS_045',
    message: 'This message takes no reaction',
    httpStatus: 422,
  },
  /** A form of another bot, or in another workspace. */
  FORM_NOT_FOUND: {
    code: 'BOTS_046',
    message: 'Form not found',
    httpStatus: 404,
  },
  /** Values that do not fit the form: a required field blank, a number out of bounds, an option it lacks. */
  FORM_VALUES_INVALID: {
    code: 'BOTS_047',
    message: 'The values do not fit the form',
    httpStatus: 422,
  },
  /** A form already submitted, dismissed, or retired by a new message. */
  FORM_DECIDED: {
    code: 'BOTS_048',
    message: 'The form was already sent',
    httpStatus: 409,
  },
  /** A key added to a provider that holds `MODEL_PROVIDER_KEYS_MAX` already. */
  PROVIDER_KEYS_FULL: {
    code: 'BOTS_049',
    message: 'The provider holds as many keys as it can',
    httpStatus: 409,
  },
  /** One of a provider's keys, by id, that the workspace does not have. */
  PROVIDER_KEY_NOT_FOUND: {
    code: 'BOTS_050',
    message: 'Provider key not found',
    httpStatus: 404,
  },
  /** A follow-up a bot promised (`check_back`), by id, that the bot does not hold. */
  FOLLOW_UP_NOT_FOUND: {
    code: 'BOTS_051',
    message: 'Follow-up not found',
    httpStatus: 404,
  },
  /** Google Places refused a bot's lookup for rate or quota, or too many lookups were waiting. */
  PLACES_RATE_LIMITED: {
    code: 'BOTS_052',
    message: 'Google Places is busy; try again shortly',
    httpStatus: 429,
  },
  /** A weather provider (AEMET, Open-Meteo, MET Norway) refusing `weather_forecast`'s reads for rate, or too many waiting. */
  WEATHER_RATE_LIMITED: {
    code: 'BOTS_053',
    message: 'The weather service is busy; try again shortly',
    httpStatus: 429,
  },
  /** A document edit for a bot that works on its host, which the host did not take (offline, busy, refused). */
  HOME_UNREACHABLE: {
    code: 'BOTS_054',
    message: 'The bot’s host could not take the change',
    httpStatus: 409,
  },
  /** A path the bot's home does not hold as a file (gone, a folder, outside the home), or a job it has no log of. */
  HOME_FILE_NOT_FOUND: {
    code: 'BOTS_055',
    message: 'No such file in the bot’s home',
    httpStatus: 404,
  },
  /** The Computer tab's read of a home whose host is offline, too old, or did not answer in time. */
  HOME_NOT_READABLE: {
    code: 'BOTS_056',
    message: 'The bot’s host could not be read',
    httpStatus: 503,
  },
  /** A skill to install whose source is not one Oppenheimer reads: not a GitHub folder's address, or an upload that is neither a zip nor a `SKILL.md`. */
  SKILL_SOURCE_INVALID: {
    code: 'BOTS_057',
    message: 'Not a skill source Oppenheimer can read',
    httpStatus: 422,
  },
  /** The skill's GitHub repository, ref or folder is not there, or is private. */
  SKILL_SOURCE_NOT_FOUND: {
    code: 'BOTS_058',
    message: 'The skill’s source was not found',
    httpStatus: 404,
  },
  /** GitHub could not be reached, or answered in a way Oppenheimer does not read. */
  SKILL_SOURCE_UNAVAILABLE: {
    code: 'BOTS_059',
    message: 'The skill’s source could not be read',
    httpStatus: 502,
  },
  /** GitHub refused the read for rate, or too many reads were waiting. */
  SKILL_SOURCE_RATE_LIMITED: {
    code: 'BOTS_060',
    message: 'GitHub is busy; try again shortly',
    httpStatus: 429,
  },
  /** The folder is not an installable skill: past a limit, no `SKILL.md`, a symlink, a binary, a path that leaves it. Its `refusal` says which. */
  SKILL_PACKAGE_REFUSED: {
    code: 'BOTS_061',
    message: 'This folder can’t be installed as a skill',
    httpStatus: 422,
  },
  /** An install whose scan needs Install anyway, sent without `acceptFindings`. */
  SKILL_FINDINGS_NOT_ACCEPTED: {
    code: 'BOTS_062',
    message: 'The scan found something to accept first',
    httpStatus: 422,
  },
  /** An install of a revision that is not what was previewed: the folder's commit moved, or the upload is another file. */
  SKILL_SOURCE_MOVED: {
    code: 'BOTS_063',
    message: 'The skill changed since it was read',
    httpStatus: 409,
  },
  /** A file an installed skill does not hold. */
  SKILL_FILE_NOT_FOUND: {
    code: 'BOTS_064',
    message: 'The skill has no such file',
    httpStatus: 404,
  },
} as const satisfies Record<string, ErrorDefinition>;
