import type {
  ActionEmailParams,
  EmailVerificationEmailParams,
  InvitationEmailParams,
  PasswordResetEmailParams,
  WelcomeEmailParams,
} from '@oppenheimer/backend-email';
import type { LocalizedFormatter } from '@oppenheimer/backend-i18n';
import type {
  EmailJobNetwork,
  HostNetworkChangedEmailJob,
  HostPairedEmailJob,
  InvitationEmailJob,
  LinkEmailJob,
  WelcomeEmailJob,
} from './infrastructure/email-job.types';

/**
 * The processor resolves one recipient locale, binds a formatter to it, and
 * hands both to this mapper. Templates therefore receive finished copy and do
 * not depend on Nest, the translation package, or whichever delivery provider
 * happens to be active. Copy lives under `emails.*` in `packages/translations`.
 */
export class EmailJobMapper {
  toPasswordReset(data: LinkEmailJob, t: LocalizedFormatter): PasswordResetEmailParams {
    return {
      ...this.securityFrame(t, 'passwordReset'),
      heading: t.t('emails.passwordReset.heading'),
      body: t.t('emails.passwordReset.body'),
      actionLabel: t.t('emails.passwordReset.action'),
      url: data.url,
      helperText: t.t('emails.passwordReset.helper'),
      fallbackLabel: t.t('emails.common.pasteLink'),
      closingText: t.t('emails.passwordReset.closing'),
      recipientEmail: data.to,
    };
  }

  toEmailVerification(data: LinkEmailJob, t: LocalizedFormatter): EmailVerificationEmailParams {
    return {
      ...this.securityFrame(t, 'emailVerification'),
      heading: t.t('emails.emailVerification.heading'),
      body: t.t('emails.emailVerification.body'),
      actionLabel: t.t('emails.emailVerification.action'),
      url: data.url,
      helperText: t.t('emails.emailVerification.helper'),
      fallbackLabel: t.t('emails.common.pasteLink'),
      closingText: t.t('emails.emailVerification.closing'),
      recipientEmail: data.to,
    };
  }

  /**
   * A machine was paired with the recipient's account. Only a prefix of the
   * fingerprint is shown: enough to compare with the `key` line of
   * `oppenheimer-runner status` on the machine, which prints the full value.
   * The machine line is the hostname and platform the runner reported, when it
   * reported them. The closing names the host id, for unpairing it through
   * the API (`DELETE /v1/hosts/:id`).
   */
  toHostPaired(data: HostPairedEmailJob, t: LocalizedFormatter): ActionEmailParams {
    const reported = [data.hostname, data.os].filter((value) => value !== null);
    const vars = {
      hostName: data.hostName,
      machine: reported.length > 0 ? reported.join(', ') : t.t('emails.hostPaired.unknownMachine'),
      fingerprint: data.fingerprint.slice(0, 16),
    };
    return {
      ...this.securityFrame(t, 'hostPaired', vars),
      heading: t.t('emails.hostPaired.heading'),
      body: t.t('emails.hostPaired.body', vars),
      actionLabel: t.t('emails.hostPaired.action'),
      url: data.url,
      helperText: t.t('emails.hostPaired.helper'),
      fallbackLabel: t.t('emails.common.pasteLink'),
      closingText: t.t('emails.hostPaired.closing', { hostId: data.hostId }),
      recipientEmail: data.to,
    };
  }

  /**
   * A host connected from another country or network operator. The two
   * places are what the IP database said at the time — "Barcelona, ES ·
   * Telefonica" — and DB-IP's licence asks for its attribution beside any
   * location it gave, so the helper line carries it.
   */
  toHostNetworkChanged(data: HostNetworkChangedEmailJob, t: LocalizedFormatter): ActionEmailParams {
    const unknown = t.t('emails.hostNetworkChanged.unknownPlace');
    const vars = {
      hostName: data.hostName,
      from: this.placeOf(data.fromNetwork, unknown),
      to: this.placeOf(data.toNetwork, unknown),
      ip: data.toNetwork.ip,
    };
    return {
      ...this.securityFrame(t, 'hostNetworkChanged', vars),
      heading: t.t('emails.hostNetworkChanged.heading'),
      body: t.t('emails.hostNetworkChanged.body', vars),
      actionLabel: t.t('emails.hostNetworkChanged.action'),
      url: data.url,
      helperText: `${t.t('emails.hostNetworkChanged.helper')} ${t.t('emails.hostNetworkChanged.attribution')}`,
      fallbackLabel: t.t('emails.common.pasteLink'),
      closingText: t.t('emails.hostNetworkChanged.closing', {
        hostId: data.hostId,
      }),
      recipientEmail: data.to,
    };
  }

  toWelcome(data: WelcomeEmailJob, t: LocalizedFormatter): WelcomeEmailParams {
    return {
      ...this.frame(t, 'welcome'),
      eyebrow: t.t('emails.welcome.eyebrow'),
      heading: t.t('emails.welcome.heading'),
      greeting: t.t('emails.welcome.greeting', { name: data.name }),
      body: t.t('emails.welcome.body'),
      supportText: t.t('emails.welcome.support'),
      signoff: t.t('emails.welcome.signoff'),
    };
  }

  toInvitation(data: InvitationEmailJob, t: LocalizedFormatter): InvitationEmailParams {
    const { organizationName, inviterName, role } = data;
    const vars = { organizationName, inviterName };
    const localizedRole = t.optional(`emails.invitation.roles.${role}`) ?? role;

    return {
      ...this.frame(t, 'invitation', vars),
      heroLabel: t.t('emails.invitation.hero'),
      heading: t.t('emails.invitation.heading', vars),
      body: t.t('emails.invitation.body'),
      inviterInitials: this.initials(inviterName),
      inviterLine: t.t('emails.invitation.inviterLine', vars),
      roleLine: t.t('emails.invitation.roleLine', { role: localizedRole }),
      benefitsTitle: t.t('emails.invitation.benefitsTitle'),
      benefits: [
        t.t('emails.invitation.benefitWorkspace'),
        t.t('emails.invitation.benefitCollaboration'),
        t.t('emails.invitation.benefitAccount'),
      ],
      actionLabel: t.t('emails.invitation.action'),
      url: data.url,
      expiryText: t.t('emails.invitation.helper', vars),
      fallbackLabel: t.t('emails.common.pasteLink'),
      ignoreText: t.t('emails.invitation.ignore'),
    };
  }

  private frame(
    t: LocalizedFormatter,
    template: 'welcome' | 'invitation',
    vars: Record<string, string> = {},
  ) {
    return {
      locale: t.locale,
      subject: t.t(`emails.${template}.subject`, vars),
      preview: t.t(`emails.${template}.preview`, vars),
      brandName: t.t('emails.common.brandName'),
      footer: t.t('emails.common.footer'),
    };
  }

  private securityFrame(
    t: LocalizedFormatter,
    template: 'passwordReset' | 'emailVerification' | 'hostPaired' | 'hostNetworkChanged',
    vars: Record<string, string> = {},
  ) {
    return {
      locale: t.locale,
      subject: t.t(`emails.${template}.subject`, vars),
      preview: t.t(`emails.${template}.preview`, vars),
      brandName: t.t('emails.common.brandName'),
      footer: `${t.t('emails.common.footer')}\n${t.t(`emails.${template}.footerNote`)}`,
    };
  }

  /** "Barcelona, ES · Telefonica", from whichever parts the database knew. */
  private placeOf(network: EmailJobNetwork, unknown: string): string {
    const where = [network.city, network.countryCode].filter(Boolean).join(', ');
    const place = [where, network.asnOrg].filter(Boolean).join(' · ');
    return place || unknown;
  }

  private initials(name: string): string {
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('');
  }
}
