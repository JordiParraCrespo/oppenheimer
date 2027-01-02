'use client';

import * as React from 'react';

import {
  type AvatarColor,
  AvatarPicker,
  BotAvatar,
  BotCharacterPicker,
  type AvatarOption,
} from '@oppenheimer/design-system-web/avatar-picker';
import { Badge } from '@oppenheimer/design-system-web/badge';
import { BotFaceItem, BotFaces } from '@oppenheimer/design-system-web/bot-faces';
import { BotItem, BotList } from '@oppenheimer/design-system-web/bot-item';
import { Button } from '@oppenheimer/design-system-web/button';
import { IconButton } from '@oppenheimer/design-system-web/icon-button';
import { ChevronLeftIcon, CircleCheckIcon, ClockIcon, EllipsisIcon, EyeIcon, GitMergeIcon, LockIcon, PencilIcon, PlusIcon, WebhookIcon, XIcon, ZapIcon } from '@oppenheimer/design-system-web/icons';
import { Input } from '@oppenheimer/design-system-web/input';
import {
  ActivityFeed,
  ActivityFeedRow,
  ActivityPanel,
  ActivityPanelActions,
  ActivityPanelBody,
  ActivityPanelChoice,
  ActivityPanelHead,
  ActivityPanelMore,
  ActivityPanelRow,
  ActivityPanelSection,
  ActivityPanelText,
  ActivityPanelUnder,
} from '@oppenheimer/design-system-web/activity-panel';
import {
  FileEditor,
  FileEditorBar,
  FileEditorLine,
  FileEditorLines,
  FileEditorNote,
  FileEditorPaper,
  FileEditorState,
  FileEditorToolbar,
} from '@oppenheimer/design-system-web/file-editor';
import { RoutineCard } from '@oppenheimer/design-system-web/routine-card';
import type { MascotMood } from '@oppenheimer/design-system-web/mascot';
import { PillTab, PillTabs } from '@oppenheimer/design-system-web/pill-tabs';
import { SegmentedControl, SegmentedControlItem } from '@oppenheimer/design-system-web/segmented-control';
import {
  SettingsAddRow,
  SettingsGroup,
  SettingsListRow,
  SettingsListRowOpen,
} from '@oppenheimer/design-system-web/settings-group';
import { SettingsTopBar } from '@oppenheimer/design-system-web/settings-shell';
import {
  SidebarEmptyCard,
  SidebarListHead,
  SidebarProjectGroup,
  SidebarProjectHeader,
} from '@oppenheimer/design-system-web/sidebar';
import { SidebarFoldLabel, SidebarFoldPanel } from '@oppenheimer/design-system-web/sidebar-fold-label';
import { StatusDot } from '@oppenheimer/design-system-web/status-dot';
import { Switch } from '@oppenheimer/design-system-web/switch';
import { Textarea } from '@oppenheimer/design-system-web/textarea';

import { GroupHead, Spec } from './page-shell';

// BotItem

const BUILT_IN = [
  { id: 'plan', name: 'Plan Bot', initials: 'PB', color: 'lilac', preview: 'Friday’s milestone has two tasks left.' },
  { id: 'github', name: 'GitHub Bot', initials: 'GB', color: 'moss', preview: '3 pull requests wait on review.' },
] as const;

function BuiltInGroup({ active, onPick }: { active: string; onPick: (id: string) => void }) {
  const [open, setOpen] = React.useState(true);
  return (
    <SidebarProjectGroup>
      <SidebarProjectHeader
        tone="eyebrow"
        name="Built-in"
        count={BUILT_IN.length}
        open={open}
        onOpenChange={setOpen}
        marker={<LockIcon aria-label="Built-in bots cannot be moved or renamed" />}
      />
      {open ? (
        <BotList>
          {BUILT_IN.map(({ color, ...bot }) => (
            <BotItem key={bot.id} {...bot} face={{ color }} active={bot.id === active} onClick={() => onPick(bot.id)} />
          ))}
        </BotList>
      ) : null}
    </SidebarProjectGroup>
  );
}

export function BotItemsDemo() {
  const [active, setActive] = React.useState('release');
  const [open, setOpen] = React.useState(true);
  const bots = [
    { id: 'release', name: 'Release Bot', initials: 'RB', color: 'coral', preview: 'The stop path now reaches the tool layer.', working: true },
    { id: 'deploy', name: 'Deploy Bot', initials: 'DB', color: 'sky', preview: 'Needs input · Tag v0.9.0 and push it?', needsInput: true },
    { id: 'quota', name: 'Quota Bot', initials: 'QB', color: 'lemon', preview: 'You: Added a banner to the workspace page' },
    { id: 'new', name: 'New Bot', initials: 'NB', color: 'mint', preview: 'What would you most like help with?', unread: true },
  ] as const;
  return (
    <div className="flex flex-wrap items-start gap-6">
      <div className="flex w-72 flex-col gap-1 rounded-lg bg-sidebar py-1.5">
        <SidebarProjectGroup>
          <SidebarProjectHeader tone="eyebrow" name="Engineering" count={bots.length} open={open} onOpenChange={setOpen} />
          {open ? (
            <BotList>
              {bots.map(({ color, ...bot }) => (
                <BotItem key={bot.id} {...bot} face={{ color }} active={bot.id === active} onClick={() => setActive(bot.id)} />
              ))}
            </BotList>
          ) : null}
        </SidebarProjectGroup>
        <BuiltInGroup active={active} onPick={setActive} />
      </div>
      <div className="flex w-72 flex-col gap-1 rounded-lg bg-sidebar pb-1.5">
        <SidebarEmptyCard
          title="No bots yet"
          action={
            <Button variant="secondary" size="sm">
              <PlusIcon />
              New bot
            </Button>
          }
        >
          A bot you make appears here. Start from a template, or describe the work in the chat.
        </SidebarEmptyCard>
        <div className="mt-2">
          <BuiltInGroup active="" onPick={() => {}} />
        </div>
      </div>
    </div>
  );
}

// BotFaces

const FOLDED = [
  { id: 'deploy', name: 'Deploy Bot', initials: 'DB', color: 'sky', preview: 'Tag v0.9.0 and push it?', needsInput: true },
  { id: 'release', name: 'Release Bot', initials: 'RB', color: 'coral', preview: 'The stop path now reaches the tool layer.', working: true },
  { id: 'new', name: 'New Bot', initials: 'NB', color: 'mint', preview: 'What would you most like help with?', unread: true },
  { id: 'quota', name: 'Quota Bot', initials: 'QB', color: 'lemon', preview: 'You: Added a banner to the workspace page' },
  { id: 'plan', name: 'Plan Bot', initials: 'PB', color: 'lilac', preview: 'Friday’s milestone has two tasks left.' },
  { id: 'github', name: 'GitHub Bot', initials: 'GB', color: 'moss', preview: '3 pull requests wait on review.' },
  { id: 'docs', name: 'Docs Bot', initials: 'DO', color: 'sky', preview: 'The guide is up to date.' },
  { id: 'triage', name: 'Triage Bot', initials: 'TB', color: 'coral', preview: 'Two new issues, both labelled.' },
] as const;

function FoldedBots({ width, count }: { width: string; count: number }) {
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState('quota');
  const bots = FOLDED.slice(0, count);
  return (
    <div className={`flex flex-col rounded-lg bg-sidebar pt-2 pb-1 ${width}`}>
      <SidebarListHead
        label={
          <SidebarFoldLabel open={open} onOpenChange={setOpen}>
            Bots
          </SidebarFoldLabel>
        }
        summary={
          open ? null : (
            <BotFaces aria-label="Bots" moreLabel={(hidden) => `${hidden} more bots: show the list`} onMore={() => setOpen(true)}>
              {bots.map(({ color, ...bot }) => (
                <BotFaceItem
                  key={bot.id}
                  {...bot}
                  label={bot.name}
                  face={{ color }}
                  active={bot.id === active}
                  onClick={() => setActive(bot.id)}
                />
              ))}
            </BotFaces>
          )
        }
      >
        <IconButton size="sm" aria-label="Add a bot">
          <PlusIcon />
        </IconButton>
      </SidebarListHead>
      <SidebarFoldPanel open={open}>
        <BotList className="mx-3">
          {bots.map(({ color, ...bot }) => (
            <BotItem key={bot.id} {...bot} face={{ color }} active={bot.id === active} onClick={() => setActive(bot.id)} />
          ))}
        </BotList>
      </SidebarFoldPanel>
    </div>
  );
}

export function BotFacesDemo() {
  return (
    <div className="flex flex-wrap items-start gap-6">
      <FoldedBots width="w-72" count={4} />
      <FoldedBots width="w-56" count={8} />
    </div>
  );
}

// AvatarPicker

const PHOTOS: AvatarOption[] = Array.from({ length: 9 }, (_, i) => ({
  id: `p${i + 1}`,
  name: `Photo ${i + 1}`,
  initials: ['AL', 'BO', 'CU', 'DI', 'EM', 'FE', 'GR', 'HO', 'IR'][i] as string,
  caption: ['Ada', 'Bohr', 'Curie', 'Dirac', 'Emmy', 'Fermi', 'Grace', 'Hopper', 'Irène'][i],
}));

export function AvatarPickerDemo() {
  const [photo, setPhoto] = React.useState('p7');
  const shuffle = () => setPhoto(PHOTOS[Math.floor(Math.random() * PHOTOS.length)]?.id ?? 'p1');
  return (
    <div className="flex w-full flex-col gap-8">
      <div className="w-75 rounded-md border border-border-subtle bg-card p-4 shadow-popover">
        <AvatarPicker
          options={PHOTOS}
          value={photo}
          onValueChange={setPhoto}
          name="Release Bot"
          note="Shown in the sidebar and the chat"
          onShuffle={shuffle}
        />
      </div>
      <div className="w-full max-w-180 rounded-lg bg-canvas-recessed p-4">
        <div className="rounded-lg bg-card px-5 py-4">
        <AvatarPicker layout="wide" options={PHOTOS.map(({ caption: _, ...p }) => p)} value={photo} onValueChange={setPhoto} />
        </div>
      </div>
    </div>
  );
}

const CHARACTERS: Record<AvatarColor, string> = {
  mint: 'Meitner',
  tangerine: 'Oppie',
  snow: 'Albert',
  sky: 'Bohr',
  lilac: 'Curie',
  lemon: 'Noether',
  coral: 'Feynman',
  moss: 'Wu',
};

export function BotCharacterPickerDemo() {
  const [character, setCharacter] = React.useState<AvatarColor>('lilac');
  return (
    <div className="w-full max-w-180 rounded-lg bg-canvas-recessed p-4">
      <div className="rounded-lg bg-card px-5 py-5">
        <BotCharacterPicker
          value={character}
          onValueChange={setCharacter}
          initials="NB"
          name="New Bot"
          characterNames={CHARACTERS}
          label="Character"
        />
      </div>
    </div>
  );
}

const MOODS: { value: MascotMood; label: string }[] = [
  { value: 'idle', label: 'Idle' },
  { value: 'working', label: 'Working' },
  { value: 'needs', label: 'Needs you' },
  { value: 'asleep', label: 'Asleep' },
];

export function MascotDemo() {
  const [mood, setMood] = React.useState<MascotMood>('idle');
  return (
    <div className="flex w-full flex-col items-start gap-4">
      <SegmentedControl value={mood} onValueChange={(next) => setMood(next as MascotMood)} aria-label="Mood">
        {MOODS.map(({ value, label }) => (
          <SegmentedControlItem key={value} value={value}>
            {label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <div className="flex flex-wrap gap-4">
        {(Object.keys(CHARACTERS) as AvatarColor[]).map((color) => (
          <div key={color} className="flex flex-col items-center gap-2">
            <BotAvatar option={{ initials: 'NB' }} size={96} face={{ color }} mood={mood} />
            <span className="flex items-center gap-1.5 text-[13px]">
              <BotAvatar option={{ initials: 'NB' }} size={20} face={{ color }} mood={mood} />
              {CHARACTERS[color]}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// RoutineCard

export function RoutineCardsDemo() {
  const [on, setOn] = React.useState({ digest: true, triage: false });
  const [kind, setKind] = React.useState('schedule');
  return (
    <div className="flex w-full max-w-180 flex-col gap-3 rounded-lg bg-canvas-recessed p-4">
      <RoutineCard
        name="Morning release digest"
        icon={<ClockIcon />}
        trigger="Schedule · Weekdays at 09:00"
        prompt="Summarise what merged since yesterday, what is waiting on review, and any failing checks on main."
        last="Today 09:00"
        next="Tomorrow 09:00"
        active={on.digest}
        onActiveChange={(v) => setOn((s) => ({ ...s, digest: v }))}
        onRun={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
        details={
          <>
            <StatusDot state="blocked" density="compact" meta="Could not be read since 08:52; it is tried again every minute.">
              Gmail · Work
            </StatusDot>
            <StatusDot state="completed" density="compact">
              Ran, nothing to tell you
            </StatusDot>
            <StatusDot state="idle" density="compact">
              Skipped: the workspace’s hourly limit
            </StatusDot>
            <StatusDot state="failed" density="compact">
              Ran and wrote in the chat · Inbox notice not delivered
            </StatusDot>
          </>
        }
      />
      <RoutineCard
        name="Triage new issues"
        icon={<WebhookIcon />}
        trigger="Webhook · issue opened in acme/web"
        prompt="Label the issue, find the owning team, and ask for a reproduction when it has none. When the issue names a version, check it against the latest release and say whether it is still current. When it duplicates an open issue, link the older one and close this one with a short note. When it reports a security problem, do not discuss it in public: move it to a private advisory and tell the reporter where it went. Leave anything you are unsure of for a person, with a line saying why."
        last="2d ago"
        next="—"
        active={on.triage}
        onActiveChange={(v) => setOn((s) => ({ ...s, triage: v }))}
        onRun={() => {}}
        running
        onEdit={() => {}}
        onDelete={() => {}}
      />
      <RoutineCard name="Weekly dependency sweep" trigger="" active>
        <div className="flex flex-col gap-3">
          <Input defaultValue="Weekly dependency sweep" aria-label="Routine name" />
          <SegmentedControl value={kind} onValueChange={setKind} size="md" aria-label="Trigger">
            <SegmentedControlItem value="schedule">Schedule</SegmentedControlItem>
            <SegmentedControlItem value="webhook">Webhook</SegmentedControlItem>
            <SegmentedControlItem value="event">Event</SegmentedControlItem>
          </SegmentedControl>
          <Input defaultValue="Mondays at 08:00" aria-label="When" />
          <Textarea rows={3} defaultValue="Open one pull request bumping every patch-level dependency." aria-label="Prompt" />
          <div className="flex gap-2">
            <Button size="sm">Save routine</Button>
            <Button size="sm" variant="ghost">
              Cancel
            </Button>
          </div>
        </div>
      </RoutineCard>
    </div>
  );
}

// SettingsListRow · SettingsAddRow

export function SettingsListDemo() {
  const [facts, setFacts] = React.useState([
    { id: 1, text: 'Prefers squash merges on acme/web', kind: 'Preference', src: 'Learned in chat · Oct 2' },
    { id: 2, text: 'Release branches are cut on Thursdays', kind: 'Process', src: 'Added by you · Sep 28' },
  ]);
  const [draft, setDraft] = React.useState('');
  const [mcp, setMcp] = React.useState({ linear: true, sentry: false });
  const [file, setFile] = React.useState('instructions');
  return (
    <div className="flex w-full max-w-164 flex-col gap-6">
      <PillTabs value={file} onValueChange={setFile} aria-label="File">
        <PillTab value="soul" mono>
          SOUL.md
        </PillTab>
        <PillTab value="instructions" mono>
          INSTRUCTIONS.md
        </PillTab>
      </PillTabs>
      <SettingsGroup>
        <SettingsListRow lead="You" meta="INSTRUCTIONS.md · Just now" actions="Current" align="center">
          Ask before force-pushing any branch
        </SettingsListRow>
        <SettingsListRow
          lead="Release Bot"
          meta="SOUL.md · Oct 9"
          align="center"
          actions={
            <Button variant="secondary" size="sm">
              Revert
            </Button>
          }
        >
          Tightened the tone of release notes
        </SettingsListRow>
      </SettingsGroup>
      <SettingsGroup>
        {facts.map((f) => (
          <SettingsListRow
            key={f.id}
            kind={f.kind}
            meta={f.src}
            actions={
              <>
                <IconButton size="sm" aria-label="Edit fact">
                  <PencilIcon />
                </IconButton>
                <IconButton size="sm" aria-label="Delete fact" onClick={() => setFacts((xs) => xs.filter((x) => x.id !== f.id))}>
                  <XIcon />
                </IconButton>
              </>
            }
          >
            {f.text}
          </SettingsListRow>
        ))}
        <SettingsListRow muted kind="Shared" meta="From Quota Bot">
          The billing service owns usage limits
        </SettingsListRow>
        <SettingsListRow meta="2.1 kB · Oct 2" opens>
          <SettingsListRowOpen className="font-mono">notes/plan.md</SettingsListRowOpen>
        </SettingsListRow>
        <SettingsAddRow
          value={draft}
          onValueChange={setDraft}
          onAdd={() => {
            setFacts((xs) => [...xs, { id: Date.now(), text: draft, kind: 'Fact', src: 'Added by you · Just now' }]);
            setDraft('');
          }}
          placeholder="Add a fact, e.g. Prefers squash merges"
          aria-label="New fact"
        />
      </SettingsGroup>
      <SettingsGroup>
        <SettingsListRow
          align="center"
          meta={<span className="font-mono">https://mcp.linear.app/sse</span>}
          actions={<Switch checked={mcp.linear} onCheckedChange={(v) => setMcp((s) => ({ ...s, linear: v }))} aria-label="Linear" />}
        >
          Linear
        </SettingsListRow>
        <SettingsListRow
          align="center"
          meta={<span className="font-mono">https://mcp.sentry.dev/sse</span>}
          actions={<Switch checked={mcp.sentry} onCheckedChange={(v) => setMcp((s) => ({ ...s, sentry: v }))} aria-label="Sentry" />}
        >
          Sentry
        </SettingsListRow>
        <SettingsAddRow mono value="" onValueChange={() => {}} onAdd={() => {}} placeholder="Connector URL, e.g. https://mcp.linear.app/sse" aria-label="Connector URL" />
      </SettingsGroup>
    </div>
  );
}

// SettingsTopBar

export function SettingsTopBarDemo() {
  return (
    <div className="w-full overflow-hidden rounded-lg border border-border-subtle bg-canvas">
      <SettingsTopBar
        back={
          <IconButton size="sm" aria-label="Back to employees">
            <ChevronLeftIcon />
          </IconButton>
        }
        avatar={<BotAvatar option={{ initials: 'RB' }} size={30} />}
        title="Release Bot"
        badge={<Badge variant="soft">Built-in</Badge>}
        saved="Saved"
        actions={
          <>
            <Button variant="secondary" size="sm">
              Open chat
            </Button>
            <IconButton size="sm" aria-label="Bot actions">
              <EllipsisIcon />
            </IconButton>
          </>
        }
      />
      <div className="h-16" />
    </div>
  );
}

/** The Employees group: the bot row, its photo, its routines and its settings rows. */
export function EmployeesSection() {
  return (
    <>
      <GroupHead>Employees</GroupHead>

      <Spec
        id="botitem"
        title="BotItem"
        meta="bot-item.tsx"
        desc="An employee in the sidebar, on one line: a 20px square photo (its character's face until one loads), then the name, which shimmers while the bot works, as a working session's does (a green dot on the photo's corner is `live`, for a surface that wants one). The last message is the row's tooltip, beside it on hover. Unread sets the name at 600 with a blue dot at the end; a bot that needs input reads the same with an amber dot. Groups head with SidebarProjectHeader's eyebrow tone, the Built-in one with a lock marker; before the first bot, SidebarEmptyCard says what will appear and offers New bot; the open chat rests on the selected wash. 32px, the nav radius, rows 1px apart in a BotList. SortableBotItem moves one to another group on the shell's drag layer."
        code={`<BotList><SortableBotItem id={bot.id} name="Release Bot" initials="RB" image={photo} preview={last} working active /></BotList>`}
      >
        <BotItemsDemo />
      </Spec>

      <Spec
        id="botfaces"
        title="BotFaces · BotFaceItem"
        meta="bot-faces.tsx"
        desc="A folded Bots heading keeps its bots: SidebarListHead's summary holds a row of 20px faces, 4px apart, in the list's order. Each face opens the bot's chat; the state its row would show rides on its corner as a 7px dot cut out of the sidebar (amber when it needs you, blue when unread), and a working bot's face breathes. The open chat's face is ringed in ink. The tooltip is the name over the last message. When the faces do not all fit, the last place is a +N chip that unfolds the list. The list folds on its own height in a SidebarFoldPanel, fading as it goes, and the faces rise into the heading one after another; reduced motion keeps the jump."
        code={`<SidebarListHead label={fold} summary={<BotFaces moreLabel={more} onMore={unfold}><BotFaceItem name="Deploy Bot" label="Deploy Bot, needs you" initials="DB" needsInput render={<Link … />} /></BotFaces>}>{plus}</SidebarListHead>`}
      >
        <BotFacesDemo />
      </Spec>

      <Spec
        id="avatarpicker"
        title="AvatarPicker"
        meta="avatar-picker.tsx"
        desc="A bot's photo picked from a set: the current one beside the bot's name, then a grid of rounded-square photos over optional captions, the picked one on the selected wash; arrow keys move through it. compact is the 300px popover off the chat header (four columns, 36px photos, Surprise me under the grid); wide is BotSettings' Profile (76px columns, 40px photos, a 72px preview). BotAvatar is the photo alone, initials in ink until the image loads."
        code={`<AvatarPicker options={photos} value={photo} onValueChange={setPhoto} name="Release Bot" onShuffle={shuffle} />`}
      >
        <AvatarPickerDemo />
      </Spec>

      <Spec
        id="mascot"
        title="Mascot"
        meta="mascot.tsx"
        desc="The plush scientists a bot can be, from @oppenheimer/mascots: one for each avatar colour. Mascot is the whole character doing what mood says, a short silent clip that loops; its still stands there until the clip can play, and in place of it under reduced motion. A change of mood holds the clip on screen until the next can play, and one that was asleep wakes first. MascotFace is the face close up, still unless it is given a mood; idle or asleep it moves in turns, with a rest between. BotAvatar picks between them by size: the face up to 44px, the whole character from 56px."
        code={`<BotAvatar option={{ initials: 'NB' }} size={96} face={{ color: 'lilac' }} mood="working" />`}
      >
        <MascotDemo />
      </Spec>

      <Spec
        id="botcharacterpicker"
        title="BotCharacterPicker"
        meta="avatar-picker.tsx"
        desc="Which of the eight characters a bot is, on BotSettings' Profile: the 96px one it is now over the bot's name, then the eight as 40px faces over their names, the picked one on the selected wash as in AvatarPicker. The value is the avatar colour that is the character. Arrow keys move through them."
        code={`<BotCharacterPicker value={color} onValueChange={setColor} initials="NB" name="New Bot" characterNames={names} label="Character" />`}
      >
        <BotCharacterPickerDemo />
      </Spec>

      <Spec
        id="fileeditor"
        title="FileEditor"
        meta="file-editor.tsx"
        desc="One file open beside what it is about: a bot's SOUL.md beside its chat. The bar names the file and holds what is done with it, the toolbar holds what is done to the text, and only the paper scrolls. A FileEditorNote says what the file is for and is not part of it. A document whose lines are kept apart (a bot's MEMORY.md) is FileEditorLines: each line grows with its text and carries a quieter note. On a phone the toolbar scrolls sideways and the state is read out only."
        code={`<FileEditor aria-label="SOUL.md"><FileEditorBar>SOUL.md<FileEditorState>Saved · revision 7</FileEditorState>…</FileEditorBar><FileEditorToolbar aria-label="Text style">…</FileEditorToolbar><FileEditorPaper><FileEditorNote icon={<InfoIcon />} title="About this file">…</FileEditorNote>…</FileEditorPaper></FileEditor>`}
      >
        <div className="flex h-90 w-full max-w-150 overflow-hidden rounded-lg border border-border-subtle">
          <FileEditor aria-label="SOUL.md">
            <FileEditorBar>
              <span className="px-2.5 font-medium text-body">SOUL.md</span>
              <FileEditorState>Saved · revision 7</FileEditorState>
              <Button disabled>Save</Button>
            </FileEditorBar>
            <FileEditorToolbar aria-label="Text style">
              <IconButton variant="quiet" aria-label="Heading 1">
                H1
              </IconButton>
              <IconButton variant="quiet" aria-label="Heading 2">
                H2
              </IconButton>
            </FileEditorToolbar>
            <FileEditorPaper>
              <FileEditorNote icon={<EyeIcon />} title="About this file">
                Who Juno is and how it speaks. This note is not part of the file.
              </FileEditorNote>
              <p className="text-body">You are Juno. You look after the wallet app.</p>
              <FileEditorLines>
                <FileEditorLine
                  aria-label="Fact"
                  value="The wallet keeps a PIN as the fallback for biometric unlock."
                  note="Added by you · 12 Dec"
                  readOnly
                />
              </FileEditorLines>
            </FileEditorPaper>
          </FileEditor>
        </div>
      </Spec>

      <Spec
        id="activitypanel"
        title="ActivityPanel · ActivityFeed"
        meta="activity-panel.tsx"
        desc="Who a bot is and what it is doing, beside its chat, so the chat holds only the conversation. A full-height column at the chat's right: the bot's face, name and state, which stay, then an ActivityPanelBody that scrolls: sections that fold, each over rows of one shape (an icon on a tile, a name, up to two quieter lines, and a chevron where `opens` asks for it; `expanded` unfolds an ActivityPanelUnder with its buttons); an ActivityPanelChoice sets one thing with a control the panel's width; a section with nothing to say is left out. A long one ends in a way to all of it. The full list is an ActivityFeed: one row per thing that reached the bot, what came of it as a compact StatusDot, and a way to open the thing."
        code={`<ActivityPanel><ActivityPanelHead … /><ActivityPanelBody><ActivityPanelSection label="Now"><ActivityPanelRow icon={<ZapIcon />}>2 updates, after you're done</ActivityPanelRow></ActivityPanelSection>…</ActivityPanelBody></ActivityPanel>`}
      >
        <div className="flex flex-wrap items-start gap-6">
          <ActivityPanel className="h-auto rounded-lg border">
            <ActivityPanelHead
              avatar={<BotAvatar option={{ initials: 'JU' }} size={104} face={{ color: 'mint' }} />}
              name="Juno"
              status={<StatusDot state="active" density="compact" className="text-operate text-fg-muted">Connected</StatusDot>}
            />
            <ActivityPanelBody>
              <ActivityPanelSection label="Now">
                <ActivityPanelRow icon={<ZapIcon />}>
                  2 updates, after you're done
                </ActivityPanelRow>
              </ActivityPanelSection>
              <ActivityPanelSection label="Latest">
                <ActivityPanelRow icon={<GitMergeIcon />} note="Told you" detail="12:37" onClick={() => {}}>
                  Pull request #1156 merged
                </ActivityPanelRow>
                <ActivityPanelMore>See all activity</ActivityPanelMore>
              </ActivityPanelSection>
              <ActivityPanelSection label="Watching">
                <ActivityPanelRow icon={<EyeIcon />} detail="in 20 min">
                  Release v0.9.4 downloads
                </ActivityPanelRow>
              </ActivityPanelSection>
              <ActivityPanelSection
                label="1 scheduled task"
                action={
                  <IconButton variant="quiet" size="sm" aria-label="New scheduled task">
                    <PlusIcon />
                  </IconButton>
                }
              >
                <ActivityPanelRow icon={<ClockIcon />} note="Daily at 08:31" expanded onClick={() => {}}>
                  Morning brief
                </ActivityPanelRow>
                <ActivityPanelUnder>
                  <ActivityPanelActions>
                    <Button variant="secondary" size="sm">Run now</Button>
                    <Button variant="secondary" size="sm">Pause</Button>
                    <Button variant="destructive-secondary" size="sm">Delete</Button>
                  </ActivityPanelActions>
                </ActivityPanelUnder>
              </ActivityPanelSection>
              <ActivityPanelSection label="Tools">
                <ActivityPanelChoice
                  icon={<GitMergeIcon />}
                  label="GitHub"
                  summary="Tool by tool"
                  control={
                    <SegmentedControl size="md" tone="strong" className="w-full" aria-label="What GitHub does" value="ask" onValueChange={() => {}}>
                      <SegmentedControlItem value="allow" className="flex-1 justify-center">Allow</SegmentedControlItem>
                      <SegmentedControlItem value="ask" className="flex-1 justify-center">Ask</SegmentedControlItem>
                      <SegmentedControlItem value="off" className="flex-1 justify-center">Off</SegmentedControlItem>
                    </SegmentedControl>
                  }
                >
                  <ActivityPanelText>Each tool, and what it may do.</ActivityPanelText>
                </ActivityPanelChoice>
              </ActivityPanelSection>
              <ActivityPanelSection label="Recap">
                <ActivityPanelText>The Gmail fix is merged. AMM-07 is still running. Nothing waits on you.</ActivityPanelText>
              </ActivityPanelSection>
            </ActivityPanelBody>
          </ActivityPanel>
          <div className="w-90 rounded-lg border border-border-subtle bg-card">
            <ActivityFeed>
              <ActivityFeedRow icon={<CircleCheckIcon />} time="12:54" outcome={<StatusDot state="waiting" density="compact">After you're done</StatusDot>}>
                Session “AMM-07” finished
              </ActivityFeedRow>
              <ActivityFeedRow icon={<GitMergeIcon />} time="12:37" outcome={<StatusDot state="completed" density="compact">Told you</StatusDot>}>
                Pull request #1153 merged
              </ActivityFeedRow>
              <ActivityFeedRow icon={<EyeIcon />} time="12:20" outcome={<StatusDot state="idle" density="compact">Nothing new</StatusDot>}>
                Checked back on PR #1154
              </ActivityFeedRow>
            </ActivityFeed>
          </div>
        </div>
      </Spec>

      <Spec
        id="routinecard"
        title="RoutineCard"
        meta="routine-card.tsx"
        desc="Something a bot does on its own, read in full on its settings: the name, the Switch (Pause / Resume) and the edit and delete buttons; the trigger as a glyph and a line; the prompt in muted ink; the last and next run in mono. A paused card fades to 60%. Editing, the caller's form replaces the read view inside the same card. The sidebar's workspace automations stay RoutineItem."
        code={`<RoutineCard name="Morning digest" icon={<ClockIcon />} trigger="Schedule · Weekdays at 09:00" prompt="…" last="Today 09:00" next="Tomorrow 09:00" active={on} onActiveChange={setOn} onRun={run} running={live} onEdit={edit} onDelete={remove} />`}
      >
        <RoutineCardsDemo />
      </Spec>

      <Spec
        id="settingslist"
        title="SettingsListRow · SettingsListRowOpen · SettingsAddRow"
        meta="settings-group.tsx"
        desc="Records in a settings card rather than settings: a revision with who made it as a pill and Revert, a learned fact with its kind as an 18px tag and its source, a connector with its URL in mono and a Switch. A fact shared from another bot is muted. SettingsAddRow is the card's last row, a borderless field and Add, off until there is something to add; Enter adds too."
        code={`<SettingsGroup><SettingsListRow kind="Preference" meta="Learned in chat · Oct 2" actions={…}>Prefers squash merges</SettingsListRow><SettingsAddRow value={draft} onValueChange={setDraft} onAdd={add} aria-label="New fact" /></SettingsGroup>`}
      >
        <SettingsListDemo />
      </Spec>

      <Spec
        id="settingstopbar"
        title="SettingsTopBar"
        meta="settings-shell.tsx"
        desc="The bar over one thing's own settings, where Settings' nav would not say whose they are: back, the 30px photo and the name, a badge (Built-in), then a Saved flash after a change and the actions (Open chat, the ellipsis)."
        code={`<SettingsTopBar back={…} avatar={<BotAvatar option={bot} size={30} />} title="Release Bot" badge={<Badge variant="soft">Built-in</Badge>} saved={saved && 'Saved'} actions={…} />`}
      >
        <SettingsTopBarDemo />
      </Spec>
    </>
  );
}
