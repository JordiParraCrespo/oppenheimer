import { hostExecSchema } from '@oppenheimer/shared/protocol';
import { describe, expect, it } from 'vitest';
import { approvedCommandIdOf } from '../application/hosts/approved-command-id.policy';

describe('approvedCommandIdOf', () => {
  // Regression: an id made another way after a deploy, so the retry of a call that already ran acts again.
  it.each([
    ['browser.act', '3dc12e7e-5e9a-8469-ab87-9d004cb5a7b4'],
    ['computer.act', '4f539b5a-cead-832c-a248-790ab08c68b0'],
    ['host.exec', '78603e90-70cf-818b-a22a-2b556cf3e41a'],
    ['terminal.drive', '3ed3f6fc-58de-873f-aac9-2c2d71477f04'],
  ] as const)('answers the id a job staged before this build has for %s', (kind, id) => {
    expect(approvedCommandIdOf(kind, 'approval-1')).toBe(id);
    expect(approvedCommandIdOf(kind, 'approval-2')).not.toBe(id);
    // The link refuses a command whose id is no UUID.
    expect(hostExecSchema.shape.commandId.safeParse(id).success).toBe(true);
  });
});
