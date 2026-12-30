import { Global, Module } from '@nestjs/common';
import { Clock, systemClock } from '../time/clock';

/**
 * Binds `Clock` for the whole application, so a class that needs the current
 * instant takes `private readonly clock: Clock` and its spec hands it a
 * `FakeClock`. Global because every module asks what time it is and none owns
 * the answer.
 */
@Global()
@Module({
  providers: [{ provide: Clock, useValue: systemClock }],
  exports: [Clock],
})
export class ClockModule {}
