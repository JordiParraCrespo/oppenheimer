import { greet } from '../greeter';

export const expectGreeting = (name: string): boolean => greet(name).endsWith(name);
