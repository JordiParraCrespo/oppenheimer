export const AUTOMATION_REPOSITORY = Symbol('AUTOMATION_REPOSITORY');
export const AUTOMATION_RUN_REPOSITORY = Symbol('AUTOMATION_RUN_REPOSITORY');
/** The runs counted by day, for Analytics (`AutomationRunCountReader`). */
export const AUTOMATION_RUN_COUNT_READER = Symbol('AUTOMATION_RUN_COUNT_READER');
/** The run a session was started for (`SessionRunReader`). */
export const SESSION_RUN_READER = Symbol('SESSION_RUN_READER');
export const AUTOMATION_SETTINGS_REPOSITORY = Symbol('AUTOMATION_SETTINGS_REPOSITORY');
export const AUTOMATION_WEBHOOK_REPOSITORY = Symbol('AUTOMATION_WEBHOOK_REPOSITORY');
/** Seals a routine webhook's signing secret under `BOTS_PROVIDER_KEY`. */
export const WEBHOOK_SECRET_SEALER = Symbol('WEBHOOK_SECRET_SEALER');
