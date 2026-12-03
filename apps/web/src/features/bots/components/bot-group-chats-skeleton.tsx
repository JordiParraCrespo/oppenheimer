import { BotItemSkeleton, BotList } from '@oppenheimer/design-system-web';

const ROWS = [0, 1] as const;

/** The Group chats list while it loads: its rows' own placeholders, on the list's grid. */
export function BotGroupChatsSkeleton() {
  return (
    <BotList aria-busy>
      {ROWS.map((row) => (
        <BotItemSkeleton key={row} index={row} />
      ))}
    </BotList>
  );
}
