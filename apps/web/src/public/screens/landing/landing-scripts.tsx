import { Link, Terminal, TerminalLine, TerminalSpacer } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { CLI_GUIDE_URL } from '../../lib/repository';

/** The command line and the MCP server, for work a person does not start by hand. */
export function LandingScripts() {
  const { t } = useTranslation();

  return (
    <div className="mt-20 grid items-center gap-8 md:grid-cols-2 md:gap-6">
      <div className="md:pr-10">
        <h3 className="text-h2 font-medium">{t('public.landing.anywhere.cli.title')}</h3>
        <p className="mt-3 max-w-prose text-body text-fg-muted">
          {t('public.landing.anywhere.cli.body')}
        </p>
        <p className="mt-4 text-body">
          <Link href={CLI_GUIDE_URL}>{t('public.landing.anywhere.cli.guide')}</Link>
        </p>
      </div>
      <div className="min-w-0 rounded-xl border border-border-subtle bg-term-bg p-6">
        <Terminal>
          <TerminalLine command>{'opp sessions run --host mac-studio \\'}</TerminalLine>
          <TerminalLine>{'    --repo acme/app "Run the iOS tests"'}</TerminalLine>
          <TerminalSpacer />
          <TerminalLine command>{'opp sessions wait <id>'}</TerminalLine>
        </Terminal>
      </div>
    </div>
  );
}
