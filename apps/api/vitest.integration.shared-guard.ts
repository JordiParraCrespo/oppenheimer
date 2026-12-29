import { guardSharedWorld } from '@oppenheimer/tsconfig/vitest-shared-world.mjs';
import { forgetTestServices } from './src/__tests__/integration-services';

/**
 * The guard of `vitest.shared-guard.ts` for the integration specs that share a
 * module graph. Their database and Redis are named in `process.env` by design,
 * so those are put back without a complaint; anything else that a file leaves
 * behind fails it.
 */
guardSharedWorld((world) => forgetTestServices(world.env));
