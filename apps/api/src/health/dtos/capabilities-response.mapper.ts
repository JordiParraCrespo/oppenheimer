import {
  type ClientCapabilities,
  type ClientDeployment,
  visualFrameOrigin,
} from '@oppenheimer/shared';

/** What the links and the threshold are built from, as configured. */
export interface DeploymentSettings {
  githubAppSlug: string | undefined;
  previewBaseUrl: string | undefined;
  unattendedAfterMinutes: number;
}

export class CapabilitiesResponseMapper {
  /**
   * Each link is gated on its capability, not on the setting it is built
   * from: the GitHub App is only usable when all six of its settings are
   * present, and a link offered without them fails after the reader has left
   * for GitHub.
   */
  static toResponse(flags: ClientCapabilities, settings: DeploymentSettings): ClientDeployment {
    const { githubAppSlug, previewBaseUrl, unattendedAfterMinutes } = settings;
    return {
      ...flags,
      github_app_install_url:
        flags.github_app && githubAppSlug
          ? `https://github.com/apps/${githubAppSlug}/installations/new`
          : null,
      visual_frame_url:
        flags.session_previews && previewBaseUrl ? `${visualFrameOrigin(previewBaseUrl)}/` : null,
      session_unattended_after_minutes: unattendedAfterMinutes,
    };
  }
}
