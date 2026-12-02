import { Stack } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView } from 'react-native';

/**
 * The frame of a place pushed over the tabs from the menu drawer (Automations,
 * Pull requests): the system's bar with `title` as its large title (the
 * layout gives the route `PUSHED_SCREEN_OPTIONS`), and the content scrolling
 * under it, its insets the system's.
 */
export function PushedScreen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <Stack.Screen options={{ title }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="flex-grow"
      >
        {children}
      </ScrollView>
    </>
  );
}

/** The route options of a place pushed from the menu drawer: the system's bar, a large title, a bare back chevron. */
export const PUSHED_SCREEN_OPTIONS = {
  headerShown: true,
  headerBackButtonDisplayMode: 'minimal',
  headerLargeTitle: true,
} as const;
