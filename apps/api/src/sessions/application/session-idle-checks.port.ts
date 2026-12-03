/** One scheduled 30-minute idle check, pinned to the activity epoch that started the quiet period. */
export interface SessionIdleCheck {
  sessionId: string;
  organizationId: string;
  activitySeq: number;
}

/** Schedules a durable 30-minute unattended check for a quiet live session. */
export interface SessionIdleChecksPort {
  schedule(check: SessionIdleCheck, at: Date, correlationId: string | null): Promise<void>;
}
