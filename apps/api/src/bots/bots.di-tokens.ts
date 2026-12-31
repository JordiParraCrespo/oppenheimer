export const BOT_REPOSITORY = Symbol('BOT_REPOSITORY');
/** The workspace's bots by name, for a page that shows them (`BotNameReader`). */
export const BOT_NAME_READER = Symbol('BOT_NAME_READER');
export const BOT_GROUP_REPOSITORY = Symbol('BOT_GROUP_REPOSITORY');
export const BOT_DOCUMENT_REPOSITORY = Symbol('BOT_DOCUMENT_REPOSITORY');
export const BOT_MEMORY_FACT_REPOSITORY = Symbol('BOT_MEMORY_FACT_REPOSITORY');
/** What a person wrote about themselves for their bots (`PersonMemoryRepositoryPort`). */
export const PERSON_MEMORY_REPOSITORY = Symbol('PERSON_MEMORY_REPOSITORY');
/** What the chat keeps on a bot's own row, written on its transaction (`BotChatStateRepositoryPort`). */
export const BOT_CHAT_STATE_REPOSITORY = Symbol('BOT_CHAT_STATE_REPOSITORY');
/** A bot's facts rewritten by its dream, on the dream's transaction (`BotMemoryRewriteRepositoryPort`). */
export const BOT_MEMORY_REWRITE_REPOSITORY = Symbol('BOT_MEMORY_REWRITE_REPOSITORY');
export const BOT_SKILL_REPOSITORY = Symbol('BOT_SKILL_REPOSITORY');
export const MODEL_PROVIDER_CREDENTIAL_REPOSITORY = Symbol('MODEL_PROVIDER_CREDENTIAL_REPOSITORY');
export const PROVIDER_KEY_SEALER = Symbol('PROVIDER_KEY_SEALER');
/** A bot for a turn the worker runs (`BotTurnReader`). */
export const BOT_TURN_READER = Symbol('BOT_TURN_READER');
/** A bot by the host its home is on (`BotHomeReader`). */
export const BOT_HOME_READER = Symbol('BOT_HOME_READER');
/** A bot's documents, for a turn the worker runs (`BotDocumentReader`). */
export const BOT_DOCUMENT_READER = Symbol('BOT_DOCUMENT_READER');
/** What a bot keeps in mind, for a turn or a dream the worker runs (`BotMemoryFactReader`). */
export const BOT_MEMORY_FACT_READER = Symbol('BOT_MEMORY_FACT_READER');
/** Whether the workspace has a provider's key, never the key (`ModelProviderKeyReader`). */
export const MODEL_PROVIDER_KEY_READER = Symbol('MODEL_PROVIDER_KEY_READER');
/** The bot an `/bots/:id` route acts on, through the caller's scope (`BotLookupPort`). */
export const BOT_LOOKUP = Symbol('BOT_LOOKUP');
/** Signing in to ChatGPT and refreshing what it hands back (`ChatgptAuthPort`). */
export const CHATGPT_AUTH = Symbol('CHATGPT_AUTH');
/** The credential a turn runs on, whatever its provider takes (`TurnCredentialsPort`). */
export const TURN_CREDENTIALS = Symbol('TURN_CREDENTIALS');
/** The workspace's utility model choice (`UtilityModelSettingsRepositoryPort`). */
export const UTILITY_MODEL_SETTINGS_REPOSITORY = Symbol('UTILITY_MODEL_SETTINGS_REPOSITORY');
/** The model a workspace's titles and briefs run on (`UtilityLlmPort`). */
export const UTILITY_LLM = Symbol('UTILITY_LLM');
/** The bot engine a workspace's utility calls run through on its own credential. */
export const UTILITY_ENGINE = Symbol('UTILITY_ENGINE');
/** A bot's documents written into its home on its host (`BotHomeFilesPort`). */
export const BOT_HOME_FILES = Symbol('BOT_HOME_FILES');
/** Where a bot's home is kept off its host, to move with it (`BotHomeBundlesPort`). */
export const BOT_HOME_BUNDLES = Symbol('BOT_HOME_BUNDLES');
