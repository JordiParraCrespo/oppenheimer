import { BOT_STEP_CAUSES, type BotStepCause } from '@oppenheimer/shared/schemas/bot-step-cause';
import es from '@oppenheimer/translations/es/index.json';
import i18next, { type TFunction } from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';
import { causeText, chatCauseFormat } from '../lib/cause-text';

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
  const format = { time: () => '15:05', day: () => '1 ene 2027' };
  const said = (cause: BotStepCause) => causeText({ reason: 'English', cause }, t, format);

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
    expect(said({ code: 'rateLimited', values })).toContain('(hasta: 15:05)');
  });

  it('writes a time and a date in the reader’s own way', () => {
    const at = new Date(2027, 0, 1, 15, 5);
    expect(chatCauseFormat('es').time(at)).toBe('15:05');
    expect(chatCauseFormat('es').day(at)).toBe('1 ene 2027');
  });

  it('says a day as a date', () => {
    const cause = {
      code: 'freeSearchesUsed' as const,
      values: { day: '2027-01-01T08:00:00.000Z' },
    };
    expect(said(cause)).toBe('Las búsquedas gratuitas del mes están agotadas hasta el 1 ene 2027');
  });

  // What breaks this: "SESSIONS_010: Host offline." in a Spanish chat.
  it('says an error of ours as the console says its code, and in its own words when it has none', () => {
    const cause = (error: string) => ({ code: 'catalogError' as const, values: { error } });
    expect(said(cause('SESSIONS_010'))).toBe(es.errors.byCode.SESSIONS_010);
    expect(said(cause('NEW_999'))).toBe('English');
  });

  it('keeps a system’s own words, which have no code, and nothing where none were stored', () => {
    expect(causeText({ reason: 'Google Places answered 500' }, t, format)).toBe(
      'Google Places answered 500',
    );
    expect(causeText({}, t, format)).toBeNull();
  });

  it.each(BOT_STEP_CAUSES)('has words for %s', (code) => {
    expect(said({ code, values: {} })).not.toContain('bots.chat.cause');
  });
});
