import { createFileRoute } from '@tanstack/react-router';
import { profileSearchSchema } from '@/profile/screens/profile-settings/lib/profile-search';
import { ProfileSettingsScreen } from '@/profile/screens/profile-settings/profile-settings';

/** Settings → Profile: the account's own facts, how it signs in, and deleting it. */
export const Route = createFileRoute('/_authenticated/settings/profile')({
  component: ProfileSettingsScreen,
  validateSearch: profileSearchSchema,
});
