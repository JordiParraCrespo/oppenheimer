import type { AutomationDraft } from '@oppenheimer/frontend-consumer';
import {
  AUTOMATION_PLACES,
  type AutomationPlace,
  isVendorPlace,
} from '@oppenheimer/shared/automations';

/** What still blocks each step, or `null` when it is complete. */
export type DraftGap = 'name' | 'prompt' | 'trigger' | 'where' | null;

/** The first thing the draft still lacks, in the order the steps ask for it. */
export function firstGap(
  taskGap: 'name' | 'prompt' | null,
  done: { trigger: boolean; where: boolean },
): DraftGap {
  if (taskGap) return taskGap;
  if (!done.trigger) return 'trigger';
  return done.where ? null : 'where';
}

export function whereGap(draft: AutomationDraft): DraftGap {
  const placed = isVendorPlace(draft.place) || Boolean(draft.hostId);
  return draft.projectId && draft.repositoryKeys.length && placed ? null : 'where';
}

/**
 * The places as Runs in lists them, from `AUTOMATION_PLACES`: a vendor's is
 * offered once the reader holds a key for it, and stays offered to an
 * automation already there.
 */
export function placeOptions(
  t: (key: PlaceCopyKey) => string,
  connected: (provider: AutomationPlace) => boolean,
  current: AutomationPlace,
) {
  return AUTOMATION_PLACES.map((place) => {
    const copy = PLACE_COPY[place];
    const ready = !isVendorPlace(place) || connected(place);
    return {
      value: place,
      label: t(copy.label),
      // Picking it with no key would save an automation that pauses on its first run.
      disabled: !ready && place !== current,
      description: t(ready ? copy.description : copy.connect),
    };
  });
}

const PLACE_COPY = {
  host: {
    label: 'automations.editor.placeHost',
    description: 'automations.editor.placeHostDesc',
    connect: 'automations.editor.placeHostDesc',
  },
  'claude-cloud': {
    label: 'automations.editor.placeClaudeCloud',
    description: 'automations.editor.placeClaudeCloudDesc',
    connect: 'automations.editor.placeClaudeCloudDesc',
  },
  cursor: {
    label: 'automations.editor.placeCursor',
    description: 'automations.editor.placeCursorDesc',
    connect: 'automations.editor.placeCursorConnect',
  },
} as const satisfies Record<AutomationPlace, Record<'label' | 'description' | 'connect', string>>;

type PlaceCopyKey =
  (typeof PLACE_COPY)[AutomationPlace][keyof (typeof PLACE_COPY)[AutomationPlace]];
