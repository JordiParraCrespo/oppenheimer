import { BotAvatar, type BotFaceSpec } from '@oppenheimer/design-system-web';

/** The room's members in the page bar: their faces side by side, in answer order. */
export function GroupChatFaces({
  members,
}: {
  members: readonly { id: string; name: string; initials: string; face: BotFaceSpec }[];
}) {
  return (
    <span className="flex items-center -space-x-1.5">
      {members.map((bot) => (
        <span key={bot.id} title={bot.name} className="flex rounded-xs ring-2 ring-term-bg">
          <BotAvatar option={{ initials: bot.initials }} size={22} face={bot.face} />
        </span>
      ))}
    </span>
  );
}
