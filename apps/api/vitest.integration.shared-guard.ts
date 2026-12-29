import { afterAll, beforeAll } from 'vitest';
import { forgetTestServices } from './src/__tests__/integration-services';
import {
  leakError,
  restoreWorld,
  type SharedWorld,
  snapshotWorld,
} from './src/__tests__/shared-world';

/**
 * The guard of `vitest.shared-guard.ts` for the integration specs that share a
 * module graph. Their database and Redis are named in `process.env` by design,
 * so those are put back without a complaint; anything else that a file leaves
 * behind fails it.
 */
let world: SharedWorld;

beforeAll(() => {
  world = snapshotWorld();
});

afterAll(() => {
  forgetTestServices(world.env);
  const leaks = restoreWorld(world);
  if (leaks.length > 0) throw leakError(leaks);
});
