/** The sessions the page's pictures show, the same ones in each. */
export const EXAMPLE_SESSIONS = [
  { key: 'export', agent: 'claude-code', branch: 'invoices-csv-export', status: 'working' },
  { key: 'auth', agent: 'codex', branch: 'flaky-auth-test', status: 'needsYou' },
  { key: 'webhooks', agent: 'opencode', branch: 'webhook-rate-limits', status: 'working' },
  { key: 'settings', agent: 'grok', branch: 'settings-dark-mode', status: 'done' },
] as const;

/** How each status reads as a run state's dot. */
export const EXAMPLE_STATE = {
  working: 'running',
  needsYou: 'needs-input',
  done: 'completed',
} as const;
