import { guardSharedWorld } from '@oppenheimer/tsconfig/vitest-shared-world.mjs';

/**
 * The shared project runs every file of a worker in one module graph
 * (`isolate: false`), so what a file leaves behind is the next file's world.
 */
guardSharedWorld();
