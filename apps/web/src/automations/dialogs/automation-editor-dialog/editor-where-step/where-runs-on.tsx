import { FieldSelect, FieldSelectGroup, FieldSelectRow } from '@oppenheimer/design-system-web';
import { Bot, Cloud, Cpu, Layers } from '@oppenheimer/design-system-web/icons';
import {
  AUTOMATION_AGENTS,
  type AutomationDraft,
  placePatch,
} from '@oppenheimer/frontend-consumer';
import { CODING_AGENTS, type CodingAgentId } from '@oppenheimer/shared/agents';
import {
  AUTOMATION_PLACE_RULES,
  AUTOMATION_PLACES,
  type AutomationPlace,
} from '@oppenheimer/shared/automations';
import { useTranslation } from 'react-i18next';
import { placeOptions } from '../lib/automation-draft';
import { useRunsOn } from './hooks/use-runs-on';
import { hostRowsOf } from './lib/host-rows';
import type { WherePatch } from './lib/where-patch';

const DEFAULT_MODEL = '__default__';

function isAutomationPlace(value: string): value is AutomationPlace {
  return (AUTOMATION_PLACES as readonly string[]).includes(value);
}

/**
 * Runs on, the second card of Where it runs: where — a host, Claude Code's
 * cloud from a host, or Cursor's cloud with no host — then the host, the agent
 * and its model, as far as that place has them. Cursor is offered once the
 * reader has a key for it.
 */
export function WhereRunsOn({
  draft,
  projectHostId,
  onChange,
}: {
  draft: Pick<AutomationDraft, 'place' | 'hostId' | 'agent' | 'model'>;
  /** The picked project's default host, for a place that needs one and none is picked. */
  projectHostId: string | null | undefined;
  onChange: (patch: WherePatch) => void;
}) {
  const { t } = useTranslation();
  const runsOn = useRunsOn(draft);
  const { hosts } = runsOn;
  const rule = AUTOMATION_PLACE_RULES[draft.place];
  const startsCloud = rule.host === 'starts';

  return (
    <div className="flex flex-col gap-2">
      <span className="eyebrow">{t('automations.editor.runsOn')}</span>
      <FieldSelectGroup>
        <FieldSelectRow icon={<Cloud />} label={t('automations.editor.runsIn')}>
          <FieldSelect
            variant="quiet"
            aria-label={t('automations.editor.runsIn')}
            placeholder={t('automations.editor.placeHost')}
            searchPlaceholder={t('automations.editor.runsIn')}
            emptyText={(query) => t('automations.editor.noMatch', { query })}
            value={draft.place}
            options={placeOptions(t, runsOn.connected, draft.place)}
            onValueChange={(place) => {
              if (!isAutomationPlace(place)) return;
              onChange(placePatch(draft, place, projectHostId ?? hosts[0]?.id ?? null));
            }}
          />
        </FieldSelectRow>
        {rule.host === null ? null : (
          <FieldSelectRow
            icon={<Cpu />}
            label={startsCloud ? t('automations.editor.startedFrom') : t('automations.editor.host')}
          >
            <FieldSelect
              variant="quiet"
              aria-label={t('automations.editor.host')}
              placeholder={t('automations.editor.chooseHost')}
              searchPlaceholder={t('automations.editor.searchHosts')}
              emptyText={(query) => t('automations.editor.noMatch', { query })}
              value={draft.hostId}
              // The account a cloud run goes out on is the picked host's.
              meta={
                startsCloud
                  ? (hosts.find((host) => host.id === draft.hostId)?.details.claudeAccount ??
                    undefined)
                  : undefined
              }
              options={hostRowsOf(hosts, startsCloud, t)}
              onValueChange={(hostId) => onChange({ hostId })}
            />
          </FieldSelectRow>
        )}
        {rule.agent === null ? (
          <FieldSelectRow icon={<Bot />} label={t('automations.editor.agent')}>
            <FieldSelect
              variant="quiet"
              aria-label={t('automations.editor.agent')}
              searchPlaceholder={t('automations.editor.searchAgents')}
              placeholder={t('automations.editor.chooseAgent')}
              emptyText={(query) => t('automations.editor.noMatch', { query })}
              value={draft.agent}
              options={AUTOMATION_AGENTS.map((agent) => ({
                value: agent,
                label: CODING_AGENTS[agent].label,
              }))}
              onValueChange={(agent) =>
                onChange({
                  agent: agent as CodingAgentId,
                  ...(agent !== draft.agent ? { model: null } : {}),
                })
              }
            />
          </FieldSelectRow>
        ) : null}
        <FieldSelectRow icon={<Layers />} label={t('automations.editor.model')}>
          <FieldSelect
            variant="quiet"
            aria-label={t('automations.editor.model')}
            searchPlaceholder={t('automations.editor.searchModels')}
            placeholder={t('automations.editor.chooseModel')}
            emptyText={(query) => t('automations.editor.noMatch', { query })}
            value={draft.model ?? DEFAULT_MODEL}
            options={[
              {
                value: DEFAULT_MODEL,
                label: runsOn.vendor
                  ? t('automations.editor.vendorDefault')
                  : t('automations.editor.agentDefault'),
              },
              ...runsOn.models.map((model) => ({ value: model.id, label: model.label })),
            ]}
            onValueChange={(model) => onChange({ model: model === DEFAULT_MODEL ? null : model })}
          />
        </FieldSelectRow>
      </FieldSelectGroup>
    </div>
  );
}
