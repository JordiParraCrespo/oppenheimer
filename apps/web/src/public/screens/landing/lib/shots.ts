/**
 * The screenshots in `public/imagery/console/`, each taken in both themes, at
 * the size they are served in, so the page holds their place while they load.
 */
export const SHOTS = {
  sessions: { width: 2400, height: 1500 },
  plan: { width: 2400, height: 1290 },
  inbox: { width: 2400, height: 1376 },
  bots: { width: 2400, height: 1500 },
  agents: { width: 1688, height: 940 },
  automations: { width: 1608, height: 1400 },
  analytics: { width: 1608, height: 1400 },
  'phone-session': { width: 780, height: 1688 },
  'phone-inbox': { width: 780, height: 1688 },
} as const;

export type Shot = keyof typeof SHOTS;
