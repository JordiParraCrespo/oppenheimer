import { ChatSource, ChatSources, ToolCallOutput } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/**
 * What a web search returned, for the fold under its line: the pages it
 * found, each a link, then the raw output behind a button.
 */
export function ChatSearchOutput({
  pages,
  output,
}: {
  pages: readonly { title: string; url: string }[];
  output: string;
}) {
  const { t } = useTranslation();
  return (
    <span className="flex flex-col gap-2 font-sans">
      <ChatSources className="-ml-2">
        {pages.map((page, index) => (
          <ChatSource key={page.url} index={index + 1} href={page.url} title={page.url}>
            {page.title}
          </ChatSource>
        ))}
      </ChatSources>
      <span className="font-mono">
        <ToolCallOutput
          maxLines={0}
          labels={{
            more: () => t('common.chat.output.raw'),
            less: t('common.chat.output.less'),
          }}
        >
          {output}
        </ToolCallOutput>
      </span>
    </span>
  );
}
