import type { Seed } from '../__tests__/seed';

export const expectGreeting = (seed: Seed): boolean => seed.name.length > 0;
