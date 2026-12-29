import { ChipSelect } from '@oppenheimer/design-system-web';
import { Cloud, Cpu } from '@oppenheimer/design-system-web/icons';
import {
  type HostEntity,
  placeAgentFor,
  type StartPlace,
  type StartSessionValues,
} from '@oppenheimer/frontend-consumer';
import { defaultModelFor } from '@oppenheimer/shared/agents';
import { AUTOMATION_PLACE_RULES, isVendorPlace } from '@oppenheimer/shared/automations';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { cloudHostOptions, hostOptions } from './lib/host-options';
import { parseWhere, placeOptions, whereChipOptions, whereValue } from './lib/start-session';

/**
 * Where the session runs, bound to the form: the host and where on it as one
 * chip (`whereChipOptions`). A pick takes what belonged to the last one with
 * it: the folder, which is one host's, and a model of another agent or of the
 * vendor's.
 */
export function StartSessionWhere({
  form,
  place,
  hostId,
  hosts,
  vendors,
}: {
  form: Pick<UseFormReturn<StartSessionValues>, 'getValues' | 'setValue'>;
  place: StartPlace;
  hostId: string;
  hosts: readonly HostEntity[];
  /** The clouds the reader holds a key for; any other is listed disabled. */
  vendors: readonly string[];
}) {
  const { t } = useTranslation();
  const { getValues, setValue } = form;

  const pick = (value: string) => {
    const next = parseWhere(value);
    if (!next) return;
    const leftVendor = isVendorPlace(place);
    setValue('place', next.place);
    if (next.hostId && next.hostId !== hostId) {
      setValue('hostId', next.hostId);
      setValue('folder', null);
    }
    const agent = placeAgentFor(next.place, getValues('agent'));
    if (isVendorPlace(next.place)) setValue('model', null);
    else if (agent !== getValues('agent') || leftVendor) {
      setValue('agent', agent);
      setValue('model', defaultModelFor(agent));
    }
  };

  return (
    <ChipSelect
      value={whereValue(place, hostId)}
      onValueChange={pick}
      options={whereChipOptions({
        places: placeOptions(t, (provider) => vendors.includes(provider)),
        hosts: hostOptions(hosts, t),
        cloudHosts: cloudHostOptions(hosts, t),
      })}
      width={320}
      icon={AUTOMATION_PLACE_RULES[place].host === 'runs' ? <Cpu /> : <Cloud />}
      variant="tab"
      aria-label={t('tasks.start.where')}
      placeholder={t('tasks.start.hostPlaceholder')}
      searchPlaceholder={t('tasks.start.whereSearch')}
      emptyText={t('tasks.start.noPlaces')}
    />
  );
}
