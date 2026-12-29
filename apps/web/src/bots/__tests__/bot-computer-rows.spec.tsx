import type { BotComputerJobResponse } from '@oppenheimer/shared/schemas/bot-computer';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotComputerFileRow } from '../screens/bot-computer/bot-computer-contents/bot-computer-file-row';
import { BotComputerJobRow } from '../screens/bot-computer/bot-computer-contents/bot-computer-job-row';

/**
 * The rows of a bot's Computer page, each the only way to its file or its log:
 * a row whose name opens nothing leaves it unreachable. A finished job also
 * wore the same tag as a failed one, so the failure did not stand out.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

afterEach(cleanup);

const NOW = Date.parse('2026-12-24T10:00:00Z');
const job = (state: BotComputerJobResponse['state']): BotComputerJobResponse => ({
  id: 'j-1',
  name: 'build',
  command: 'pnpm build',
  state,
  startedAt: '2026-12-24T09:59:30Z',
  endedAt: null,
  exitCode: null,
  reason: '',
});

describe("a bot's Computer rows", () => {
  it('opens a file by its name under its folder', () => {
    const onOpen = vi.fn();
    render(
      <BotComputerFileRow
        file={{ path: 'notes/plan.md', bytes: 10, modifiedAt: '2026-12-24T09:00:00Z' }}
        folder="notes"
        onOpen={onOpen}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'plan.md' }));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("opens a job's log, and tags a job that failed but not one that is done", () => {
    const onOpenLog = vi.fn();
    const row = (state: BotComputerJobResponse['state']) => (
      <BotComputerJobRow job={job(state)} now={NOW} onOpenLog={onOpenLog} />
    );
    const { rerender } = render(row('succeeded'));
    expect(
      screen.getByText(
        'bots.settings.computer.jobState.succeeded · bots.settings.computer.jobStartedNow',
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'build' }));
    expect(onOpenLog).toHaveBeenCalledOnce();

    rerender(row('failed'));
    expect(screen.getByText('bots.settings.computer.jobState.failed')).toBeTruthy();
  });
});
