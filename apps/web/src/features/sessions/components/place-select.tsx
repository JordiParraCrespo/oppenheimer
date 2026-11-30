import {
  AgentMark,
  ChipSelectActionRow,
  ChipSelectBack,
  ChipSelectCombobox,
  ChipSelectHeading,
  ChipSelectItem,
  ChipSelectList,
  type ChipSelectOption,
  ChipSelectPopup,
  ChipSelectSearch,
  ChipSelectTab,
  ChipSelectTabs,
  ChipSelectTrigger,
  dotVariants,
  Popover,
  PopoverTrigger,
  Skeleton,
} from '@oppenheimer/design-system-web';
import { ChevronRight } from '@oppenheimer/design-system-web/icons';
import type { CodingAgentId, HostCloudAgentId } from '@oppenheimer/shared/agents';
import type { CloudAgentProviderId } from '@oppenheimer/shared/schemas/cloud-agent';
import { SESSION_PLACES, type SessionPlace } from '@oppenheimer/shared/schemas/session';
import type { KeyboardEvent, ReactNode } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  filterOptions,
  type HostCloudRow,
  hostCloudCopy,
  type PlaceCloud,
  type PlaceHost,
  placeLabelKey,
} from '../lib/session-options';
import { HostCloudItem } from './host-cloud-item';
import { PlaceIcon } from './place-icon';
import { StartFromHead } from './start-from-head';
import { StartFromItem } from './start-from-item';

/** A host-cloud row's value: no host id or vendor id is spelled this way. */
function hostCloudRowValue(agent: HostCloudAgentId): string {
  return `${agent}-cloud`;
}

/**
 * What the list shows: the hosts and the clouds, a host's places, or the
 * hosts an agent's cloud starts from. Each kind has its rows, its pick, its
 * row and its heading, chosen once by `pane.kind`.
 */
type Pane =
  | { kind: 'root' }
  | { kind: 'host'; host: PlaceHost }
  | { kind: 'start-from'; cloud: HostCloudRow }
  | { kind: 'environments'; cloud: HostCloudRow; host: { value: string; label: string } };

const ROOT: Pane = { kind: 'root' };

/** The root's two lists, a tab each: the hosts, and the clouds. */
type Tab = 'hosts' | 'cloud';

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
 * Each pane is one list under one search: the tab's hosts or clouds, a host's
 * places, or the hosts to start from. The arrows move through it and Enter
 * takes the row, as in `ChipSelect`; → opens a row with a pane behind it,
 * ← or Backspace in an empty search steps back, and Tab / Shift+Tab move
 * between the tabs before they move the focus on.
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
  const [open, setOpen] = useState(false);
  const [pane, setPane] = useState<Pane>(ROOT);
  const [tab, setTab] = useState<Tab>('hosts');
  const [query, setQuery] = useState('');

  const host = hosts.find((candidate) => candidate.value === hostId) ?? null;
  const atVendor = cloud !== null;
  const pickedCloud = atVendor
    ? (clouds.find((candidate) => candidate.value === cloud) ?? null)
    : null;
  const term = query.trim().toLowerCase();

  // Both tabs filter under the one search, so each tab's count says what it
  // holds. The vendors do not wait for the hosts; the host-cloud rows do,
  // since a loading host list has no host to start a cloud from yet.
  const hostRows = pane.kind === 'root' ? filterOptions<PlaceHost>(hosts, term) : [];
  const cloudRows =
    pane.kind === 'root'
      ? filterOptions<ChipSelectOption>(
          // Searchable as the vendors are; `HostCloudItem` draws them.
          [
            ...(loading
              ? []
              : hostClouds.map((row) => ({
                  value: hostCloudRowValue(row.agent),
                  label: t(hostCloudCopy(row.agent).where.label),
                  description: row.host?.label,
                }))),
            ...clouds,
          ],
          term,
        )
      : [];

  // The open list and what is said around its rows, decided once: the root's
  // tab or a pane. Only the hosts wait on a read; the panes list what is here.
  const hostsList = {
    search: t('sessions.new.host.search'),
    empty: failure ?? t('sessions.new.host.empty'),
    loading: false,
  };
  const list: { rows: ChipSelectOption[]; search: string; empty: string; loading: boolean } =
    pane.kind === 'environments'
      ? {
          rows: [],
          search: t('sessions.new.codexEnvironment.search'),
          empty: t('sessions.new.codexEnvironment.empty'),
          loading: false,
        }
      : pane.kind === 'host'
        ? {
            ...hostsList,
            rows: filterOptions<ChipSelectOption>(
              SESSION_PLACES.map((candidate) => ({
                value: candidate,
                label: t(`sessions.new.where.${candidate}.label`),
                description: t(`sessions.new.where.${candidate}.description`),
                leading: <PlaceIcon place={candidate} />,
              })),
              term,
            ),
          }
        : pane.kind === 'start-from'
          ? { ...hostsList, rows: filterOptions(pane.cloud.startFrom, term) }
          : tab === 'hosts'
            ? { ...hostsList, rows: hostRows, loading: Boolean(loading) }
            : {
                rows: cloudRows,
                search: t('sessions.new.where.searchClouds'),
                empty: t('sessions.new.where.cloudsEmpty'),
                loading: false,
              };
  const rows = list.rows;
  // While the hosts load, a bar holds the name's place: the word "Host" would
  // read as no host picked, and the chips after it would move when the name
  // lands.
  const hostName =
    host?.label ??
    (loading ? (
      <Skeleton shape="sm" className="inline-block h-2.5 w-16 align-middle" />
    ) : (
      t('sessions.new.host.placeholder')
    ));

  function show(next: { pane?: Pane; query?: string }) {
    if (next.pane) setPane(next.pane);
    setQuery(next.query ?? '');
  }

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) setTab(atVendor || place === 'cloud' ? 'cloud' : 'hosts');
    else show({ pane: ROOT });
  }

  function pickTab(next: Tab) {
    setTab(next);
  }

  /** The pane a step back leads to: Environments to Start from, any other to the root. */
  function back() {
    if (pane.kind === 'environments') show({ pane: { kind: 'start-from', cloud: pane.cloud } });
    else if (pane.kind !== 'root') show({ pane: ROOT });
  }

  /**
   * The keys past ↑ ↓ and Enter, which the combobox has: → opens the lit row
   * when it leads somewhere (a host, a host's cloud), ← and Backspace in an
   * empty search step back out, and Tab moves on to Cloud, Shift+Tab back to Hosts. ← and
   * → move the caret first: they act only with it at the search's edge.
   */
  function onSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.nativeEvent.isComposing) return;
    const input = event.currentTarget;
    const caret = input.selectionStart === input.selectionEnd ? input.selectionStart : null;
    switch (event.key) {
      case 'ArrowRight': {
        if (event.shiftKey || caret !== input.value.length) return;
        const id = input.getAttribute('aria-activedescendant');
        const lit = id ? document.getElementById(id) : null;
        if (!lit?.hasAttribute('data-drill')) return;
        event.preventDefault();
        lit.click();
        return;
      }
      case 'ArrowLeft':
        if (event.shiftKey || caret !== 0 || pane.kind === 'root') return;
        event.preventDefault();
        back();
        return;
      case 'Backspace':
        if (input.value !== '' || pane.kind === 'root') return;
        event.preventDefault();
        back();
        return;
      case 'Tab': {
        // Tab walks Hosts → Cloud and Shift+Tab back; past either end it moves
        // the focus as it always does, so Add host… stays in reach.
        const next = event.shiftKey ? 'hosts' : 'cloud';
        if (pane.kind !== 'root' || tab === next) return;
        event.preventDefault();
        pickTab(next);
        return;
      }
    }
  }

  /** A place on a host, from its pane. */
  function pickPlace(target: string, next: SessionPlace) {
    if (target !== hostId) onHostChange(target);
    // Also from a vendor: a host's place takes the session back to the host.
    if (next !== place || atVendor) onPlaceChange(next);
    onOpenChange(false);
  }

  function choose(row: ChipSelectOption) {
    switch (pane.kind) {
      case 'host': {
        const next = SESSION_PLACES.find((candidate) => candidate === row.value);
        if (next) pickPlace(pane.host.value, next);
        return;
      }
      case 'start-from': {
        const from = pane.cloud.startFrom.find((candidate) => candidate.value === row.value);
        if (from && !from.disabled) {
          onHostCloudChange(from.value, pane.cloud.agent);
          if (pane.cloud.agent === 'codex' && environments) {
            show({
              pane: {
                kind: 'environments',
                cloud: pane.cloud,
                host: { value: from.value, label: from.label },
              },
            });
          } else onOpenChange(false);
        }
        return;
      }
      case 'environments':
        return;
      case 'root':
        chooseAtRoot(row);
    }
  }

  function chooseAtRoot(row: ChipSelectOption) {
    const hostCloud = hostClouds.find(
      (candidate) => hostCloudRowValue(candidate.agent) === row.value,
    );
    if (hostCloud) {
      if (hostCloud.host) show({ pane: { kind: 'start-from', cloud: hostCloud } });
      return;
    }
    const vendor = clouds.find((candidate) => candidate.value === row.value);
    if (vendor) {
      if (vendor.connected) onCloudChange(vendor.value);
      else onConnectCloud();
      onOpenChange(false);
      return;
    }
    const picked = hosts.find((candidate) => candidate.value === row.value);
    if (picked) show({ pane: { kind: 'host', host: picked } });
  }

  /** One row of the list; the combobox around them walks them with the arrows. */
  function row(option: ChipSelectOption) {
    switch (pane.kind) {
      case 'host':
        return (
          <ChipSelectItem
            key={option.value}
            selected={!atVendor && pane.host.value === hostId && option.value === place}
            aria-label={option.label}
            leading={option.leading}
            description={option.description}
            onClick={() => choose(option)}
          >
            {option.label}
          </ChipSelectItem>
        );
      case 'start-from': {
        const from = pane.cloud.startFrom.find((candidate) => candidate.value === option.value);
        return from ? (
          <StartFromItem
            key={from.value}
            host={from}
            selected={
              !atVendor &&
              place === 'cloud' &&
              cloudAgent === pane.cloud.agent &&
              from.value === hostId
            }
            onClick={() => choose(from)}
          />
        ) : null;
      }
      case 'root':
        return rootRow(option);
      case 'environments':
        return null;
    }
  }

  function rootRow(option: ChipSelectOption) {
    const hostCloud = hostClouds.find(
      (candidate) => hostCloudRowValue(candidate.agent) === option.value,
    );
    if (hostCloud) {
      return (
        <HostCloudItem
          key={option.value}
          agent={hostCloud.agent}
          host={hostCloud.host}
          selected={!atVendor && place === 'cloud' && cloudAgent === hostCloud.agent}
          onClick={() => choose(option)}
        />
      );
    }
    const vendor = clouds.find((candidate) => candidate.value === option.value);
    const machine = vendor ? null : hosts.find((candidate) => candidate.value === option.value);
    const chosen = vendor ? vendor.value === cloud : !atVendor && option.value === hostId;
    return (
      <ChipSelectItem
        key={option.value}
        selected={chosen}
        // A host opens its Start in pane, so → opens it as a click does.
        data-drill={vendor ? undefined : ''}
        aria-label={option.label}
        leading={
          vendor ? (
            <AgentMark agent={vendor.agent} />
          ) : (
            <span className={dotVariants({ state: machine?.online ? 'running' : 'idle' })} />
          )
        }
        trailing={
          <span className="flex min-w-0 shrink items-center gap-1.5 text-xs text-fg-muted">
            <span className="truncate">
              {chosen && !vendor ? t(placeLabelKey(place, cloudAgent)) : option.description}
            </span>
            {vendor ? null : <ChevronRight className="size-3.5 shrink-0 text-fg-subtle" />}
          </span>
        }
        onClick={() => choose(option)}
      >
        {option.label}
      </ChipSelectItem>
    );
  }

  /** The way back to the root, naming the pane, and the pane's heading. */
  function paneHead() {
    switch (pane.kind) {
      case 'host':
        return (
          <>
            <ChipSelectBack onClick={() => show({ pane: ROOT })}>
              <span className="flex items-center gap-2">
                <span className={dotVariants({ state: pane.host.online ? 'running' : 'idle' })} />
                {pane.host.label}
                {pane.host.description ? (
                  <span className="truncate text-fg-muted">{pane.host.description}</span>
                ) : null}
              </span>
            </ChipSelectBack>
            <ChipSelectHeading>{t('sessions.new.where.startIn')}</ChipSelectHeading>
          </>
        );
      case 'start-from':
        return <StartFromHead agent={pane.cloud.agent} onBack={() => show({ pane: ROOT })} />;
      case 'environments':
        return (
          <ChipSelectBack onClick={() => show({ pane: { kind: 'start-from', cloud: pane.cloud } })}>
            <span className="flex items-center gap-2">
              <AgentMark agent={pane.cloud.agent} />
              {pane.host.label}
            </span>
          </ChipSelectBack>
        );
      case 'root':
        return (
          <ChipSelectTabs aria-label={t('sessions.new.where.label')}>
            <ChipSelectTab
              selected={tab === 'hosts'}
              count={loading ? undefined : hostRows.length}
              onClick={() => pickTab('hosts')}
            >
              {t('sessions.new.where.hosts')}
            </ChipSelectTab>
            <ChipSelectTab
              selected={tab === 'cloud'}
              count={loading ? undefined : cloudRows.length}
              onClick={() => pickTab('cloud')}
            >
              {t('sessions.new.where.clouds')}
            </ChipSelectTab>
          </ChipSelectTabs>
        );
    }
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={
          <ChipSelectTrigger
            icon={
              pickedCloud ? <AgentMark agent={pickedCloud.agent} /> : <PlaceIcon place={place} />
            }
            open={open}
            disabled={disabled}
            variant="tab"
            aria-label={t('sessions.new.host.label')}
          >
            {pickedCloud ? (
              `${pickedCloud.label} · ${t('sessions.new.where.atVendor')}`
            ) : place === 'cloud' && cloudAgent === 'codex' && environment ? (
              <>
                {environment} · {hostName}
              </>
            ) : (
              <>
                {hostName} · {t(placeLabelKey(place, cloudAgent))}
              </>
            )}
          </ChipSelectTrigger>
        }
      />
      <ChipSelectPopup width={320} maxHeight={420}>
        <ChipSelectCombobox
          // A pane or tab of its own starts its highlight on its own first row.
          resetOn={pane.kind === 'root' ? `root-${tab}` : pane.kind}
          query={query}
          onQueryChange={(next) => show({ query: next })}
          // The environments pane's search can be an id to use as typed, which
          // Enter would trade for the first row if one were lit.
          autoHighlight={pane.kind === 'environments' ? false : 'always'}
        >
          <ChipSelectSearch
            placeholder={list.search}
            aria-label={list.search}
            onKeyDown={onSearchKeyDown}
          />
          {paneHead()}
          {pane.kind === 'environments' && environments ? (
            environments({
              hostId: pane.host.value,
              query,
              close: () => onOpenChange(false),
            })
          ) : (
            <ChipSelectList
              aria-label={t(
                pane.kind === 'host' ? 'sessions.new.where.label' : 'sessions.new.host.label',
              )}
              loading={list.loading}
              loadingText={t('sessions.new.host.loading')}
              empty={rows.length === 0}
              emptyText={list.empty}
            >
              {rows.map(row)}
            </ChipSelectList>
          )}
        </ChipSelectCombobox>
        <ChipSelectActionRow
          action={{ label: t('sessions.new.host.add'), onSelect: onAddHost }}
          onClose={() => onOpenChange(false)}
        />
      </ChipSelectPopup>
    </Popover>
  );
}
