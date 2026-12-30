import type { ChipSelectOption } from '@oppenheimer/design-system-web';
import { SESSION_PLACES, type SessionPlace } from '@oppenheimer/shared/schemas/session';
import type { TFunction } from 'i18next';
import {
  filterOptions,
  type HostCloudRow,
  hostCloudCopy,
  type PlaceCloud,
  type PlaceHost,
  type StartFromHost,
} from '../../../../../lib/session-options';
import type { PlacePane, PlaceTab } from './place-pane';

/**
 * A row of the place chip's list: the option the search matches, and what it
 * stands for, which is how it is drawn (`PlaceRowItem`) and what a pick of it
 * does (`PlaceSelect`).
 */
export type PlaceRow = ChipSelectOption &
  (
    | { kind: 'host'; host: PlaceHost }
    | { kind: 'host-cloud'; cloud: HostCloudRow }
    | { kind: 'vendor'; vendor: PlaceCloud }
    | { kind: 'place'; host: PlaceHost; place: SessionPlace }
    | { kind: 'start-from'; cloud: HostCloudRow; host: StartFromHost }
  );

/**
 * The root's rows, a list per tab: both filter under the one search, so each
 * tab's count says what it holds. The vendors do not wait for the hosts; the
 * host-cloud rows do, since a loading host list has no host to start a cloud
 * from yet.
 */
export function rootRowsOf(
  offered: { hosts: PlaceHost[]; hostClouds: HostCloudRow[]; clouds: PlaceCloud[] },
  term: string,
  loading: boolean,
  t: TFunction,
): Record<PlaceTab, PlaceRow[]> {
  const hostClouds = loading ? [] : offered.hostClouds;
  return {
    hosts: filterOptions<PlaceRow>(
      offered.hosts.map((host) => ({ ...host, kind: 'host', host })),
      term,
    ),
    cloud: filterOptions<PlaceRow>(
      [
        ...hostClouds.map(
          (cloud): PlaceRow => ({
            kind: 'host-cloud',
            cloud,
            // No host id or vendor id is spelled this way.
            value: `${cloud.agent}-cloud`,
            label: t(hostCloudCopy(cloud.agent).where.label),
            description: cloud.host?.label,
          }),
        ),
        ...offered.clouds.map((vendor): PlaceRow => ({ ...vendor, kind: 'vendor', vendor })),
      ],
      term,
    ),
  };
}

/**
 * The open list and what is said around its rows: the root's tab or a pane's.
 * Only the hosts wait on a read; the panes list what is here.
 */
export function placeListOf(
  pane: PlacePane,
  tab: PlaceTab,
  rootRows: Record<PlaceTab, PlaceRow[]>,
  { term, loading, failure }: { term: string; loading: boolean; failure: string | undefined },
  t: TFunction,
): { rows: PlaceRow[]; search: string; empty: string; loading: boolean } {
  const ofHosts = {
    search: t('sessions.new.host.search'),
    empty: failure ?? t('sessions.new.host.empty'),
    loading: false,
  };
  switch (pane.kind) {
    case 'environments':
      return {
        rows: [],
        search: t('sessions.new.codexEnvironment.search'),
        empty: t('sessions.new.codexEnvironment.empty'),
        loading: false,
      };
    case 'host':
      return {
        ...ofHosts,
        rows: filterOptions<PlaceRow>(
          SESSION_PLACES.map((place) => ({
            kind: 'place',
            host: pane.host,
            place,
            value: place,
            label: t(`sessions.new.where.${place}.label`),
            description: t(`sessions.new.where.${place}.description`),
          })),
          term,
        ),
      };
    case 'start-from':
      return {
        ...ofHosts,
        rows: filterOptions<PlaceRow>(
          pane.cloud.startFrom.map((host) => ({
            ...host,
            kind: 'start-from',
            cloud: pane.cloud,
            host,
          })),
          term,
        ),
      };
    case 'root':
      if (tab === 'hosts') return { ...ofHosts, rows: rootRows.hosts, loading };
      return {
        rows: rootRows.cloud,
        search: t('sessions.new.where.searchClouds'),
        empty: t('sessions.new.where.cloudsEmpty'),
        loading: false,
      };
  }
}
