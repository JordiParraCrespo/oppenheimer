import { ChipSelectItem } from '@oppenheimer/design-system-web';
import type { CodingAgentId } from '@oppenheimer/shared/agents';
import type { CloudAgentProviderId } from '@oppenheimer/shared/schemas/cloud-agent';
import type { SessionPlace } from '@oppenheimer/shared/schemas/session';
import { useTranslation } from 'react-i18next';
import { placeLabelKey } from '../../../../lib/session-options';
import { HostCloudItem } from './host-cloud-item';
import { HostItem } from './host-item';
import type { PlaceRow } from './lib/place-rows';
import { PlaceIcon } from './place-icon';
import { StartFromItem } from './start-from-item';
import { VendorItem } from './vendor-item';

/** What the chip holds: a vendor's cloud, or a place on a host with its engine when that is a cloud. */
export interface PickedPlace {
  hostId: string | null;
  place: SessionPlace;
  cloudAgent: CodingAgentId | null;
  cloud: CloudAgentProviderId | null;
}

/**
 * One row of the place chip's list, drawn by its kind and checked when it is
 * what the chip holds. A host's rows are never checked while a vendor is
 * picked: the draft keeps the host it left, and the session does not use it.
 */
export function PlaceRowItem({
  row,
  picked,
  onClick,
}: {
  row: PlaceRow;
  picked: PickedPlace;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  const { hostId, place, cloudAgent, cloud } = picked;
  const onHost = cloud === null;
  const inHostCloud = onHost && place === 'cloud';

  switch (row.kind) {
    case 'host':
      return (
        <HostItem
          host={row.host}
          place={onHost && row.host.value === hostId ? t(placeLabelKey(place, cloudAgent)) : null}
          onClick={onClick}
        />
      );
    case 'host-cloud':
      return (
        <HostCloudItem
          agent={row.cloud.agent}
          host={row.cloud.host}
          selected={inHostCloud && cloudAgent === row.cloud.agent}
          onClick={onClick}
        />
      );
    case 'vendor':
      return (
        <VendorItem vendor={row.vendor} selected={row.vendor.value === cloud} onClick={onClick} />
      );
    case 'place':
      return (
        <ChipSelectItem
          selected={onHost && row.host.value === hostId && row.place === place}
          aria-label={row.label}
          leading={<PlaceIcon place={row.place} />}
          description={row.description}
          onClick={onClick}
        >
          {row.label}
        </ChipSelectItem>
      );
    case 'start-from':
      return (
        <StartFromItem
          host={row.host}
          selected={inHostCloud && cloudAgent === row.cloud.agent && row.host.value === hostId}
          onClick={onClick}
        />
      );
  }
}
