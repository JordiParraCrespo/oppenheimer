export const BOT_TURN_REPOSITORY = Symbol('BOT_TURN_REPOSITORY');
export const BOT_MESSAGE_REPOSITORY = Symbol('BOT_MESSAGE_REPOSITORY');
export const BOT_APPROVAL_REPOSITORY = Symbol('BOT_APPROVAL_REPOSITORY');
/** The cards of questions a bot puts to its owner (`ask_user`). */
export const BOT_QUESTION_REPOSITORY = Symbol('BOT_QUESTION_REPOSITORY');
/** The forms a bot asks its owner to fill (`ask_form`). */
export const BOT_FORM_REPOSITORY = Symbol('BOT_FORM_REPOSITORY');
/** Each bot's latest line to the person (`notify`). */
export const BOT_NOTICE_REPOSITORY = Symbol('BOT_NOTICE_REPOSITORY');
export const BOT_STREAM = Symbol('BOT_STREAM');
/** The engines a turn runs on (`@oppenheimer/backend-agents`), bound once per process. */
export const BOT_ENGINE = Symbol('BOT_ENGINE');
export const WEB_PAGE = Symbol('WEB_PAGE');
export const WEATHER_FORECAST = Symbol('WEATHER_FORECAST');
export const WORLD_WEATHER_FORECAST = Symbol('WORLD_WEATHER_FORECAST');
export const WEATHER_LOCATOR = Symbol('WEATHER_LOCATOR');
/** Local businesses on Google Places, read-only (`places_search`, `place_details`). */
export const PLACES = Symbol('PLACES');
/** Bots' Google Places calls counted per month, kept within Google's free calls. */
export const PLACES_USAGE_REPOSITORY = Symbol('PLACES_USAGE_REPOSITORY');
export const OWNER_HOSTS = Symbol('OWNER_HOSTS');
export const BOT_CONVERSATION_SUMMARY_REPOSITORY = Symbol('BOT_CONVERSATION_SUMMARY_REPOSITORY');
/** What is said to a bot, apart from its turns: Clear history's deletes, joined into the turn repository's transaction. */
export const BOT_CONVERSATION_REPOSITORY = Symbol('BOT_CONVERSATION_REPOSITORY');
export const BOT_ATTACHMENT_REPOSITORY = Symbol('BOT_ATTACHMENT_REPOSITORY');
/** A chat image's bytes, in the deployment's storage. */
export const BOT_ATTACHMENT_FILES = Symbol('BOT_ATTACHMENT_FILES');
/** What sessions each bot follows. */
export const BOT_SUBSCRIPTION_REPOSITORY = Symbol('BOT_SUBSCRIPTION_REPOSITORY');
/** Where a bot's hand-off is owed its stall check. */
export const BOT_STALL_CHECKS = Symbol('BOT_STALL_CHECKS');
/** Where a turn that ended is owed its skill review. */
export const BOT_SKILL_REVIEWS = Symbol('BOT_SKILL_REVIEWS');
/** Where a bot is owed its daily skill curation. */
export const BOT_SKILL_CURATIONS = Symbol('BOT_SKILL_CURATIONS');
/** The follow-ups bots promised with `check_back`, and the jobs that check them. */
export const BOT_FOLLOW_UP_REPOSITORY = Symbol('BOT_FOLLOW_UP_REPOSITORY');
export const BOT_GOAL_REPOSITORY = Symbol('BOT_GOAL_REPOSITORY');
export const BOT_LOOP_REPOSITORY = Symbol('BOT_LOOP_REPOSITORY');
export const BOT_USAGE_REPOSITORY = Symbol('BOT_USAGE_REPOSITORY');
/** The bots' ledger read over a range, for Analytics: what they did and spent, kept past a cleared chat. */
export const BOT_LEDGER_READER = Symbol('BOT_LEDGER_READER');
/** The bots' tools as Settings → Permissions offers them, for Analytics: which a person can allow. */
export const BOT_TOOL_CATALOG = Symbol('BOT_TOOL_CATALOG');
/** A bot's tool settings and standing grants. */
export const BOT_TOOL_PERMISSION_REPOSITORY = Symbol('BOT_TOOL_PERMISSION_REPOSITORY');
/** A bot's plain-language permission rules. */
export const BOT_PERMISSION_RULE_REPOSITORY = Symbol('BOT_PERMISSION_RULE_REPOSITORY');
/** Each bot's latest dream of its memory, and what undoing it puts back. */
export const BOT_MEMORY_DREAM_REPOSITORY = Symbol('BOT_MEMORY_DREAM_REPOSITORY');
/** The readers of a turn's pending opening media, one per kind (`BotOpeningMediaReaderPort`). */
export const BOT_OPENING_MEDIA_READERS = Symbol('BOT_OPENING_MEDIA_READERS');

/**
 * The way to a bot's home host (`HostTurnTransport`): runs a turn there as
 * Claude Code over the runner link. Bound by `LinksModule`.
 */
export const BOT_HOST_TURNS = Symbol('BOT_HOST_TURNS');

/** The Claude Code conversation each chat continues on each host (`BotHostConversationRepositoryPort`). */
export const BOT_HOST_CONVERSATION_REPOSITORY = Symbol('BOT_HOST_CONVERSATION_REPOSITORY');
