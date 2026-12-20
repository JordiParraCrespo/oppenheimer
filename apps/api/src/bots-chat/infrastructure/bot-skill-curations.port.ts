/** Owes a bot its skill curation, durably: the job runs once the outbox relays it and its time comes. */
export interface BotSkillCurationsPort {
  stage(
    curation: { organizationId: string; botId: string },
    at: Date,
    correlationId: string | null,
  ): Promise<void>;
}
