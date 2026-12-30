import type { TFunction } from 'i18next';
import type { OwnerStep } from './owner-row';

/**
 * What the "Your number" row says about the step it is on: nothing while a
 * new number is being typed over one, that none is set, the number the code
 * went to and until when it works, that it expired, or the confirmed number,
 * with WhatsApp's word that it moved to another phone.
 */
export function ownerLine(
  owner: {
    step: OwnerStep;
    changing: boolean;
    /** The number the code was sent to. */
    pending: string;
    /** When that code stops working, as a time of day. */
    time: string;
    number: string | null;
    moved: boolean;
  },
  t: TFunction,
): string | null {
  switch (owner.step) {
    case 'number':
      return owner.changing ? null : t('settings.whatsapp.owner.none');
    case 'code':
      return t('settings.whatsapp.owner.codeSent', { number: owner.pending, time: owner.time });
    case 'expired':
      return t('settings.whatsapp.owner.expired', { number: owner.pending });
    case 'confirmed':
      return t(
        owner.moved ? 'settings.whatsapp.owner.moved' : 'settings.whatsapp.owner.confirmed',
        { number: owner.number },
      );
  }
}
