import { NAMES } from './__tests__/fixtures/names';

export const greet = (name: string): string => `hello ${name ?? NAMES[0]}`;
