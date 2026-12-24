import type { BotToolArea } from '../application/tools/bot-tool.factory';
import { BotToolboxFactory } from '../application/tools/bot-toolbox.factory';

/**
 * The real toolbox over the areas given, every other of its positional areas
 * offering nothing. The constructor asks for each area's own factory, some
 * forty of them with dependencies of their own, while it reads only their
 * `definitions()`: the cast says that, and is here so no spec repeats it.
 */
export function botToolboxOver(...areas: BotToolArea[]): BotToolboxFactory {
  const none: BotToolArea = { group: 'self', definitions: () => [] };
  const all = Array.from({ length: BotToolboxFactory.length }, (_, i) => areas[i] ?? none);
  return new (BotToolboxFactory as unknown as new (...areas: BotToolArea[]) => BotToolboxFactory)(
    ...all,
  );
}
