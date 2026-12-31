import { FakeClock, Time } from '@oppenheimer/backend-core';

/** The instant `CALL_CLOCK` stands at. */
export const CALL_AT = new Date('2026-12-02T10:00:00.000Z');

/** The clock a tool's call or a handler is given in a spec, standing still. A spec that moves it makes its own. */
export const CALL_CLOCK = new FakeClock(Time.fromDate(CALL_AT));
