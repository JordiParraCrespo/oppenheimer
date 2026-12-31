import { WHATSAPP_ACCOUNT_STATUSES } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** One of the caller's linked WhatsApp numbers, as Settings lists it. Never its keys: the host keeps them. */
export const whatsappAccountResponseSchema = z
  .object({
    id: uuidSchema,
    hostId: uuidSchema.meta({ description: 'The host whose runner holds the linked device.' }),
    label: z
      .string()
      .meta({ description: 'What the person and their bots call the number.', example: 'Spare' }),
    status: z.enum(WHATSAPP_ACCOUNT_STATUSES).meta({
      description:
        'The device as its host last reported it: `pairing` shows a QR code to scan, `connected` is online, `logged_out` and `unlinked` offer Pair again.',
    }),
    hostOnline: z.boolean().meta({
      description: 'Whether the host’s runner is connected now; nothing moves while it is not.',
    }),
    phone: z.string().nullable().meta({
      description: 'The paired number’s JID, once paired.',
      example: '34600111222@s.whatsapp.net',
    }),
    displayName: z.string().nullable().meta({
      description: 'The paired account’s own WhatsApp name. Null until its host has reported it.',
    }),
    qr: z.string().nullable().meta({
      description:
        'While pairing, the QR code’s text, to draw and scan from the phone’s Linked devices.',
    }),
    qrExpiresAt: instantSchema.nullable().meta({
      description:
        'When the QR code stops working; null while there is none to scan, and when the host gave no time.',
    }),
    statusReason: z.string().nullable().meta({
      description:
        'Why the device is logged out or unlinked, in the host’s words. Null while it pairs, connects or is connected, and when the host gave no reason.',
    }),
    disconnectedAt: instantSchema.nullable().meta({
      description:
        'When the paired number was lost (logged out, or unlinked on its host). Null while it is linked, and for a number never paired.',
    }),
    answeringBotId: uuidSchema.nullable().meta({
      description:
        'The caller’s Oppenheimer bot that answers them on this number by default; null while none does. "Name: …" in the chat switches to another of their bots.',
    }),
    ownerNumber: z.string().nullable().meta({
      description:
        'The owner’s own number, confirmed by the code it received; the only number this one answers. Null until confirmed.',
      example: '+34600111222',
    }),
    ownerPendingNumber: z.string().nullable().meta({
      description:
        'The number a code was sent to, waiting for the code to be entered. Null while no code is waiting.',
      example: '+34600111222',
    }),
    ownerCodeExpiresAt: instantSchema
      .nullable()
      .meta({ description: 'When the waiting code stops working. Null while no code is waiting.' }),
    ownerMovedAt: instantSchema.nullable().meta({
      description:
        'When WhatsApp said the owner’s number moved to another phone since they were last confirmed: their messages are held and nothing is sent to them until they confirm it is them (`POST …/owner/trust`). Null while it has not.',
    }),
    linkedAt: instantSchema.meta({ description: 'When it was first linked.' }),
  })
  .meta({ id: 'WhatsappAccountResponseDto' });
