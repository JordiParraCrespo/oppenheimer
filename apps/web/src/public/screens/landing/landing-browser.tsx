import { Button, cn } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

const INVOICES = [
  { id: 'INV-1042', client: 'Northwind', amount: '$1,280.00' },
  { id: 'INV-1041', client: 'Contoso', amount: '$460.00' },
  { id: 'INV-1040', client: 'Fabrikam', amount: '$2,115.00' },
  { id: 'INV-1039', client: 'Tailspin', amount: '$890.00' },
] as const;

/** A session's Browser tab: the app under change, on its dev server. */
export function LandingBrowser({ className }: { className?: string }) {
  const { t } = useTranslation();

  return (
    <div className={cn('flex shrink-0 flex-col bg-card', className)}>
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-border-subtle px-4 text-sm">
        <span className="font-medium">{t('public.landing.example.tabs.browser')}</span>
        <span className="min-w-0 truncate font-mono text-xs text-fg-subtle">
          localhost:5173/invoices
        </span>
      </div>
      <div className="flex flex-col gap-4 p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-h4 font-medium">{t('public.landing.example.invoices.title')}</p>
          <Button size="sm">{t('public.landing.example.invoices.export')}</Button>
        </div>
        <div className="divide-y divide-border-subtle text-sm">
          {INVOICES.map(({ id, client, amount }) => (
            <div key={id} className="flex items-center gap-3 py-2.5">
              <span className="font-mono text-xs text-fg-subtle">{id}</span>
              <span className="min-w-0 flex-1 truncate">{client}</span>
              <span className="figures">{amount}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
