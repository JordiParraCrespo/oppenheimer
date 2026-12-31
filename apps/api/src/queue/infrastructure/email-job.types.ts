import { z } from 'zod';

/**
 * What each queued email carries. These read jobs already in Redis, written by
 * an older release or a producer outside this module, so they ask only for what
 * the email cannot be written without: a field the copy has a fallback for
 * reads as `null` when it is absent or malformed, any other key is ignored, and
 * a link or an address is not checked for its format.
 */
const required = z.string().min(1);
const optional = required.nullable().catch(null);

const recipient = z.object({
  to: required,
  /** The recipient's user id, when the producer knows it: resolves their saved locale. */
  userId: required.brand<'UserId'>().nullable().catch(null),
});

export const linkEmailJobSchema = recipient.extend({ url: required });

export const welcomeEmailJobSchema = recipient.extend({ name: required });

export const invitationEmailJobSchema = recipient.extend({
  organizationName: required,
  inviterName: required,
  role: required,
  url: required,
});

export const hostPairedEmailJobSchema = recipient.extend({
  hostId: required,
  hostName: required,
  hostname: optional,
  os: optional,
  fingerprint: required,
  url: required,
});

const network = z.object({ city: optional, countryCode: optional, asnOrg: optional });

export const hostNetworkChangedEmailJobSchema = recipient.extend({
  hostId: required,
  hostName: required,
  fromNetwork: network,
  toNetwork: network.extend({ ip: required }),
  url: required,
});

export type EmailRecipient = z.output<typeof recipient>;
export type LinkEmailJob = z.output<typeof linkEmailJobSchema>;
export type WelcomeEmailJob = z.output<typeof welcomeEmailJobSchema>;
export type InvitationEmailJob = z.output<typeof invitationEmailJobSchema>;
export type HostPairedEmailJob = z.output<typeof hostPairedEmailJobSchema>;
export type HostNetworkChangedEmailJob = z.output<typeof hostNetworkChangedEmailJobSchema>;
export type EmailJobNetwork = z.output<typeof network>;
