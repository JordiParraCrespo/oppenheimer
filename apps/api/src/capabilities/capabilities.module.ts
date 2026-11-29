import { Global, Logger, Module, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CapabilitiesService } from '@oppenheimer/backend-core';
import type { DeploymentCapabilities } from '@oppenheimer/shared';
import { botsProviderKeyOf, placesLookupIsConfigured } from '../config/bots.config';
import { calendarTokenKeyOf } from '../config/calendar.config';
import { cloudAgentsSealKeyOf } from '../config/cloud-agents.config';
import { emailDeliveryIsConfigured } from '../config/email.config';
import { hostsAreConfigured, ipGeolocationIsConfigured } from '../config/hosts.config';
import { mailTokenKeyOf } from '../config/mail.config';
import { previewsAreConfigured } from '../config/relay.config';
import { sessionNamerIsConfigured } from '../config/sessions.config';
import { slackTokenKeyOf } from '../config/slack.config';
import { speechKeyIsConfigured, speechSynthesisIsConfigured } from '../config/voice.config';

/**
 * Whether the sessions GitHub App is usable on this deployment. All six values are
 * needed together (the id and key to mint tokens, the OAuth pair to prove an
 * installation claim, the webhook secret to trust a suspension, the slug the console
 * builds the install link from), so a partial set is off.
 *
 * The one predicate: the GitHub adapter asks the `github_app` capability rather
 * than checking keys of its own (see `GithubRestAdapter.isConfigured`).
 */
export function hasGithubApp(configService: ConfigService): boolean {
  return Boolean(
    configService.get('githubApp.appId') &&
      configService.get('githubApp.privateKey') &&
      configService.get('githubApp.webhookSecret') &&
      configService.get('githubApp.clientId') &&
      configService.get('githubApp.clientSecret') &&
      configService.get('githubApp.slug'),
  );
}

/**
 * Resolves this deployment's optional capabilities from config, once at boot.
 *
 * A capability is on only when everything it needs is actually present — a
 * missing optional key removes a feature, it never throws. Required settings (database,
 * `BETTER_AUTH_SECRET`) are the opposite and are not listed here: they fail
 * boot loudly in their config schemas.
 */
export function resolveCapabilities(configService: ConfigService): DeploymentCapabilities {
  return {
    google_oauth: Boolean(
      configService.get('oauth.google.clientId') && configService.get('oauth.google.clientSecret'),
    ),
    github_oauth: Boolean(
      configService.get('oauth.github.clientId') && configService.get('oauth.github.clientSecret'),
    ),
    github_app: hasGithubApp(configService),
    s3_storage:
      configService.get('storage.provider') === 's3' &&
      Boolean(
        configService.get('storage.s3AccessKeyId') &&
          configService.get('storage.s3SecretAccessKey'),
      ),
    // The same predicate the host routes refuse on, called rather than
    // re-derived, so the capability never says yes while every route answers
    // HOSTS_004.
    hosts: hostsAreConfigured(configService),
    // A configured LLM provider and a model, the condition `SessionNamingResolver`
    // checks. Without it sessions are named from their prompt's words, a
    // supported configuration; this answers "why are titles never a model's"
    // from the log.
    session_namer: sessionNamerIsConfigured(configService),
    // A database on disk to place a host's network with. Without it networks
    // are recorded by address only, and no new-network email can be judged.
    ip_geolocation: ipGeolocationIsConfigured(configService),
    // The Google sign-in client and a valid sealing key, which is all the
    // calendar's Google layer needs.
    google_calendar: Boolean(
      configService.get('oauth.google.clientId') &&
        configService.get('oauth.google.clientSecret') &&
        calendarTokenKeyOf(configService.get<string>('calendar.tokenKey')),
    ),
    // The same Google client and a valid key for Gmail's refresh tokens.
    gmail: Boolean(
      configService.get('oauth.google.clientId') &&
        configService.get('oauth.google.clientSecret') &&
        mailTokenKeyOf(configService.get<string>('mail.tokenKey')),
    ),
    // A valid sealing key for a person's cloud agent vendor keys.
    cloud_agents: Boolean(cloudAgentsSealKeyOf(configService.get<string>('cloudAgents.sealKey'))),
    // A valid sealing key for bots' Slack app tokens: the same predicate the
    // connect route refuses on (`SLACK_003`).
    slack: Boolean(slackTokenKeyOf(configService.get<string>('slack.tokenKey'))),
    // A valid sealing key for the workspaces' model provider keys.
    bot_providers: Boolean(botsProviderKeyOf(configService.get<string>('bots.providerKey'))),
    // A Google Places key: bots' `places_search` and `place_details`, which
    // refuse without one and send the bot to web search.
    places_lookup: placesLookupIsConfigured(configService),
    // The deployment's own speech-to-text server. A workspace signed in to
    // ChatGPT dictates without it; this is every other workspace's way in.
    voice_transcription: speechKeyIsConfigured(configService),
    // The deployment's own text-to-speech server: bots' WhatsApp voice notes.
    voice_synthesis: speechSynthesisIsConfigured(configService),
    // A domain to serve sessions' previews on. The same predicate the preview
    // routes refuse on, so the Browser tab is never offered to fail.
    session_previews: previewsAreConfigured(configService),
    // The `console` provider only prints to stdout — that is not delivery.
    // Without it no address can be verified, so issuing a credential does not
    // wait for one (`mayIssueCredential`).
    email_delivery: emailDeliveryIsConfigured({
      provider: configService.get('email.provider'),
      smtpHost: configService.get('email.smtpHost'),
      resendApiKey: configService.get('email.resendApiKey'),
    }),
  };
}

/**
 * Global so any module can ask "does this deployment have X?" through
 * `CapabilitiesService` instead of re-deriving it from raw config keys.
 */
@Global()
@Module({
  providers: [
    {
      provide: CapabilitiesService,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) =>
        new CapabilitiesService(resolveCapabilities(configService)),
    },
  ],
  exports: [CapabilitiesService],
})
export class CapabilitiesModule implements OnApplicationBootstrap {
  private readonly logger = new Logger('Capabilities');

  constructor(private readonly capabilities: CapabilitiesService) {}

  onApplicationBootstrap(): void {
    // One line, first thing after boot, answering "what can this deployment
    // do" — so a self-hoster learns a provider is off from the log, not from
    // a dead button or an opaque provider-side error.
    this.logger.log(`Deployment capabilities: ${this.capabilities.describe()}`);
  }
}
