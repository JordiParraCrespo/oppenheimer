import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/**
 * Asks the reader before a link an agent's page asked to open does: the page
 * runs in a sandbox that may not open anything itself, so this is the only
 * way out of it, and it names the host first.
 */
export function VisualLinkDialog({ link, onClose }: { link: string | null; onClose: () => void }) {
  const { t } = useTranslation();
  let host = '';
  try {
    host = link ? new URL(link).host : '';
  } catch {
    host = '';
  }
  return (
    <Dialog open={link !== null} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('common.visual.html.openLinkTitle')}</DialogTitle>
          <DialogDescription>{t('common.visual.html.openLinkBody', { host })}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <p className="m-0 font-mono text-xs break-all text-fg-muted">{link}</p>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            onClick={() => {
              if (link) window.open(link, '_blank', 'noopener,noreferrer');
              onClose();
            }}
          >
            {t('common.visual.html.openLink')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
