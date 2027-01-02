import { ActivityPanelRow, ActivityPanelSection, Skeleton } from '@oppenheimer/design-system-web';
import { Plus, SquareSlash } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';

const ROWS = ['w-28', 'w-20'];

/** The skills' section before they are read: its heading, rows of their height, and the row for a new one. */
export function BotPanelSkillsSkeleton() {
  const { t } = useTranslation();
  return (
    <div aria-busy>
      <ActivityPanelSection label={t('bots.settings.skills.title')}>
        {ROWS.map((width) => (
          <ActivityPanelRow
            key={width}
            opens
            icon={<SquareSlash />}
            note={<Skeleton shape="sm" className="my-1 h-3 w-40" />}
          >
            <Skeleton shape="sm" className={`my-1 h-3.5 ${width}`} />
          </ActivityPanelRow>
        ))}
        <ActivityPanelRow opens icon={<Plus />}>
          {t('bots.chat.file.skill.new')}
        </ActivityPanelRow>
      </ActivityPanelSection>
    </div>
  );
}
