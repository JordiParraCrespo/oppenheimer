import { CalendarConnectionResponseMapper } from '../dtos/calendar-connection-response.mapper';

it('answers a started connection with where to consent, and until when', () => {
  expect(
    new CalendarConnectionResponseMapper().toStartResponse({
      url: 'https://google.test/o',
      expiresAt: new Date('2026-12-01T18:00:00Z'),
    }),
  ).toEqual({ url: 'https://google.test/o', expiresAt: '2026-12-01T18:00:00.000Z' });
});
