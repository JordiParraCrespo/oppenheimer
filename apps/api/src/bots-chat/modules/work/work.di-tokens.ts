/** What sessions each bot follows. */
export const BOT_SUBSCRIPTION_REPOSITORY = Symbol('BOT_SUBSCRIPTION_REPOSITORY');
/** Each bot's latest line to the person (`notify`). */
export const BOT_NOTICE_REPOSITORY = Symbol('BOT_NOTICE_REPOSITORY');
/** Where a bot's hand-off is owed its stall check. */
export const BOT_STALL_CHECKS = Symbol('BOT_STALL_CHECKS');
