import type { WhatsappChatAnswer } from '@oppenheimer/frontend-consumer';

/** A chat's answer as the pickers' value: `none`, `default`, or a bot's id. */
export function answerValue(answer: WhatsappChatAnswer): string {
  return answer.kind === 'bot' ? answer.botId : answer.kind;
}

/** A pickers' value read back as an answer. */
export function answerOf(value: string): WhatsappChatAnswer {
  if (value === 'none' || value === 'default') return { kind: value };
  return { kind: 'bot', botId: value };
}
