import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A routine can watch Slack channels: Slack becomes a trigger source.
 *
 * - `automation_trigger.source` takes `slack`. Its config names its bot's
 *   Slack app (`accountId`), the channels, an author filter and whether
 *   thread replies fire it.
 * - `automation_trigger_subject."subjectKind"` takes `slack_channel`, one
 *   row a channel, `<slack account id>:<channel id>`.
 * - `inbound_delivery` and `inbound_event` take `slack`: a message in a
 *   watched channel arrives through the hub, deduplicated there by Slack's
 *   event id and by the message.
 * - `automation."pausedReason"` takes `slack_access_lost`: a routine whose
 *   bot's Slack app can no longer read a channel it watches.
 */
/** The paused reasons before this migration. */
const PAUSED_REASONS =
  "'user', 'project_archived', 'host_unpaired', 'owner_lost_access', 'bot_provider_missing', 'cloud_key_missing'";

export class AddSlackChannelTriggers1795941613000 implements MigrationInterface {
  name = 'AddSlackChannelTriggers1795941613000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.recheck(queryRunner, {
      automation_trigger: [
        'CHK_automation_trigger_source',
        `source IN ('schedule', 'github', 'gmail', 'webhook', 'slack')`,
      ],
      automation_trigger_subject: [
        'CHK_automation_trigger_subject_kind',
        `"subjectKind" IN ('repository', 'gmail_connection', 'slack_channel')`,
      ],
      inbound_delivery: ['CHK_inbound_delivery_source', `source IN ('github', 'gmail', 'slack')`],
      inbound_event: ['CHK_inbound_event_source', `source IN ('github', 'gmail', 'slack')`],
      automation: [
        'CHK_automation_paused_reason',
        `"pausedReason" IN (${PAUSED_REASONS}, 'slack_access_lost')`,
      ],
    });
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM inbound_event WHERE source = 'slack'`);
    await queryRunner.query(`DELETE FROM inbound_delivery WHERE source = 'slack'`);
    await queryRunner.query(`DELETE FROM automation_trigger WHERE source = 'slack'`);
    await queryRunner.query(
      `UPDATE automation SET "pausedReason" = 'user' WHERE "pausedReason" = 'slack_access_lost'`,
    );
    await this.recheck(queryRunner, {
      automation_trigger: [
        'CHK_automation_trigger_source',
        `source IN ('schedule', 'github', 'gmail', 'webhook')`,
      ],
      automation_trigger_subject: [
        'CHK_automation_trigger_subject_kind',
        `"subjectKind" IN ('repository', 'gmail_connection')`,
      ],
      inbound_delivery: ['CHK_inbound_delivery_source', `source IN ('github', 'gmail')`],
      inbound_event: ['CHK_inbound_event_source', `source IN ('github', 'gmail')`],
      automation: ['CHK_automation_paused_reason', `"pausedReason" IN (${PAUSED_REASONS})`],
    });
  }

  private async recheck(
    queryRunner: QueryRunner,
    checks: Record<string, [name: string, condition: string]>,
  ): Promise<void> {
    for (const [table, [name, condition]] of Object.entries(checks)) {
      await queryRunner.query(`ALTER TABLE ${table} DROP CONSTRAINT "${name}"`);
      await queryRunner.query(`ALTER TABLE ${table} ADD CONSTRAINT "${name}" CHECK (${condition})`);
    }
  }
}
