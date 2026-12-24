import type { ProfileEntity } from '@oppenheimer/frontend-consumer';
import { useUpdateMyProfile } from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import type * as React from 'react';
import { useTranslation } from 'react-i18next';
import { ProfileForm, type ProfileFormValues } from '../forms/profile-form';

function profileValues(profile: ProfileEntity): ProfileFormValues {
  return {
    firstName: profile.firstName,
    lastName: profile.lastName,
    username: profile.username ?? '',
  };
}

/**
 * The profile card: its rows, then full name and username and the save row
 * under them. The write answers with the whole profile, which the hook puts in
 * the cache; the form takes that answer back, so after a save the card is
 * clean and reads Saved.
 */
export function ProfileNameSection({
  profile,
  children,
}: {
  profile: ProfileEntity;
  /** The card's other rows (picture, email), which save on their own. */
  children?: React.ReactNode;
}) {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  const update = useUpdateMyProfile();

  return (
    <ProfileForm
      values={profileValues(profile)}
      isPending={update.isPending}
      saved={update.isSuccess}
      error={
        update.isError ? resolveError(update.error, t('settings.profile.saveFailed')) : undefined
      }
      onSubmit={(changes, onSaved) =>
        update.mutate(changes, { onSuccess: (saved) => onSaved(profileValues(saved)) })
      }
      onDiscard={() => update.reset()}
    >
      {children}
    </ProfileForm>
  );
}
