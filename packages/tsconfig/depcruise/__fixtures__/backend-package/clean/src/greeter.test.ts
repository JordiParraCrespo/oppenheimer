import { greetings } from './__tests__/greeter.spec';
import { expectGreeting } from './testing';

export const checked = greetings.length > 0 && expectGreeting('ada');
