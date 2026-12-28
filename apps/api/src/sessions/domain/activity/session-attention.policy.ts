import { ArgumentInvalidException } from '@oppenheimer/backend-ddd/domain';
import { type AttentionBucketDto, SECONDS_PER_HOUR } from '@oppenheimer/shared';
import { Duration } from '@oppenheimer/shared/time';

/** One hour of a pane's time, as the attention table stores it. */
export interface AttentionBucket {
  hourStart: Date;
  openSeconds: number;
  attendedSeconds: number;
}

const HOUR_MS = Duration.seconds(SECONDS_PER_HOUR).toMilliseconds();

/**
 * The buckets a console sent for one drawing of a pane, as rows to keep. An
 * hour must start on the hour and not after the server's current hour, and
 * appear once: a clock that ran ahead, or a body built by hand, cannot book
 * time that has not happened, nor the same hour twice in one write.
 */
export function attentionBuckets(sent: AttentionBucketDto[], now: Date): AttentionBucket[] {
  const currentHour = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
  const seen = new Set<number>();
  return sent.map((bucket) => {
    const hourStart = new Date(bucket.hourStart);
    const at = hourStart.getTime();
    if (at % HOUR_MS !== 0) {
      throw new ArgumentInvalidException(`hourStart ${bucket.hourStart} is not on the hour`);
    }
    if (at > currentHour) {
      throw new ArgumentInvalidException(`hourStart ${bucket.hourStart} has not begun`);
    }
    if (seen.has(at)) {
      throw new ArgumentInvalidException(`hourStart ${bucket.hourStart} is sent twice`);
    }
    seen.add(at);
    return {
      hourStart,
      openSeconds: bucket.openSeconds,
      attendedSeconds: bucket.attendedSeconds,
    };
  });
}
