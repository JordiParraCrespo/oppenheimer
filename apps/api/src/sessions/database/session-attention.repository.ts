import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { AttentionBucket } from '../domain/activity/session-attention.policy';
import type {
  AttentionOwner,
  SessionAttentionRepositoryPort,
} from './session-attention.repository.port';

@Injectable()
export class SessionAttentionRepository implements SessionAttentionRepositoryPort {
  constructor(private readonly dataSource: DataSource) {}

  record(owner: AttentionOwner, spanId: string, buckets: AttentionBucket[]): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      // Holds the session against a delete until the write lands, so no row
      // can name a session that is gone (the composite key cascades it).
      const [session]: unknown[] = await manager.query(
        `SELECT 1 FROM "work_session" WHERE "organizationId" = $1 AND "id" = $2 FOR KEY SHARE`,
        [owner.organizationId, owner.sessionId],
      );
      if (!session) return false;
      const [taken]: unknown[] = await manager.query(
        `SELECT 1 FROM "session_attention"
          WHERE "spanId" = $1 AND ("userId" <> $2 OR "sessionId" <> $3 OR "organizationId" <> $4)
          LIMIT 1`,
        [spanId, owner.userId, owner.sessionId, owner.organizationId],
      );
      if (taken) return false;
      // Q1 on PK_session_attention. A row moves only when a total grew, and
      // only for the span's own owner.
      await manager.query(
        `INSERT INTO "session_attention" AS t
           ("spanId", "hourStart", "organizationId", "userId", "sessionId", "openSeconds", "attendedSeconds")
         SELECT $1, b."hourStart", $2, $3, $4, b."openSeconds", b."attendedSeconds"
           FROM unnest($5::timestamptz[], $6::integer[], $7::integer[])
             AS b("hourStart", "openSeconds", "attendedSeconds")
         ON CONFLICT ON CONSTRAINT "PK_session_attention" DO UPDATE SET
           "openSeconds" = GREATEST(t."openSeconds", EXCLUDED."openSeconds"),
           "attendedSeconds" = GREATEST(t."attendedSeconds", EXCLUDED."attendedSeconds"),
           "updatedAt" = now()
         WHERE t."userId" = EXCLUDED."userId" AND t."sessionId" = EXCLUDED."sessionId"
           AND (EXCLUDED."openSeconds" > t."openSeconds" OR EXCLUDED."attendedSeconds" > t."attendedSeconds")`,
        [
          spanId,
          owner.organizationId,
          owner.userId,
          owner.sessionId,
          buckets.map((b) => b.hourStart.toISOString()),
          buckets.map((b) => b.openSeconds),
          buckets.map((b) => b.attendedSeconds),
        ],
      );
      return true;
    });
  }
}
