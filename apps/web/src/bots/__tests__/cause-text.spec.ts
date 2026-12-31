import { BOT_STEP_CAUSES, type BotStepCause } from '@oppenheimer/shared/schemas/bot-step-cause';
import es from '@oppenheimer/translations/es/index.json';
import i18next, { type TFunction } from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';
import { causeText } from '../lib/cause-text';

/**
 * Why a call failed, in the reader's language. What breaks this: an English
 * reason in a Spanish chat, a limit that lifts at another clock's time, or a
 * provider's own words, which have no code, drawn as nothing.
 */
describe('causeText', () => {
  let t: TFunction;
  beforeAll(async () => {
    t = await i18next.createInstance().init({
      lng: 'es',
      resources: { es: { translation: es } },
      interpolation: { escapeValue: false },
    });
  });
  const said = (cause: BotStepCause) => causeText({ reason: 'English', cause }, t, () => '15:05');

  it('says the code’s words with what they name', () => {
    expect(said({ code: 'exitCode', values: { exit: '1' } })).toBe('Código de salida 1');
  });

  it('says what a host refused with, inside what it did', () => {
    const because = { code: 'EXEC_001' as const, values: {} };
    expect(said({ code: 'hostRefused', values: { host: 'build-02' }, because })).toBe(
      'build-02 lo rechazó: este host tiene desactivado ejecutar comandos',
    );
  });

  it('says when a limit lifts in the reader’s own time', () => {
    const values = { system: 'Gmail', until: '2026-12-31T14:05:00.000Z' };
    expect(said({ code: 'rateLimited', values })).toContain('hasta las 15:05');
  });

  it('keeps a system’s own words, which have no code, and nothing where none were stored', () => {
    expect(causeText({ reason: 'Google Places answered 500' }, t, String)).toBe(
      'Google Places answered 500',
    );
    expect(causeText({}, t, String)).toBeNull();
  });

  it.each(BOT_STEP_CAUSES)('has words for %s', (code) => {
    expect(said({ code, values: {} })).not.toContain('bots.chat.cause');
  });
});
