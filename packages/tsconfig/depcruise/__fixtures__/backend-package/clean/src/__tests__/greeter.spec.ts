import { greet } from '../greeter';
import { NAMES } from './fixtures/names';

export const greetings = NAMES.map(greet);
