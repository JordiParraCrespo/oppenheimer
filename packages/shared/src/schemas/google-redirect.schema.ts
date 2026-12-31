import { z } from 'zod';

/** What Google puts on the redirect that ends a consent, whichever product was connected. */
export const googleRedirectFields = {
  code: z.string().min(1).max(2048),
  state: z.string().min(1).max(256),
};
