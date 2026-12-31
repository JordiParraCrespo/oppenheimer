import { useMarkdownView } from './hooks/use-markdown-view';

/** The file's text, formatted as it is typed. Give it a `key` for each text it opens on. */
export function MarkdownPaper(props: Parameters<typeof useMarkdownView>[0]) {
  const mount = useMarkdownView(props);
  return (
    <div ref={mount} className="flex min-w-0 flex-1 flex-col text-compose leading-[1.62] text-fg" />
  );
}
