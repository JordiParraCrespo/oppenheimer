/** What a file does with a port it is given. */

const READS = /^(find|get|list|counts?|exists|read|is|has)([A-Z]|$)/;

/** The methods called on what a file holds by a type: `bots: BotPort`, and `this.bots.find(…)`. */
export function methodsCalledOn(type, text) {
  const held = text.match(new RegExp(`(\\w+): ${type}\\b`))?.[1];
  const calls = text.matchAll(new RegExp(`\\.${held}\\s*\\.(\\w+)\\(`, 'g'));
  return [...calls].map(([, method]) => method);
}

export const isWrite = (method) => !READS.test(method);
