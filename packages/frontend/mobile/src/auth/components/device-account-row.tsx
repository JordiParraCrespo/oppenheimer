import { Avatar, AvatarFallback, AvatarImage } from '@oppenheimer/design-system-mobile/avatar';
import { Icon } from '@oppenheimer/design-system-mobile/icon';
import { Check } from '@oppenheimer/design-system-mobile/icons';
import { Text } from '@oppenheimer/design-system-mobile/text';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { initials } from '../../layout';
import type { DeviceAccount } from '../../platform';

/**
 * One account signed in on this phone: its face, name and address, ticked
 * when it is the one the app acts as. Pressing it switches to it; an account
 * whose session ended says so in place of its address, and pressing it is
 * how it is signed in again.
 */
export function DeviceAccountRow({
  account,
  current = false,
  disabled = false,
  onPress,
}: {
  account: DeviceAccount;
  current?: boolean;
  disabled?: boolean;
  onPress?: () => void;
}) {
  const { t } = useTranslation();
  const [first, ...rest] = account.name.trim().split(/\s+/);
  const label = account.name || account.email;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('auth.deviceAccounts.switchTo', { name: label })}
      accessibilityState={{ selected: current, disabled: disabled || current }}
      disabled={disabled || current || !onPress}
      onPress={onPress}
      className="h-14 flex-row items-center gap-3 px-4 active:bg-accent"
    >
      <Avatar alt={label} className="size-8">
        {account.image ? <AvatarImage source={{ uri: account.image }} /> : null}
        <AvatarFallback>
          <Text variant="caption">{initials(first, rest.at(-1))}</Text>
        </AvatarFallback>
      </Avatar>
      <View className="min-w-0 flex-1">
        <Text variant="body" numberOfLines={1}>
          {label}
        </Text>
        <Text
          variant="caption"
          tone={account.expired ? 'destructive' : undefined}
          numberOfLines={1}
        >
          {account.expired ? t('auth.deviceAccounts.signedOut') : account.email}
        </Text>
      </View>
      {current ? <Icon as={Check} size={17} className="text-primary" /> : null}
    </Pressable>
  );
}
