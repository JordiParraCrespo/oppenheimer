import {
  AgentMark,
  ChipSelectActionRow,
  ChipSelectCombobox,
  ChipSelectList,
  ChipSelectPopup,
  ChipSelectSearch,
  ChipSelectTrigger,
  Popover,
  PopoverTrigger,
} from '@oppenheimer/design-system-web';
import type { CodingAgentId, HostCloudAgentId } from '@oppenheimer/shared/agents';
import type { CloudAgentProviderId } from '@oppenheimer/shared/schemas/cloud-agent';
import type { SessionPlace } from '@oppenheimer/shared/schemas/session';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { HostCloudRow, PlaceCloud, PlaceHost } from '../../../../lib/session-options';
import { usePlacePane } from './hooks/use-place-pane';
import { type PlaceRow, placeListOf, rootRowsOf } from './lib/place-rows';
import { PlaceIcon } from './place-icon';
import { PlaceName } from './place-name';
import { PlacePaneHead } from './place-pane-head';
import { type PickedPlace, PlaceRowItem } from './place-row-item';

/**
 * The first chip of New session: where the session runs, read as one — a
 * host and where on it ("mac-studio · New worktree"), or a vendor's cloud
 * ("Cursor · Cloud"). The pane is two tabs under the search, each with its
 * count: Hosts, each with its presence dot and summary, and Cloud, the
 * vendors the console launches a cloud session at, each with whose key it is
 * (a third tab, saved environments, is not built). It opens on the tab of
 * what is picked. A host opens its Start in pane, and picking a place there
 * picks the host with it. Claude Code's cloud and Codex's are a place on a
 * host: that host starts the task in the cloud with its own `claude` or
 * `codex`. The place is offered twice: in each host's pane, where it takes
 * the engine picked (`engineForPlace`), and as a row per agent first under
 * Cloud (`hostClouds`), which names the host the section above chose for it
 * and opens a Start from pane of every host as the section above judged it,
 * the ones that cannot start it disabled with the reason; with no host to
 * start from it is greyed out. A connected vendor is picked outright, and
 * one with no key yet goes to connect it. Add host… is the foot. Props in,
 * choices out: the section above fetches.
 *
 * Codex's cloud runs in one of the ChatGPT account's environments, so a host
 * picked in its Start from pane opens that host's Environments pane, as the
 * frame drills into a cloud account: the caller draws it (`environments`),
 * since it reads the host, and the chip then names the one picked
 * (`environment`).
 *
 * Each pane is one list under one search (`usePlacePane` walks them,
 * `placeListOf` says what each holds): the tab's hosts or clouds, a host's
 * places, or the hosts to start from. The arrows move through it and Enter
 * takes the row, as in `ChipSelect`; → opens a row with a pane behind it,
 * ← or Backspace in an empty search steps back (the combobox's keys), and
 * Tab / Shift+Tab move between the tabs before they move the focus on.
 *
 * A list that has not arrived is `loading`, not `disabled`: a greyed chip
 * reads as one this workspace may not use.
 */
export function PlaceSelect({
  hosts,
  hostId,
  place,
  cloudAgent,
  hostClouds,
  clouds,
  cloud,
  onHostChange,
  onPlaceChange,
  onHostCloudChange,
  onCloudChange,
  onConnectCloud,
  onAddHost,
  environments,
  environment,
  loading,
  failure,
  disabled,
}: {
  hosts: PlaceHost[];
  hostId: string | null;
  place: SessionPlace;
  /** The draft's engine while the place is a cloud, which says whose cloud it is; null elsewhere. */
  cloudAgent: CodingAgentId | null;
  /** A row per cloud a host starts, each with its host and its Start from pane. */
  hostClouds: HostCloudRow[];
  /** The vendors a cloud session can run on; none when this server keeps no keys. */
  clouds: PlaceCloud[];
  /** The vendor picked to launch the session at, with no host; null for a host's place. */
  cloud: CloudAgentProviderId | null;
  onHostChange: (hostId: string) => void;
  onPlaceChange: (place: SessionPlace) => void;
  /** A host-cloud row's Start from pick: that agent's cloud, started from that host. */
  onHostCloudChange: (hostId: string, agent: HostCloudAgentId) => void;
  onCloudChange: (provider: CloudAgentProviderId) => void;
  /** A vendor with no key yet: the reader goes to connect it. */
  onConnectCloud: () => void;
  onAddHost: () => void;
  /**
   * Codex's Environments pane for the host picked in its Start from pane,
   * filtered by the pane's search; `close` shuts the chip once one is picked.
   */
  environments?: (pane: { hostId: string; query: string; close: () => void }) => ReactNode;
  /** The Codex environment id picked on the chosen host; null is Default. */
  environment?: string | null;
  loading?: boolean;
  failure?: string;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const atVendor = cloud !== null;
  const popup = usePlacePane(atVendor || place === 'cloud' ? 'cloud' : 'hosts');
  const { pane, tab, query } = popup;
  const picked: PickedPlace = { hostId, place, cloudAgent, cloud };
  const vendor = atVendor ? (clouds.find((candidate) => candidate.value === cloud) ?? null) : null;

  const term = query.trim().toLowerCase();
  const rootRows = rootRowsOf({ hosts, hostClouds, clouds }, term, Boolean(loading), t);
  const list = placeListOf(pane, tab, rootRows, { term, loading: Boolean(loading), failure }, t);
  const close = () => popup.onOpenChange(false);

  /** A place on a host, from its pane. */
  function pickPlace(target: string, next: SessionPlace) {
    if (target !== hostId) onHostChange(target);
    // Also from a vendor: a host's place takes the session back to the host.
    if (next !== place || atVendor) onPlaceChange(next);
    close();
  }

  /** The host an agent's cloud starts from; Codex's then asks for its environment. */
  function pickStartFrom(from: PlaceHost, by: HostCloudRow) {
    onHostCloudChange(from.value, by.agent);
    if (by.agent === 'codex' && environments) {
      popup.show({
        kind: 'environments',
        cloud: by,
        host: { value: from.value, label: from.label },
      });
    } else close();
  }

  function pickVendor(next: PlaceCloud) {
    if (next.connected) onCloudChange(next.value);
    else onConnectCloud();
    close();
  }

  function choose(row: PlaceRow) {
    switch (row.kind) {
      case 'host':
        popup.show({ kind: 'host', host: row.host });
        return;
      case 'host-cloud':
        if (row.cloud.host) popup.show({ kind: 'start-from', cloud: row.cloud });
        return;
      case 'vendor':
        pickVendor(row.vendor);
        return;
      case 'place':
        pickPlace(row.host.value, row.place);
        return;
      case 'start-from':
        if (!row.host.disabled) pickStartFrom(row.host, row.cloud);
    }
  }

  return (
    <Popover open={popup.open} onOpenChange={popup.onOpenChange}>
      <PopoverTrigger
        render={
          <ChipSelectTrigger
            icon={vendor ? <AgentMark agent={vendor.agent} /> : <PlaceIcon place={place} />}
            open={popup.open}
            disabled={disabled}
            variant="tab"
            aria-label={t('sessions.new.host.label')}
          >
            <PlaceName
              vendor={vendor}
              hostLabel={hosts.find((candidate) => candidate.value === hostId)?.label}
              picked={picked}
              environment={environment}
              loading={loading}
            />
          </ChipSelectTrigger>
        }
      />
      <ChipSelectPopup width={320} maxHeight={420}>
        <ChipSelectCombobox
          // A pane or tab of its own starts its highlight on its own first row.
          resetOn={pane.kind === 'root' ? `root-${tab}` : pane.kind}
          query={query}
          onQueryChange={popup.search}
          onBack={pane.kind === 'root' ? undefined : popup.back}
          // The environments pane's search can be an id to use as typed, which
          // Enter would trade for the first row if one were lit.
          autoHighlight={pane.kind === 'environments' ? false : 'always'}
        >
          <ChipSelectSearch
            placeholder={list.search}
            aria-label={list.search}
            onKeyDown={popup.onSearchKeyDown}
          />
          <PlacePaneHead
            pane={pane}
            tab={tab}
            counts={loading ? null : { hosts: rootRows.hosts.length, cloud: rootRows.cloud.length }}
            onPickTab={popup.pickTab}
            onBack={popup.back}
          />
          {pane.kind === 'environments' && environments ? (
            environments({ hostId: pane.host.value, query, close })
          ) : (
            <ChipSelectList
              aria-label={t(
                pane.kind === 'host' ? 'sessions.new.where.label' : 'sessions.new.host.label',
              )}
              loading={list.loading}
              loadingText={t('sessions.new.host.loading')}
              empty={list.rows.length === 0}
              emptyText={list.empty}
            >
              {list.rows.map((row) => (
                <PlaceRowItem
                  key={row.value}
                  row={row}
                  picked={picked}
                  onClick={() => choose(row)}
                />
              ))}
            </ChipSelectList>
          )}
        </ChipSelectCombobox>
        <ChipSelectActionRow
          action={{ label: t('sessions.new.host.add'), onSelect: onAddHost }}
          onClose={close}
        />
      </ChipSelectPopup>
    </Popover>
  );
}
