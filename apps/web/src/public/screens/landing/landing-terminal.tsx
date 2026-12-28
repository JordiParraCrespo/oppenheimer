import {
  Terminal,
  TerminalLine,
  TerminalScrollback,
  TerminalSpacer,
} from '@oppenheimer/design-system-web';

/**
 * An agent's turn as its terminal prints it. Not translated: a terminal shows
 * what the agent and its tools wrote, whatever language the console is in.
 */
export function LandingTerminal() {
  return (
    <Terminal className="flex-1">
      <TerminalScrollback>
        <TerminalLine tone="strong">
          {'> Add a CSV export to the invoices page and open a pull request'}
        </TerminalLine>
        <TerminalSpacer />
        <TerminalLine>⏺ I'll export what the table shows, filters included.</TerminalLine>
        <TerminalSpacer />
        <TerminalLine>⏺ Update(src/invoices/export.ts)</TerminalLine>
        <TerminalLine tone="success">{'  ⎿ 38 additions'}</TerminalLine>
        <TerminalSpacer />
        <TerminalLine>⏺ Bash(pnpm vitest run invoices)</TerminalLine>
        <TerminalLine tone="success">{'  ⎿ 14 tests passed'}</TerminalLine>
        <TerminalSpacer />
        <TerminalLine>⏺ Bash(gh pr create --fill)</TerminalLine>
        <TerminalLine tone="accent">{'  ⎿ github.com/acme/billing/pull/218'}</TerminalLine>
        <TerminalSpacer />
        <TerminalLine>⏺ Pull request 218 is open. I'm waiting for its checks.</TerminalLine>
      </TerminalScrollback>
    </Terminal>
  );
}
