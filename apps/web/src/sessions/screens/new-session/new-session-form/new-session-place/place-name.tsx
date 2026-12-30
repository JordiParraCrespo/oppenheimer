import { Skeleton } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { type PlaceCloud, placeLabelKey } from '../../../../lib/session-options';
import type { PickedPlace } from './place-row-item';

/**
 * The place chip's words: the vendor picked ("Cursor · Cloud"), the Codex
 * environment on its host, or the host and where on it. While the hosts load,
 * a bar holds the name's place: the word "Host" would read as no host picked,
 * and the chips after it would move when the name lands.
 */
export function PlaceName({
  vendor,
  hostLabel,
  picked: { place, cloudAgent },
  environment,
  loading,
}: {
  vendor: PlaceCloud | null;
  /** The picked host's name; undefined while none is picked or the list has not answered. */
  hostLabel: string | undefined;
  picked: PickedPlace;
  /** The Codex environment picked on the host; null is Default. */
  environment: string | null | undefined;
  loading: boolean | undefined;
}) {
  const { t } = useTranslation();
  if (vendor) return `${vendor.label} · ${t('sessions.new.where.atVendor')}`;

  const hostName =
    hostLabel ??
    (loading ? (
      <Skeleton shape="sm" className="inline-block h-2.5 w-16 align-middle" />
    ) : (
      t('sessions.new.host.placeholder')
    ));
  if (place === 'cloud' && cloudAgent === 'codex' && environment) {
    return (
      <>
        {environment} · {hostName}
      </>
    );
  }
  return (
    <>
      {hostName} · {t(placeLabelKey(place, cloudAgent))}
    </>
  );
}
