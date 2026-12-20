import { Injectable } from '@nestjs/common';
import { OutboxService } from '@oppenheimer/backend-ddd';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import type { BotSkillCurationsPort } from './bot-skill-curations.port';

/** The skill curator's job, on the `bot-dreams` queue: the dream's second half. */
export const CURATE_BOT_SKILLS_JOB = 'curate-bot-skills';

/** A skill curation as a job on the outbox, held until its time by the row's `availableAt`. */
@Injectable()
export class OutboxBotSkillCurationsAdapter implements BotSkillCurationsPort {
  constructor(private readonly outbox: OutboxService) {}

  async stage(
    curation: { organizationId: string; botId: string },
    at: Date,
    correlationId: string | null,
  ): Promise<void> {
    await this.outbox.transaction((manager) =>
      this.outbox.stageJob(manager, {
        queue: QUEUE_NAMES.BOT_DREAMS,
        jobName: CURATE_BOT_SKILLS_JOB,
        payload: { ...curation },
        reason: `bot ${curation.botId}: a day since its skills were last tidied`,
        aggregateId: curation.botId,
        correlationId,
        availableAt: at,
      }),
    );
  }
}
