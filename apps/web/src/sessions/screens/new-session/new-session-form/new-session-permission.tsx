import { takesPermission } from '@oppenheimer/frontend-consumer';
import { PermissionSelect } from '@oppenheimer/frontend-web';
import { useController, useWatch } from 'react-hook-form';
import { useNewSessionDraft } from './hooks/use-new-session-form';

/**
 * The permission menu, bound to the draft. Drawn only where the person picks
 * the level (`takesPermission`).
 */
export function NewSessionPermission() {
  const { control } = useNewSessionDraft();
  // One answer from the three fields, so a pick that leaves it as it was
  // redraws nothing here.
  const shown = useWatch({
    control,
    name: ['agent', 'where', 'cloudProvider'],
    compute: ([agent, where, cloudProvider]) => takesPermission({ agent, where, cloudProvider }),
  });
  const { field } = useController({ control, name: 'permission' });

  if (!shown) return null;

  return <PermissionSelect value={field.value} onValueChange={field.onChange} />;
}
