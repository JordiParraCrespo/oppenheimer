import { emptyScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { testId } from '../../__tests__/ids.spec-support';
import { DeleteAutomationCommand } from '../commands/delete-automation/delete-automation.command';
import { DeleteAutomationCommandHandler } from '../commands/delete-automation/delete-automation.command-handler';
import { sessionAutomation } from './automation-rows.spec-support';
import { automationRepositoryFake } from './automations-ports.spec-support';

/**
 * Deleting an automation leaves a tombstone, written against the version it was read at.
 * What breaks this: a delete that lost to an edit reported as done, so the automation goes
 * on firing after the person was told it is gone. Synthetic data.
 */
const scope = emptyScope(testId('user-1'), testId('org-1'));
const NOW = new Date('2026-12-30T10:00:00Z');

function setup(outcome: 'saved' | 'conflict', found = true) {
  const automation = sessionAutomation();
  const automations = automationRepositoryFake({
    findOneById: async () => (found ? Some(automation) : None),
    save: async () => outcome,
  });
  const run = () =>
    new DeleteAutomationCommandHandler(automations, new FakeClock(Time.fromDate(NOW))).execute(
      new DeleteAutomationCommand({ scope, automationId: automation.id }),
    );
  return { automation, automations, run };
}

describe('DeleteAutomationCommandHandler', () => {
  it('writes the tombstone at the version it read', async () => {
    const { automation, automations, run } = setup('saved');
    await run();
    expect(automation.deletedAt).toEqual(NOW);
    expect(automations.save).toHaveBeenCalledWith(automation, 7);
  });

  it('answers a conflict when somebody saved in between', async () => {
    await expect(setup('conflict').run()).rejects.toMatchObject({ code: 'AUTOMATIONS_003' });
  });

  it('deletes nothing the caller cannot find', async () => {
    const { automations, run } = setup('saved', false);
    await expect(run()).rejects.toMatchObject({ code: 'AUTOMATIONS_001' });
    expect(automations.save).not.toHaveBeenCalled();
  });
});
