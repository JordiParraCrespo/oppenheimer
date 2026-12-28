import { Button } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/** Under the page's rows: which chats of how many it shows, and the pages either side. */
export function WhatsappChatsPager({
  page,
  onPage,
}: {
  page: { page: number; pages: number; limit: number; total: number; rows: readonly unknown[] };
  onPage: (page: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-2 px-1 text-sm text-fg-muted">
      <span className="flex-1">
        {t('settings.whatsapp.chats.range', {
          from: (page.page - 1) * page.limit + 1,
          to: (page.page - 1) * page.limit + page.rows.length,
          count: page.total,
        })}
      </span>
      <Button
        size="sm"
        variant="secondary"
        disabled={page.page <= 1}
        onClick={() => onPage(page.page - 1)}
      >
        {t('settings.whatsapp.chats.previous')}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        disabled={page.page >= page.pages}
        onClick={() => onPage(page.page + 1)}
      >
        {t('settings.whatsapp.chats.next')}
      </Button>
    </div>
  );
}
