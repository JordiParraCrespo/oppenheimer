import type { BotId, OrganizationId } from '@oppenheimer/shared';

/** One turn that ended, owed a look at whether a skill should be saved or fixed. */
export interface SkillReviewDue {
  organizationId: OrganizationId;
  botId: BotId;
  turnId: string;
}

/** Owes a turn its skill review, durably: the job runs once the outbox relays it. */
export interface BotSkillReviewsPort {
  stage(review: SkillReviewDue, correlationId: string | null): Promise<void>;
}
