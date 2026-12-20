import type { AutomationEntity } from '@oppenheimer/frontend-consumer';
import { useAutomation } from '@oppenheimer/frontend-consumer/react';
import { AppError } from '@oppenheimer/frontend-core';
import { RecordState } from '@oppenheimer/frontend-mobile';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AutomationActions } from '../sections/automation-actions';
import { AutomationDetail } from '../sections/automation-detail';
import { RunNow } from '../sections/run-now';

/**
 * One automation, opened from the list: its name in the navigation bar with
 * its ··· menu, its page, and Run now at the foot. It is its own read, filled
 * by the list when opened from it, and polls while a run is live; one the API
 * does not have reads as not found. A delete from its ··· holds the
 * automation as it was confirmed, so the read failing without it does not
 * flash "not found" while the page goes back.
 */
export function AutomationScreen({ id }: { id: string }) {
  const { t } = useTranslation();
  const read = useAutomation(id);
  const [footHeight, setFootHeight] = useState(0);
  const [leaving, setLeaving] = useState<AutomationEntity | null>(null);
  const automation = leaving ?? read.data ?? null;
  const missing = read.error instanceof AppError && read.error.status === 404;

  if (!automation) {
    return (
      <>
        <Stack.Screen options={{ title: '' }} />
        <RecordState
          pending={read.isPending}
          failed={read.isError && !missing ? t('automations.detail.loadFailed') : null}
          onRetry={() => read.refetch()}
          notFound={t('automations.detail.notFound')}
        />
      </>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: automation.name,
          headerRight: () => (
            <AutomationActions
              automation={automation}
              onDeleting={(deleting) => setLeaving(deleting ? automation : null)}
            />
          ),
        }}
      />
      <View className="flex-1">
        <AutomationDetail automation={automation} bottomInset={footHeight} />
        <RunNow automationId={automation.id} onHeight={setFootHeight} />
      </View>
    </>
  );
}
