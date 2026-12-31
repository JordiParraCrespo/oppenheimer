import { FakeClock, Time } from '@oppenheimer/backend-core';

/** The instant `CLOCK` stands at, for an entity that is told when it is changed. */
export const NOW = new Date('2026-12-02T10:00:00.000Z');

/** The clock a handler of the module is given in a spec, standing still. */
export const CLOCK = new FakeClock(Time.fromDate(NOW));
