import { ApiProperty } from '@nestjs/swagger';
import type { ClientDeployment } from '@oppenheimer/shared';

/**
 * The client-facing capabilities of this deployment, resolved from config once
 * at boot; `DeploymentCapabilities` says what `false` means.
 *
 * Deliberately a subset of the full registry: only `CLIENT_CAPABILITIES`, the
 * ones a client hides or shows UI for, belong on this public wire response. The
 * rest stay in the startup log and the in-process `CapabilitiesService`.
 */
export class CapabilitiesResponseDto implements ClientDeployment {
  @ApiProperty({ description: 'Sign-in with Google is configured.' })
  google_oauth!: boolean;

  @ApiProperty({ description: 'Sign-in with GitHub is configured.' })
  github_oauth!: boolean;

  @ApiProperty({ description: 'The sessions GitHub App is configured.' })
  github_app!: boolean;

  @ApiProperty({ description: 'Plan’s calendar can connect a Google Calendar.' })
  google_calendar!: boolean;

  @ApiProperty({ description: 'A person can connect their Gmail for their bots.' })
  gmail!: boolean;

  @ApiProperty({ description: 'Host pairing is configured (the runner release settings).' })
  hosts!: boolean;

  @ApiProperty({ description: 'A workspace can store model provider keys, which bots run on.' })
  bot_providers!: boolean;

  @ApiProperty({
    description: "A session's dev server can be opened in the console (a preview domain).",
  })
  session_previews!: boolean;

  @ApiProperty({
    nullable: true,
    type: String,
    example: 'https://github.com/apps/oppenheimer/installations/new',
    description:
      "Where Connect GitHub sends the browser, built from the App's slug. `null` when no App is configured — a console must not offer an install page that does not exist. Served here so the browser needs no copy of the slug.",
  })
  github_app_install_url!: string | null;

  @ApiProperty({
    nullable: true,
    type: String,
    example: 'https://visuals.previews.example.com/',
    description:
      "The page a visual's HTML runs in, on an origin of its own under the preview domain; the console frames it. `null` when no preview domain is configured.",
  })
  visual_frame_url!: string | null;

  @ApiProperty({
    example: 10,
    description:
      'How many minutes a live session sits quiet before the Inbox lists it as unattended (`SESSION_UNATTENDED_AFTER_MINUTES`, 10 by default).',
  })
  session_unattended_after_minutes!: number;
}
