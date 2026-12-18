import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Skeleton,
} from '@oppenheimer/design-system-web';
import type { BotComputerTarget } from '@oppenheimer/frontend-consumer';
import { useBotComputerFile } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, fileSize, useLocale } from '@oppenheimer/frontend-web';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';

const LINE_WIDTHS = ['w-3/4', 'w-1/2', 'w-2/3', 'w-5/6', 'w-2/5'] as const;

/**
 * A file of the bot's home, from its start, or a job's log, from its end, as
 * the host read it now: its text in mono, or why there is none (not text, a
 * file gone since the list was read, a host that went away).
 */
export function BotComputerFileDialog({
  botId,
  target,
  title,
  onClose,
}: {
  botId: string;
  target: BotComputerTarget;
  title: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const read = useBotComputerFile(botId, target);
  const file = read.data;
  const log = target.kind === 'job';

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="lg" closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>
            {/* A path breaks after a slash, never inside a name. */}
            <span className="font-mono">
              {title.split('/').map((part, index, parts) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a path's parts have no id, and repeat
                <Fragment key={index}>
                  {part}
                  {index < parts.length - 1 ? (
                    <>
                      /<wbr />
                    </>
                  ) : null}
                </Fragment>
              ))}
            </span>
          </DialogTitle>
          <DialogDescription>
            {file
              ? [
                  fileSize(file.bytes, locale),
                  file.truncated ? t(`bots.settings.computer.${log ? 'logCut' : 'fileCut'}`) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : log
                ? t('bots.settings.computer.logOf')
                : t('bots.settings.computer.fileOf')}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-3 pb-7">
            <ErrorAlert
              error={read.error}
              fallback={t('bots.settings.computer.fileFailed')}
              action={
                <Button variant="ghost" size="sm" onClick={() => void read.refetch()}>
                  {t('common.retry')}
                </Button>
              }
            />
            {read.isPending && !read.error ? (
              <div aria-busy className="flex flex-col gap-1.5">
                {LINE_WIDTHS.map((width) => (
                  <div key={width} className="flex h-5 items-center">
                    <Skeleton className={`h-3 ${width}`} />
                  </div>
                ))}
              </div>
            ) : null}
            {file?.binary ? (
              <p className="m-0 text-operate text-fg-muted">{t('bots.settings.computer.binary')}</p>
            ) : null}
            {file && !file.binary ? (
              file.text === '' ? (
                <p className="m-0 text-operate text-fg-muted">
                  {t(`bots.settings.computer.${log ? 'emptyLog' : 'emptyFile'}`)}
                </p>
              ) : (
                <pre className="m-0 overflow-x-auto rounded-sm bg-term-bg px-3 py-2.5 font-mono text-xs whitespace-pre-wrap break-words text-term-fg">
                  {file.text}
                </pre>
              )
            ) : null}
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
