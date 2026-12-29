import { createHash } from 'node:crypto';
import type { Stats } from 'node:fs';
import { createElement } from 'react';
import { outside } from '../outside.js';
import { seed } from './__tests__/seed.js';
import { loop } from './loop.js';
import { nowhere } from './nowhere.js';

export const digest = createHash;
export type Info = Stats;
export const all = [createElement, loop, nowhere, outside, seed];
