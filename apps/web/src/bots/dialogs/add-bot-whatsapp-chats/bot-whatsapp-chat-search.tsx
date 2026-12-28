import { Input } from '@oppenheimer/design-system-web';
import { Search } from '@oppenheimer/design-system-web/icons';
import { useSearchDraft } from '@oppenheimer/frontend-web';

/**
 * The search over a number's chats in Add chats. It owns the half-typed words
 * and hands the list the settled ones, once per burst of typing, so a
 * keystroke renders this field and not the rows. Escape is the dialog's.
 */
export function BotWhatsappChatSearch({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (query: string) => void;
  label: string;
}) {
  const { draft, type } = useSearchDraft({ value, onChange });

  return (
    <Input
      type="search"
      size="sm"
      pill
      className="ml-auto w-52 max-w-full"
      leading={<Search className="size-3.5" aria-hidden />}
      value={draft}
      onChange={(event) => type(event.target.value)}
      placeholder={label}
      aria-label={label}
    />
  );
}
