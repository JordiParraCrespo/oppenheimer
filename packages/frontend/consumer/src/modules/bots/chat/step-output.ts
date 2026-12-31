import type { BotToolStep } from '../bot-conversation.entity';

/** Whether the API kept only the start of what a call answered, which it then ends in "…". */
export const outputWasCut = (step: Pick<BotToolStep, 'output'>): boolean =>
  step.output?.endsWith('…') ?? false;
