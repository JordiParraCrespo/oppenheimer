import { Glass } from '@oppenheimer/design-system-mobile/glass';
import { Icon } from '@oppenheimer/design-system-mobile/icon';
import { Menu } from '@oppenheimer/design-system-mobile/icons';
import { useTranslation } from 'react-i18next';
import { Pressable } from 'react-native';
import { useMenuDrawer } from '../hooks/use-menu-drawer';

/**
 * The way into the menu drawer from any tab: two lines in a glass circle at
 * the start of the large title's line.
 */
export function MenuButton() {
  const { t } = useTranslation();
  const drawer = useMenuDrawer();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('nav.menu')}
      hitSlop={8}
      onPress={drawer.open}
    >
      <Glass interactive className="size-9 items-center justify-center rounded-full">
        <Icon as={Menu} size={18} />
      </Glass>
    </Pressable>
  );
}
