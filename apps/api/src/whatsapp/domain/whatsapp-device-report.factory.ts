import type { WhatsappStateMessage } from '@oppenheimer/shared/protocol';
import { type WhatsappDeviceReport } from './whatsapp-account.entity';

/** The host's `whatsapp.state`, as the aggregate takes it. */
export function deviceReportOf(message: WhatsappStateMessage): WhatsappDeviceReport {
  return {
    state: message.state,
    ...(message.qr ? { qr: message.qr } : {}),
    ...(message.qrExpiresAt ? { qrExpiresAt: new Date(message.qrExpiresAt) } : {}),
    ...(message.phone ? { phone: message.phone } : {}),
    ...(message.name ? { name: message.name } : {}),
    ...(message.reason ? { reason: message.reason } : {}),
  };
}
