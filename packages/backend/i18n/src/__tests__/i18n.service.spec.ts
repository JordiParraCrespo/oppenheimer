import { describe, expect, it } from 'vitest';
import { I18nService } from '../i18n.service';

const bundles = {
  en: {
    inbox: { greeting: 'Hello {{name}}' },
  },
  es: {
    inbox: { greeting: 'Hola {{name}}' },
  },
};

const NOW = new Date('2026-08-08T12:00:00Z');

function service() {
  return new I18nService({
    bundles,
    defaultLocale: 'en',
    defaultTimeZone: 'UTC',
    onMissingKey: () => {},
    now: () => NOW,
  });
}

describe('I18nService', () => {
  it('binds a formatter to one locale so two readers cannot be mixed', () => {
    const subject = service();
    expect(subject.for('en').t('inbox.greeting', { name: 'Adri' })).toBe('Hello Adri');
    expect(subject.for('es').t('inbox.greeting', { name: 'Adri' })).toBe('Hola Adri');
  });

  it('counts a relative time from its own clock', () => {
    const twoHoursAgo = new Date('2026-08-08T10:00:00Z');
    expect(service().for('en').format(twoHoursAgo, 'relative')).toBe('2 hours ago');
  });

  it('formats in the bound timezone', () => {
    const subject = service();
    const lateNight = new Date('2026-08-07T23:30:00Z');
    expect(subject.for('en', 'UTC').format(lateNight, 'date')).toBe('Aug 7, 2026');
    expect(subject.for('en', 'Europe/Madrid').format(lateNight, 'date')).toBe('Aug 8, 2026');
  });
});
