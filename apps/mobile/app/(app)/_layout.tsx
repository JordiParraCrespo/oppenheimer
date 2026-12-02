import { MenuDrawer } from '@oppenheimer/frontend-mobile';
import { Stack, useSegments } from 'expo-router';
import { useColorScheme } from 'nativewind';
import { WorkspaceGate } from '../../features/organizations/sections/workspace-gate';
import { Menu } from '../../features/profile/sections/menu';

/**
 * The signed-in app: the tabs; a session, an employee's chat, an automation or a task pushed over them with the system's
 * navigation bar (its back button is glass on iOS 26); Automations and Pull
 * requests pushed the same way, with a large title, from the menu drawer;
 * and Account over them as the system's sheet (opened from the avatar at the
 * drawer's foot). The drawer slides in from the left, pushing the screen
 * aside, from the menu button on every tab or a swipe there; on a pushed
 * screen the edge swipe stays the system's back.
 */
export default function AppLayout() {
  const segments = useSegments();
  const scheme = useColorScheme().colorScheme === 'dark' ? 'dark' : 'light';
  const onTabs = segments.includes('(tabs)' as never);

  return (
    <WorkspaceGate>
      <MenuDrawer content={<Menu />} swipeEnabled={onTabs} scheme={scheme}>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen
            name="sessions/[id]"
            options={{ headerShown: true, headerBackButtonDisplayMode: 'minimal', title: '' }}
          />
          <Stack.Screen
            name="bots/[id]"
            options={{ headerShown: true, headerBackButtonDisplayMode: 'minimal', title: '' }}
          />
          <Stack.Screen
            name="automations/index"
            options={{
              headerShown: true,
              headerBackButtonDisplayMode: 'minimal',
              headerLargeTitle: true,
            }}
          />
          <Stack.Screen
            name="pull-requests"
            options={{
              headerShown: true,
              headerBackButtonDisplayMode: 'minimal',
              headerLargeTitle: true,
            }}
          />
          <Stack.Screen
            name="automations/[id]"
            options={{ headerShown: true, headerBackButtonDisplayMode: 'minimal', title: '' }}
          />
          <Stack.Screen
            name="tasks/[id]"
            options={{ headerShown: true, headerBackButtonDisplayMode: 'minimal', title: '' }}
          />
          <Stack.Screen
            name="account"
            options={{
              presentation: 'formSheet',
              sheetAllowedDetents: [0.75, 1],
              sheetGrabberVisible: true,
            }}
          />
        </Stack>
      </MenuDrawer>
    </WorkspaceGate>
  );
}
