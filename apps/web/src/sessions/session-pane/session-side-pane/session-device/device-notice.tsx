import { LoaderIcon } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';
import { DeviceReconnecting } from './device-reconnecting';

/**
 * What the phone says besides its picture: that its stream redials, over the
 * last frame, or that the first one has not come; nothing while it is live.
 */
export function DeviceNotice({
  reconnecting,
  offline,
  pictured,
}: {
  reconnecting: boolean;
  offline: boolean;
  /** The device has sent a picture. */
  pictured: boolean;
}) {
  const { t } = useTranslation();
  if (reconnecting) return <DeviceReconnecting offline={offline} />;
  if (pictured) return null;
  return (
    <>
      <LoaderIcon
        aria-hidden
        className="size-5 text-device-screen-fg-muted motion-safe:animate-spin"
      />
      <p role="status" className="text-sm font-medium text-device-screen-fg">
        {t('sessions.preview.noPicture')}
      </p>
    </>
  );
}
