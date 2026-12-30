import type { BotToolArea } from '../application/tools/bot-tool.factory';
import {
  BOT_CONTRIBUTED_AREAS,
  BotToolAreaRegistry,
} from '../application/tools/bot-tool-area.registry';
import { BotToolboxFactory } from '../application/tools/bot-toolbox.factory';

/**
 * The real toolbox over the areas given, every other of its positional areas
 * offering nothing, those a submodule contributes included. The constructor asks for each area's own factory, some
 * forty of them with dependencies of their own, while it reads only their
 * `definitions()`: the cast says that, and is here so no spec repeats it.
 */
export function botToolboxOver(...areas: BotToolArea[]): BotToolboxFactory {
  const none: BotToolArea = { group: 'self', definitions: () => [] };
  const contributed = new BotToolAreaRegistry();
  for (const name of BOT_CONTRIBUTED_AREAS) contributed.register(name, none);
  return toolboxWith(contributed, areas);
}

/** The same, over the areas that submodules contributed. */
export function toolboxWith(
  contributed: BotToolAreaRegistry,
  areas: readonly BotToolArea[] = [],
): BotToolboxFactory {
  const none: BotToolArea = { group: 'self', definitions: () => [] };
  // The registry is the last argument.
  const own = Array.from({ length: BotToolboxFactory.length - 1 }, (_, i) => areas[i] ?? none);
  return new (
    BotToolboxFactory as unknown as new (
      ...args: (BotToolArea | BotToolAreaRegistry)[]
    ) => BotToolboxFactory
  )(...own, contributed);
}
