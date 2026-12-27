import { afterEach, beforeEach, TestRunner } from 'vitest';

/**
 * Records which lines each spec file ran. The lane serves the changed files with
 * a call to `testsProveHit(n)` where break `n` would go. What a file ran goes back
 * to the lane with its result: Vitest carries whatever is in its `meta`.
 *
 * What runs outside a test (module load, `beforeAll`) is kept apart: with
 * `isolate: false` a module loads once for many files, so the first file's
 * record says nothing about the others.
 */

const inTests = new Set();
const outsideTests = new Set();
let isInTest = false;

TestRunner.getCurrentSuite().file.meta.testsProve = { inTests, outsideTests };

globalThis.testsProveHit = (id) => (isInTest ? inTests : outsideTests).add(id);

beforeEach(() => {
  isInTest = true;
});

afterEach(() => {
  isInTest = false;
});
