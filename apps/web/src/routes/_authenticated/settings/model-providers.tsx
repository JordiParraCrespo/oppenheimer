import { createFileRoute } from '@tanstack/react-router';
import { modelProvidersSearchSchema } from '@/bots/lib/model-providers-search';
import { ModelProvidersSettingsScreen } from '@/bots/screens/model-providers-settings/model-providers-settings';

/** Settings → Model providers: the workspace's keys, and what voice runs on (`?tab=voice`). */
export const Route = createFileRoute('/_authenticated/settings/model-providers')({
  validateSearch: modelProvidersSearchSchema,
  component: ModelProvidersSettingsScreen,
});
