import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { ownerLine } from '../whatsapp-owner-row/lib/owner-line';

const t = ((key: string, words?: object) =>
  words ? `${key} ${Object.values(words).join(' ')}` : key) as unknown as TFunction;

const owner = {
  changing: false,
  pending: '+34 600',
  time: '10:15',
  number: '+34 700',
  moved: false,
};

/** Each step names its own number: the one a code went to, or the one that is answered. */
describe('ownerLine', () => {
  it('says none is set, and nothing while a new number is typed over one', () => {
    expect(ownerLine({ ...owner, step: 'number' }, t)).toBe('settings.whatsapp.owner.none');
    expect(ownerLine({ ...owner, step: 'number', changing: true }, t)).toBeNull();
  });

  it('names the number the code went to, until when, and that it expired', () => {
    expect(ownerLine({ ...owner, step: 'code' }, t)).toBe(
      'settings.whatsapp.owner.codeSent +34 600 10:15',
    );
    expect(ownerLine({ ...owner, step: 'expired' }, t)).toBe(
      'settings.whatsapp.owner.expired +34 600',
    );
  });

  it('names the confirmed number, and says when it moved to another phone', () => {
    expect(ownerLine({ ...owner, step: 'confirmed' }, t)).toBe(
      'settings.whatsapp.owner.confirmed +34 700',
    );
    expect(ownerLine({ ...owner, step: 'confirmed', moved: true }, t)).toBe(
      'settings.whatsapp.owner.moved +34 700',
    );
  });
});
