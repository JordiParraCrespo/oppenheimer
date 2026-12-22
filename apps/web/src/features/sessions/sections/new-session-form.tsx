import { useSearch } from '@tanstack/react-router';
import { type ReactNode, useRef } from 'react';
import {
  NewSessionFormContext,
  NewSessionLandingContext,
  useNewSessionForm,
} from '../hooks/use-new-session-form';
import { NewSessionAgent } from './new-session-agent';
import { NewSessionName } from './new-session-name';
import { NewSessionPermission } from './new-session-permission';
import { NewSessionPrepare } from './new-session-prepare';
import { NewSessionProject } from './new-session-project';
import { NewSessionScope } from './new-session-scope';
import { NewSessionSend } from './new-session-send';

/**
 * New session: the draft's store and where each control sits. This section
 * holds and reads no field: the draft (`useNewSessionForm`) goes down a
 * context whose value never changes, and each chip binds one field and
 * fetches its own list. So a pick re-renders the chips reading that field, a
 * list settle the chip drawing it, a keystroke only the textarea, and this
 * renders once. The chips go to `NewSessionSend` as elements so its re-renders
 * leave them still; the shape does not lean on the React Compiler, and
 * `new-session-form-render.spec.tsx` holds it.
 *
 * The layout: the heading, over the box the project (it fills the rest in,
 * so it is picked first) and the name, both required, the box, and under it
 * one row of choices — where it runs and what it may touch on the left
 * (`NewSessionScope`, then the permission level), the agent and effort on the
 * right. The address can seed the draft (`new-session-search.ts`): it is read
 * once, for the store's first values.
 */
export function NewSessionForm({ heading }: { heading?: ReactNode }) {
  const search = useSearch({ from: '/_authenticated/sessions/new' });
  const { form, fillable } = useNewSessionForm({
    where: search.where,
    hostId: search.host,
    agent: search.agent,
    path: search.path,
  });

  const required = useRef<HTMLDivElement>(null);

  return (
    <NewSessionFormContext.Provider value={form}>
      <NewSessionLandingContext.Provider value={fillable}>
        <NewSessionPrepare />
        {heading}
        <div ref={required} className="-mb-2 flex min-w-0 items-center gap-1">
          <NewSessionProject />
          <NewSessionName />
        </div>
        <NewSessionSend
          // Send moves the focus to the first of the two it finds missing.
          required={required}
          // Pending is `loading`, settled-and-empty is the empty line plus the
          // chip's own foot action, and `disabled` is only for a chip this
          // screen forbids — which none of these are.
          scope={<NewSessionScope />}
          tools={<NewSessionPermission />}
          engine={<NewSessionAgent />}
        />
      </NewSessionLandingContext.Provider>
    </NewSessionFormContext.Provider>
  );
}
