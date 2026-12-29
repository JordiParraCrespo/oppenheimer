import { Link, Terminal, TerminalLine, TerminalSpacer } from '@oppenheimer/design-system-web';
import { CLI_GUIDE_URL } from '../../lib/repository';
import { useLandingCopy } from './hooks/use-landing-copy';
import { LandingHeading } from './landing-heading';
import { LandingSection } from './landing-section';

/** The command line and the MCP server, for work a person does not start by hand. */
export function LandingScripts() {
  const { t } = useLandingCopy();

  return (
    <LandingSection className="grid items-center gap-12 lg:grid-cols-2">
      <div>
        <LandingHeading title={t('cli.title')} body={t('cli.body')} />
        <p className="mt-5 text-body">
          <Link href={CLI_GUIDE_URL}>{t('cli.guide')}</Link>
        </p>
      </div>
      <div className="min-w-0 rounded-xl border border-border-subtle bg-term-bg p-6 sm:p-8">
        <Terminal>
          <TerminalLine command>{'opp sessions run --host mac-studio \\'}</TerminalLine>
          <TerminalLine>{'    --repo harbor-labs/storefront \\'}</TerminalLine>
          <TerminalLine>{'    "Run the checkout tests"'}</TerminalLine>
          <TerminalSpacer />
          <TerminalLine command>{'opp sessions wait <id>'}</TerminalLine>
        </Terminal>
      </div>
    </LandingSection>
  );
}
