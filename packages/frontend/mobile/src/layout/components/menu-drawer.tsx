import { type ReactNode, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { Drawer } from 'react-native-drawer-layout';
import { THEME } from '../../theme';
import { MenuDrawerContext } from '../hooks/use-menu-drawer';

/**
 * The app's menu: a drawer from the left that pushes the screen aside
 * (`slide`), its edge still in view, and a tap on that edge closes it. It
 * holds the places the tab bar has no room for. `content` is the drawer's
 * body; `swipeEnabled` is off while a screen is pushed over the tabs, so the
 * edge swipe there stays the system's back.
 */
export function MenuDrawer({
  content,
  swipeEnabled,
  scheme,
  children,
}: {
  content: ReactNode;
  swipeEnabled: boolean;
  scheme: 'light' | 'dark';
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { width } = useWindowDimensions();
  const controls = { open: () => setOpen(true), close: () => setOpen(false) };

  return (
    <MenuDrawerContext value={controls}>
      <Drawer
        open={open}
        onOpen={controls.open}
        onClose={controls.close}
        drawerType="slide"
        swipeEnabled={swipeEnabled || open}
        overlayStyle={{ backgroundColor: 'transparent' }}
        drawerStyle={{
          width: Math.min(320, Math.round(width * 0.82)),
          backgroundColor: THEME[scheme].background,
        }}
        renderDrawerContent={() => content}
      >
        {children}
      </Drawer>
    </MenuDrawerContext>
  );
}
