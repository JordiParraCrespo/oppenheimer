import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * "Show sessions in the Claude app": `user_settings."claudeRemoteControl"`,
 * whether the account's hosts start their Claude Code sessions with Remote
 * Control. Off for every account, existing rows included, until the person
 * turns it on (`product/design/sessions/cloud-agents.md`, "Remote Control for
 * host sessions").
 *
 * Access pattern: read with the account's other preferences, by its primary
 * key, when a host connects and when the switch changes. No index of its own.
 */
export class AddClaudeRemoteControlSetting1795954030036 implements MigrationInterface {
  name = 'AddClaudeRemoteControlSetting1795954030036';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE user_settings ADD COLUMN "claudeRemoteControl" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE user_settings DROP COLUMN "claudeRemoteControl"`);
  }
}
