import { z } from 'zod';

/**
 * The client-facing capabilities of this deployment, resolved from config once
 * at boot; `DeploymentCapabilities` says what `false` means.
 *
 * Deliberately a subset of the full registry: only `CLIENT_CAPABILITIES`, the
 * ones a client hides or shows UI for, belong on this public wire response. The
 * rest stay in the startup log and the in-process `CapabilitiesService`.
 */
export const capabilitiesResponseSchema = z
  .object({
    google_oauth: z.boolean().meta({ description: 'Sign-in with Google is configured.' }),
    github_oauth: z.boolean().meta({ description: 'Sign-in with GitHub is configured.' }),
    github_app: z.boolean().meta({ description: 'The sessions GitHub App is configured.' }),
    google_calendar: z
      .boolean()
      .meta({ description: 'Plan’s calendar can connect a Google Calendar.' }),
    gmail: z.boolean().meta({ description: 'A person can connect their Gmail for their bots.' }),
    hosts: z
      .boolean()
      .meta({ description: 'Host pairing is configured (the runner release settings).' }),
    bot_providers: z
      .boolean()
      .meta({ description: 'A workspace can store model provider keys, which bots run on.' }),
    session_previews: z.boolean().meta({
      description: "A session's dev server can be opened in the console (a preview domain).",
    }),
    github_app_install_url: z.string().nullable().meta({
      description:
        "Where Connect GitHub sends the browser, built from the App's slug. `null` when no App is configured — a console must not offer an install page that does not exist. Served here so the browser needs no copy of the slug.",
      example: 'https://github.com/apps/oppenheimer/installations/new',
    }),
    visual_frame_url: z.string().nullable().meta({
      description:
        "The page a visual's HTML runs in, on an origin of its own under the preview domain; the console frames it. `null` when no preview domain is configured.",
      example: 'https://visuals.previews.example.com/',
    }),
    session_unattended_after_minutes: z.number().meta({
      description:
        'How many minutes a live session sits quiet before the Inbox lists it as unattended (`SESSION_UNATTENDED_AFTER_MINUTES`, 10 by default).',
      example: 10,
    }),
  })
  .meta({ id: 'CapabilitiesResponseDto' });
