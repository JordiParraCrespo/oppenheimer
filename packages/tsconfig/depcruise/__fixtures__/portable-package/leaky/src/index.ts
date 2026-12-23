import { createHash } from 'node:crypto';
import type { Stats } from 'node:fs';
import { cruise } from 'dependency-cruiser';
import { outside } from '../outside.js';
import { seed } from './__tests__/seed.js';

export const digest = createHash;
export type Info = Stats;
export const all = [cruise, seed, outside];
