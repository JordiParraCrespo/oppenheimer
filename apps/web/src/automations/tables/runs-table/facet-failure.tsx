import { Button } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/** A read a facet's picker could not make: what failed, and Try again. */
export function FacetFailure({ text, onRetry }: { text: string; onRetry: () => unknown }) {
  const { t } = useTranslation();
  return (
    <>
      {text}
      <Button size="sm" variant="outline" onClick={() => onRetry()}>
        {t('common.retry')}
      </Button>
    </>
  );
}
