'use client';

import * as React from 'react';

import { AgentMark } from '@oppenheimer/design-system-web/agent-mark';
import { Button } from '@oppenheimer/design-system-web/button';
import {
  AnsweredQuestions,
  BotExchange,
  BotExchangeFoldTurn,
  BotExchangeTurn,
  ChangedFileRow,
  ChangedFilesCard,
  ContextCard,
  ProposedFile,
  ProposedFileAction,
  ProposedFileLine,
  ProposedPlanCard,
  QuestionsPill,
  SubagentRow,
  SubagentRunCard,
} from '@oppenheimer/design-system-web/chat-cards';
import { ChatComposer } from '@oppenheimer/design-system-web/chat-composer';
import {
  ChatImage,
  ChatImageButton,
  ChatImageRetry,
  ChatImageUnavailable,
  ChatImageRemove,
  ChatImageViewer,
  ChatImageViewerFailed,
  ChatImageViewerImage,
} from '@oppenheimer/design-system-web/chat-image';
import {
  ComposerContextMeter,
  ComposerMenu,
  ComposerMenuGroup,
  ComposerMenuItem,
  DictationButton,
  DictationFrame,
  VoiceRecorderBar,
} from '@oppenheimer/design-system-web/chat-composer-extras';
import {
  ComposerNotice,
  ComposerStack,
  ComposerStackAction,
  ComposerStackRow,
  ComposerTaskList,
} from '@oppenheimer/design-system-web/chat-composer-stack';
import {
  ApprovalApp,
  ApprovalCommand,
  ApprovalFile,
  ApprovalPanel,
  QuestionOwnAnswer,
  QuestionPanel,
} from '@oppenheimer/design-system-web/chat-decisions';
import {
  ChatCodeBlock,
  ChatJsonBlock,
  ChatMarker,
  ChatSource,
  ChatSources,
  ChatSuggestion,
  ChatSuggestions,
} from '@oppenheimer/design-system-web/chat-elements';
import { BotAvatar } from '@oppenheimer/design-system-web/avatar-picker';
import { ComposerFile } from '@oppenheimer/design-system-web/composer';
import {
  ChatEmptyState,
  ChatFace,
  ChatFaceSkeleton,
  ChatFloatingHead,
  ChatHeader,
  ChatHeaderTag,
  ChatTab,
  ChatTabStrip,
  ChatTrayButton,
  SortableChatTab,
  ThreadFindBar,
} from '@oppenheimer/design-system-web/chat-header';
import { ChatNavigator, ChatNavigatorPreview } from '@oppenheimer/design-system-web/chat-navigator';
import { DragProvider, SortableGroup, useSortableGroups } from '@oppenheimer/design-system-web/drag';
import {
  ChatErrorAction,
  ChatErrorBanner,
  ChatNotice,
  FloatingChip,
  TranscriptDivider,
} from '@oppenheimer/design-system-web/chat-status';
import {
  ChatAttachment,
  ChatCommand,
  ChatMention,
  ChatReaction,
  ChatReactionBar,
  ChatReply,
  ChatTranscript,
  ChatUserMessage,
  MessageTrail,
  StreamingCaret,
  TurnHeader,
} from '@oppenheimer/design-system-web/chat-transcript';
import { Trace, TraceGroup, TraceLive, TraceNote, TraceOutput, TraceStep } from '@oppenheimer/design-system-web/chat-trace';
import { AgentActivity, ReasoningRow, ToolCallGroup, ToolCallLive, ToolCallOutput, ToolCallRow, ToolCallTail } from '@oppenheimer/design-system-web/chat-work';
import { CodeBlock } from '@oppenheimer/design-system-web/code-block';
import { DiffStat } from '@oppenheimer/design-system-web/diff-stat';
import { DropdownMenuItem } from '@oppenheimer/design-system-web/dropdown-menu';
import { IconButton } from '@oppenheimer/design-system-web/icon-button';
import {
  ActivityIcon,
  AlertCircleIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  ArrowUpRightIcon,
  BotIcon,
  BoxesIcon,
  CheckCircleIcon,
  CheckIcon,
  ChevronDownIcon,
  AlarmClockIcon,
  ClockIcon,
  CopyIcon,
  CpuIcon,
  DatabaseIcon,
  DownloadIcon,
  ExternalLinkIcon,
  EyeIcon,
  FileTextIcon,
  FolderIcon,
  GitBranchIcon,
  GitPullRequestIcon,
  GlobeIcon,
  HelpCircleIcon,
  LayersIcon,
  ListChecksIcon,
  LoaderIcon,
  PanelLeftIcon,
  PaperclipIcon,
  PauseIcon,
  PencilIcon,
  RefreshCwIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  SquareIcon,
  TerminalIcon,
  WorkflowIcon,
  XIcon,
} from '@oppenheimer/design-system-web/icons';
import { JsonTree } from '@oppenheimer/design-system-web/json-tree';
import { StatusDot } from '@oppenheimer/design-system-web/status-dot';
import { Textarea } from '@oppenheimer/design-system-web/textarea';

import { GroupHead, Spec } from './page-shell';

const JSON_DEMO = JSON.stringify(
  {
    referral: {
      campaign: { id: 'xrp-winter', startsAt: '2026-11-16T00:00:00.000Z', endsAt: '2026-12-22T23:59:59.000Z', active: true },
      rewards: [{ tier: 1, amount: 25 }, { tier: 2, amount: 50 }],
      notes: null,
    },
  },
  null,
  2,
);

/**
 * The chat on the pane's recessed ground, as a bot's chat sits in the
 * product (grey in light, the canvas in dark), so its cards read as cards.
 * That grey is the chat's own wash, so the wash takes the card here, as the
 * console's bots chat sets it.
 */
function ChatSurface({ children }: { children: React.ReactNode }) {
  return (
    <div className="w-full rounded-lg border border-border-subtle bg-canvas-recessed p-6 [--chat-wash:var(--card)]">
      {children}
    </div>
  );
}

const icon = (Icon: React.ComponentType<{ className?: string }>, label: string) => (
  <IconButton size="sm" aria-label={label}>
    <Icon />
  </IconButton>
);

// Transcript

function ChatTranscriptBody() {
  const [open, setOpen] = React.useState(true);
  return (
    <ChatTranscript>
      <ChatUserMessage
        time="09:12"
        actions={<>{icon(CopyIcon, 'Copy message')}{icon(PencilIcon, 'Edit message')}</>}
        reaction={<ChatReaction emoji="🙏" aria-label="Remove reaction 🙏" onClick={() => undefined} />}
      >
        When a run is stopped from the console, in-flight tool calls keep running until they time out. Wire cancel
        through the agent gateway.
      </ChatUserMessage>
      <div className="flex justify-end">
        <ChatReactionBar
          emoji={['👍', '❤️', '😂', '😮', '😢', '🙏']}
          selected="❤️"
          onPick={() => undefined}
          onMore={() => undefined}
          labels={{ react: (emoji) => `React with ${emoji}`, remove: (emoji) => `Remove reaction ${emoji}`, more: 'More emoji' }}
        />
      </div>
      <ChatUserMessage
        attachments={
          <>
            <ChatAttachment icon={<FileTextIcon />} name="run-trace.json" meta="48 KB" />
            <ChatAttachment icon={<EyeIcon />} />
            <ChatAttachment icon={<PaperclipIcon />} name="Pasted text" meta="212 lines" />
          </>
        }
      >
        Here&apos;s the trace from the stuck run. <ChatMention>@gateway/cancel.ts</ChatMention> is where I&apos;d start.
      </ChatUserMessage>
      <div className="flex flex-col gap-3.5">
        <TurnHeader state="working" elapsed="12s" />
        <TurnHeader state="done" elapsed="1m 13s" model="Claude Sonnet 4.5" time="09:14" open={open} onToggle={() => setOpen(!open)} />
        <TurnHeader state="stopped" elapsed="41s" />
        <TurnHeader state="interrupted" elapsed="2m 04s" />
        <TurnHeader state="resumed" elapsed="8s">
          Resumed: 2 background tasks finished
        </TurnHeader>
      </div>
      <div className="flex flex-col gap-2.5">
        <ChatReply>
          <p>
            The stop path now reaches the tool layer. Previously <code>stopRun()</code> only flipped the run state.
          </p>
          <h3>What changed</h3>
          <ul>
            <li>
              <strong>One signal per step.</strong> Each step owns an <code>AbortController</code>.
            </li>
            <li>
              <strong>Gateway fans out.</strong> Waits up to 5s, then marks the run stopped.
            </li>
          </ul>
          <CodeBlock
            title="ts · runner/step.ts"
            code={'const ctrl = new AbortController();\nrun.registerStep(step.id, ctrl);\nawait tool.call(input, { signal: ctrl.signal });'}
          />
        </ChatReply>
        <MessageTrail
          actions={<>{icon(CopyIcon, 'Copy reply')}{icon(GitBranchIcon, 'Fork from here')}{icon(RefreshCwIcon, 'Retry')}</>}
          meta="3.1k tokens · 09:14"
        />
      </div>
      <ChatReply>
        <p>
          I&apos;ll add it. The console will show <strong>Cancelling</strong> on the run row while steps settle, then
          switch to
          <StreamingCaret />
        </p>
      </ChatReply>
    </ChatTranscript>
  );
}

// Work and tools

function ChatWorkBody() {
  return (
    <div className="flex w-full max-w-184 flex-col gap-4">
      <ToolCallGroup summary="Explored" detail="Read cancel.ts, step.ts · Searched abortSignal · Listed runner" defaultOpen>
        <ToolCallRow icon={<FileTextIcon />} verb="Read" target="gateway/cancel.ts" />
        <ToolCallRow icon={<SearchIcon />} verb="Searched" target="abortSignal" meta="14 results" />
        <ToolCallRow icon={<FileTextIcon />} verb="Read" target="runner/step.ts" />
        <ToolCallRow
          icon={<TerminalIcon />}
          verb="Ran"
          target="ls runner"
          output={<ToolCallOutput>{'cancel.test.ts\nstep.test.ts\nstep.ts\nregistry.ts\nlog.ts\nindex.ts\nREADME.md\ntsconfig.json'}</ToolCallOutput>}
        />
      </ToolCallGroup>
      <ToolCallGroup summary="Read 3 files, searched 2 patterns, ran 2 commands" failed="1 failed" defaultOpen>
        <ToolCallRow icon={<FileTextIcon />} verb="Read" target="gateway/cancel.ts" meta="L1–96" />
        <ToolCallRow icon={<SearchIcon />} verb="Searched" target="abortSignal" meta="14 results" />
        <ToolCallRow icon={<GlobeIcon />} verb="Fetched" target="developer.mozilla.org/…/AbortSignal" />
        <ToolCallRow
          icon={<TerminalIcon />}
          verb="Ran"
          target="pnpm test runner"
          meta="exit 1"
          tone="danger"
          error="✗ cancel.test.ts > tool ignores signal"
          output={'$ pnpm test runner\n ✓ step.test.ts (36)\n ✗ cancel.test.ts > tool ignores signal\n   expected 5000 to be less than 5100\n Tests  1 failed | 37 passed'}
        />
        <ToolCallRow icon={<FileTextIcon />} verb="Edited" target="runner/step.ts" meta={<DiffStat additions={42} deletions={8} />} />
        <ToolCallRow icon={<DatabaseIcon />} verb="Called" target="linear.get_issue" meta="MCP" />
      </ToolCallGroup>
      <ToolCallLive verb="Running" target="pnpm build --filter console" elapsed="6s" />
      <ToolCallTail lines={['vite v7.2.0 building for production...', 'transforming (412) src/features/sessions/lib/chat-blocks.ts', 'rendering chunks (38)...']} />
      <AgentActivity verb="Mustering" detail="4m 31s · ↓ 15.9k tokens · thinking with medium effort" />
      <ReasoningRow label="Thought for 9s" defaultOpen>
        The gateway already holds the run registry, so registering controllers there avoids a second lookup. A tool
        that ignores the signal still needs a ceiling, so the grace period stays.
      </ReasoningRow>
      <Trace>
        <TraceStep icon={<CheckCircleIcon />} title="Thought">
          <TraceNote>stopRun() only flips run.status, so cancel has to reach the step itself.</TraceNote>
        </TraceStep>
        <TraceStep icon={<SearchIcon />} title="Searched abortSignal" meta="14 results" />
        <TraceStep icon={<FileTextIcon />} title="Edited runner/step.ts" meta={<DiffStat additions={42} deletions={8} />} />
        <TraceStep icon={<TerminalIcon />} title="Failed to run pnpm test runner" meta="2 failed" tone="danger" defaultOpen>
          <TraceOutput>
            {'FAIL  runner/step.test.ts\n  ✕ aborts a tool that ignores the signal (5012 ms)\n\nTests: 2 failed, 36 passed, 38 total'}
          </TraceOutput>
        </TraceStep>
        <TraceStep icon={<TerminalIcon />} title="Ran pnpm test runner" meta="40 passed">
          <TraceOutput>{'PASS  runner/step.test.ts\n\nTests: 40 passed, 40 total'}</TraceOutput>
        </TraceStep>
        <TraceStep
          icon={<TerminalIcon />}
          title="Start session build-02"
          action={
            <Button variant="ghost" size="xs">
              <ExternalLinkIcon />
              Open session
            </Button>
          }
        />
      </Trace>
      <TraceGroup icon={<TerminalIcon />} summary="Used 4 tools" failed="1 failed" defaultOpen>
        <TraceStep icon={<TerminalIcon />} title="List pull requests" target="mine">
          <TraceOutput>{'#412 Cancel a step mid-run\n#409 Stream the runner log'}</TraceOutput>
        </TraceStep>
        <TraceStep icon={<TerminalIcon />} title="Get pull request" target="412" />
        <TraceStep icon={<TerminalIcon />} title="Get pull request" target="409" meta="failed" tone="danger" />
        <TraceStep
          icon={<TerminalIcon />}
          title="Start session"
          target="build-02"
          action={
            <Button variant="ghost" size="xs">
              <ExternalLinkIcon />
              Open session
            </Button>
          }
        />
      </TraceGroup>
      <TraceLive elapsed="12s">Searching run.status</TraceLive>
    </div>
  );
}

// AI elements

/** A screenshot's stand-in: a gradient, so the tile shows a picture without an asset. */
const SAMPLE_IMAGE = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9db7f5"/><stop offset="1" stop-color="#3b5bdb"/></linearGradient></defs><rect width="160" height="160" fill="url(#g)"/></svg>',
)}`;

/** The last never came: its tile asks again, and the viewer says so when it is reached with →. */
const VIEWER_IMAGES = ['build-log.png', 'trace.png', 'heap.png'];
const MISSING_IMAGE = 'heap.png';

/** Tiles that open whole in the viewer, ← and → through the others. */
function ChatImageViewerDemo() {
  const [open, setOpen] = React.useState<number | null>(null);
  const name = VIEWER_IMAGES[open ?? 0] ?? '';
  return (
    <div className="flex flex-wrap gap-1.5">
      {VIEWER_IMAGES.map((image, index) =>
        image === MISSING_IMAGE ? (
          <ChatImageRetry key={image}>Try again</ChatImageRetry>
        ) : (
          <ChatImageButton key={image} label={`Open ${image}`} onClick={() => setOpen(index)}>
            <ChatImage src={SAMPLE_IMAGE} alt={image} size="lg" />
          </ChatImageButton>
        ),
      )}
      <ChatImageUnavailable>This image couldn&apos;t be loaded.</ChatImageUnavailable>
      <ChatImageViewer
        open={open !== null}
        onOpenChange={(next) => {
          if (!next) setOpen(null);
        }}
        index={open ?? 0}
        count={VIEWER_IMAGES.length}
        onIndexChange={setOpen}
        name={name}
        download={name === MISSING_IMAGE ? undefined : { href: SAMPLE_IMAGE, filename: name }}
        labels={{
          close: 'Close',
          previous: 'Previous image',
          next: 'Next image',
          download: 'Download',
          position: (position, count) => `${position} of ${count}`,
        }}
      >
        {name === MISSING_IMAGE ? (
          <ChatImageViewerFailed retry={{ label: 'Try again', onClick: () => {} }}>
            This image couldn&apos;t be loaded.
          </ChatImageViewerFailed>
        ) : (
          <ChatImageViewerImage src={SAMPLE_IMAGE} alt={name} />
        )}
      </ChatImageViewer>
    </div>
  );
}

function ChatElementsBody() {
  return (
    <div className="flex w-full max-w-184 flex-col gap-6">
      <div className="flex flex-col gap-3">
        <TranscriptDivider>Yesterday</TranscriptDivider>
        <ChatMarker icon={<LayersIcon />} meta="142k → 18k tokens">
          Context compacted
        </ChatMarker>
        <ChatMarker icon={<CpuIcon />}>
          Switched to <strong>GPT-5.2 Codex</strong> for the next turn
        </ChatMarker>
      </div>
      <ChatSuggestions>
        <ChatSuggestion>Open the pull request</ChatSuggestion>
        <ChatSuggestion>Show the diff</ChatSuggestion>
        <ChatSuggestion>Run the e2e suite</ChatSuggestion>
      </ChatSuggestions>
      <ChatSources>
        <ChatSource index={1} href="https://developer.mozilla.org">developer.mozilla.org</ChatSource>
        <ChatSource index={2} href="https://streams.spec.whatwg.org">streams.spec.whatwg.org</ChatSource>
        <ChatSource index={3} href="https://nodejs.org">nodejs.org</ChatSource>
      </ChatSources>
      <ChatCodeBlock code={'const ctrl = new AbortController();\nrun.registerStep(step.id, ctrl);\nawait tool.call(input, { signal: ctrl.signal });'} language="ts" />
      <pre className="m-0 rounded-sm bg-term-bg px-3 py-2.5 text-term-fg">
        <JsonTree value={{ ok: true, items: [{ id: 'run_81', status: 'passed' }], next: null }} />
      </pre>
      <ChatJsonBlock
        code={JSON_DEMO}
        value={JSON.parse(JSON_DEMO)}
        language="json"
        annotate={(value) => (typeof value === 'string' && value.endsWith('Z') ? new Date(value).toUTCString().slice(5, 22) : null)}
      />
      <ChatImageViewerDemo />
      <ChatComposer value="" onValueChange={() => {}} onSubmit={() => {}} placeholder="Message Release Bot" />
      <ChatComposer
        value="Run the unit tests and tell me what fails"
        onValueChange={() => {}}
        onSubmit={() => {}}
        caption="History 1/2"
        placeholder="Message Release Bot"
      />
      <ChatComposer
        value="/release Cut 0.6 from main once the tests pass"
        command="/release"
        onValueChange={() => {}}
        onSubmit={() => {}}
        placeholder="Message Release Bot"
      />
      <ChatComposer
        value="What is wrong in this run?"
        onValueChange={() => {}}
        onSubmit={() => {}}
        onAttach={() => {}}
        allowEmpty
        placeholder="Message Release Bot"
        attachments={
          <>
            <ChatImage src={SAMPLE_IMAGE} alt="build-log.png">
              <ChatImageRemove label="Remove build-log.png" />
            </ChatImage>
            <ChatImage src={SAMPLE_IMAGE} alt="trace.png" pending>
              <ChatImageRemove label="Remove trace.png" />
            </ChatImage>
            <ChatImage alt="diagram.svg" invalid>
              <ChatImageRemove label="Remove diagram.svg" />
            </ChatImage>
          </>
        }
      />
      <ChatComposer
        value="Why does the import fail on these?"
        onValueChange={() => {}}
        onSubmit={() => {}}
        onAttach={() => {}}
        placeholder="Message Claude"
        engine="Opus 5.5"
        attachments={
          <>
            <ComposerFile name="failing-import.png" removeLabel="Remove failing-import.png" />
            <ComposerFile name="vendor-export.pdf" removeLabel="Remove vendor-export.pdf" />
          </>
        }
      />
      <ChatUserMessage attachments={<ChatImage src={SAMPLE_IMAGE} alt="build-log.png" size="lg" />}>
        Why does this step fail?
      </ChatUserMessage>
      <div className="flex justify-center">
        <FloatingChip variant="round" aria-label="Jump to latest">
          <ChevronDownIcon />
        </FloatingChip>
      </div>
    </div>
  );
}

// Cards

function ChatCardsBody() {
  return (
    <div className="flex w-full max-w-184 flex-col gap-6">
      <ChangedFilesCard>
        <ChangedFileRow path="product/research/unsupervised-work.md" additions={262} deletions={0} />
      </ChangedFilesCard>
      <ChangedFilesCard
        title="3 files changed"
        additions={80}
        deletions={12}
        actions={
          <>
            <Button variant="secondary" size="sm">
              Review
            </Button>
            <Button variant="ghost" size="sm">
              Undo
            </Button>
          </>
        }
      >
        <ChangedFileRow path="runner/step.ts" additions={42} deletions={8} onOpenInEditor={() => {}} />
        <ChangedFileRow path="gateway/cancel.ts" additions={29} deletions={4} onOpenInEditor={() => {}} />
        <ChangedFileRow path="gateway/cancel.test.ts" additions={9} deletions={0} onOpenInEditor={() => {}} />
      </ChangedFilesCard>
      <ProposedPlanCard
        title="Cancel in-flight tool calls"
        actions={<>{icon(CopyIcon, 'Copy plan')}{icon(DownloadIcon, 'Download plan')}</>}
        collapsible
        onRefine={() => {}}
        onImplement={() => {}}
        implementMenu={
          <>
            <DropdownMenuItem>Implement in a new session</DropdownMenuItem>
            <DropdownMenuItem>Implement on mac-studio</DropdownMenuItem>
          </>
        }
      >
        <ol>
          <li>
            Create an <code>AbortController</code> per step and register it on the run.
          </li>
          <li>Pass the signal into every tool call.</li>
          <li>
            Fan out aborts from <code>gateway/cancel.ts</code> with a 5s grace period.
          </li>
          <li>Add tests for a tool that ignores the signal.</li>
          <li>Show Cancelling on the console run row.</li>
          <li>Keep finished steps and their outputs in the trace.</li>
          <li>Document the grace period in the runner notes.</li>
        </ol>
      </ProposedPlanCard>
      <SubagentRunCard
        live
        onStopAll={() => {}}
        summary={
          <>
            <span className="font-medium text-fg">3 subagents</span>·<span>1 running</span>·
            <span className="text-danger">1 failed</span>·<span className="font-mono text-xs">48s</span>
          </>
        }
      >
        <SubagentRow name="Explorer" role="search" model="Claude Haiku 4.5" state="running" activity={'rg "signal" packages/tools'} elapsed="12s" />
        <SubagentRow name="Tester" role="verify" model="GPT-5 Codex" state="completed" elapsed="31s" outcome="38 tests pass, including cancel.test.ts" />
        <SubagentRow name="Reviewer" role="review" model="Claude Opus 4.1" state="failed" elapsed="5s" outcome="Rate limit reached" note="launched 2 subagents" />
      </SubagentRunCard>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <QuestionsPill>2 questions</QuestionsPill>
          <QuestionsPill answered>1 question</QuestionsPill>
        </div>
        <AnsweredQuestions
          items={[
            { question: 'Which branch should the PR target?', answer: 'main', context: 'Two branches are open for this release.' },
            { question: 'Keep the 5s grace period configurable?', answer: 'Yes, per workspace' },
          ]}
        />
      </div>
      <div className="flex flex-col gap-2">
        <BotExchange>
          <BotExchangeTurn
            direction="out"
            time="10:42"
            lead={
              <>
                Sent to <strong>Plan Bot</strong>
              </>
            }
          >
            Is the cancel path on this week’s milestone, or can it wait for 0.9?
          </BotExchangeTurn>
          <BotExchangeFoldTurn direction="in" reply lead="Plan Bot replied">
            It is on Friday’s milestone, as the second of three tasks. Ship it this week.
          </BotExchangeFoldTurn>
        </BotExchange>
        <BotExchange>
          <BotExchangeTurn
            direction="in"
            time="09:15"
            lead={
              <>
                From <strong>Quota Bot</strong>
              </>
            }
          >
            acme-web is at 91% of its monthly runner minutes.
          </BotExchangeTurn>
        </BotExchange>
      </div>
      <ProposedInstructions />
      <div className="flex flex-col gap-2">
        <ContextCard
          icon={<GitPullRequestIcon />}
          tone="success"
          title="Cancel in-flight tool calls on stop"
          meta={
            <>
              <span className="font-mono">#668</span> · acme/cancel-path → main · 2 checks passing
            </>
          }
          action={
            <Button variant="secondary" size="sm">
              Open
            </Button>
          }
        />
        <ContextCard
          icon={<AlarmClockIcon />}
          title="Automation created"
          meta={
            <>
              Nightly flaky-test sweep · weekdays <span className="font-mono">02:00</span>
            </>
          }
          action={
            <Button variant="secondary" size="sm">
              View
            </Button>
          }
        />
      </div>
    </div>
  );
}

const INSTRUCTIONS: [string, boolean][] = [
  ['# Release Bot', false],
  ['', false],
  ['Cut the release branch every Thursday at 16:00.', false],
  ['- Hold the cut while main is red, and say why in #releases.', true],
  ['- Ask before tagging a release with more than 40 commits.', true],
  ['- Draft the changelog from merged pull request titles.', true],
];

function ProposedInstructions() {
  const [outcome, setOutcome] = React.useState<'Accepted' | 'Rejected' | null>(null);
  return (
    <ProposedFile
      file="INSTRUCTIONS.md"
      by="Proposed by Release Bot"
      additions={3}
      outcome={outcome ?? undefined}
      actions={
        <>
          <ProposedFileAction>Review in settings</ProposedFileAction>
          <ProposedFileAction onClick={() => setOutcome('Rejected')}>Reject</ProposedFileAction>
          <Button variant="secondary" size="sm" onClick={() => setOutcome('Accepted')}>
            <CheckIcon />
            Accept
          </Button>
        </>
      }
    >
      {INSTRUCTIONS.map(([text, added]) => (
        <ProposedFileLine key={text} added={added}>
          {text}
        </ProposedFileLine>
      ))}
    </ProposedFile>
  );
}

// Dividers and status

function ChatStatusBody() {
  return (
    <div className="flex w-full max-w-184 flex-col gap-5">
      <div className="flex flex-col gap-1">
        <TranscriptDivider icon={<WorkflowIcon />}>
          Context handoff <span>Claude Sonnet 4.5</span>
          <ArrowRightIcon />
          <span className="text-fg">
            GPT-5 Codex <span className="text-fg-subtle">High</span>
          </span>
        </TranscriptDivider>
        <TranscriptDivider icon={<AlertCircleIcon />} tone="danger">
          Handoff failed <span>Claude Sonnet 4.5</span>
          <ArrowRightIcon />
          <span className="line-through">Gemini 2.5 Pro</span>
        </TranscriptDivider>
        <TranscriptDivider icon={<GitBranchIcon />}>
          <a href="#chatstatus" className="text-operate text-link">
            Continued from chat
          </a>
        </TranscriptDivider>
        <TranscriptDivider
          icon={<CheckCircleIcon />}
          action={
            <Button variant="ghost" size="xs">
              <ExternalLinkIcon />
              Open session
            </Button>
          }
        >
          You approved: Start Claude Code on build-02
        </TranscriptDivider>
      </div>
      <ChatErrorBanner
        title="Turn failed"
        onDismiss={() => {}}
        actions={
          <>
            <ChatErrorAction variant="quiet">
              <CopyIcon />
              Copy error
            </ChatErrorAction>
            <ChatErrorAction variant="danger">Continue task</ChatErrorAction>
            <ChatErrorAction>Change model</ChatErrorAction>
          </>
        }
      >
        anthropic: 529 overloaded_error — The API is temporarily overloaded. Request id req_011CT8uYv2. The turn stopped
        after 4 of 6 steps; completed edits to runner/step.ts and gateway/cancel.ts are kept. Retrying with backoff did
        not succeed after 3 attempts over 41s.
      </ChatErrorBanner>
      <div className="flex flex-col gap-2.5">
        <ChatNotice tone="warning" onDismiss={() => {}}>
          Approaching rate limit (<span className="font-mono">87%</span> used). Resets in <span className="font-mono">14m</span>.
        </ChatNotice>
        <ChatNotice tone="danger">
          Rate limit reached. Resets in <span className="font-mono">42s</span>.
        </ChatNotice>
        <ChatNotice tone="pending" action={<ChatErrorAction>Check setup</ChatErrorAction>}>
          Codex CLI is reconnecting. Messages you send are held until it&apos;s back.
        </ChatNotice>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <FloatingChip>
          <LoaderIcon className="text-success motion-safe:animate-spin" />
          <span className="font-mono">2</span> running
          <span aria-hidden className="h-3 w-px bg-border" />
          <ArrowUpIcon className="text-fg-subtle" />
        </FloatingChip>
        <FloatingChip>
          Jump to latest
          <ChevronDownIcon />
        </FloatingChip>
        <FloatingChip variant="notice">
          <ActivityIcon />
          Watching CI on #668
        </FloatingChip>
      </div>
    </div>
  );
}

// Above the composer

function FakeField({ placeholder, stop }: { placeholder: string; stop?: boolean }) {
  return (
    <div className="rounded-lg border border-border-subtle bg-card">
      <div className="min-h-11.5 px-3.5 pt-3 pb-1.5 text-body text-fg-subtle">{placeholder}</div>
      <div className="flex items-center gap-1 pr-2 pb-2 pl-1.5">
        <span className="flex-1" />
        <span className="flex size-7 items-center justify-center rounded-pill bg-fg text-canvas">
          {stop ? <SquareIcon className="size-2.5 fill-current" /> : <ArrowUpIcon className="size-3.5" />}
        </span>
      </div>
    </div>
  );
}

function ChatStackBody() {
  return (
    <div className="flex w-full max-w-184 flex-col gap-8">
      <div className="flex flex-col">
        <ComposerStack>
          <ComposerStackRow icon={<CheckCircleIcon />} actions={icon(PauseIcon, 'Pause goal')}>
            <span className="text-fg-muted">Goal</span> · Stop must cancel in-flight tool calls within 5s
          </ComposerStackRow>
          <div className="flex flex-col">
            <ComposerStackRow icon={<SlidersHorizontalIcon />} muted actions={<>{icon(PanelLeftIcon, 'Open tasks sidebar')}{icon(ChevronDownIcon, 'Collapse task banner')}</>}>
              <span className="font-mono">2</span> out of <span className="font-mono">5</span> tasks completed
            </ComposerStackRow>
            <ComposerTaskList
              tasks={[
                { id: '1', label: 'Register a controller per step', state: 'done' },
                { id: '2', label: 'Pass the signal into tool calls', state: 'done' },
                { id: '3', label: 'Fan out aborts with a grace period', state: 'running' },
                { id: '4', label: 'Test a tool that ignores the signal', state: 'todo' },
                { id: '5', label: 'Show Cancelling on the run row', state: 'todo' },
              ]}
              foot={
                <>
                  <BotIcon />
                  <span className="font-mono">1</span> background agent
                </>
              }
            />
          </div>
          <ComposerStackRow icon={<FileTextIcon />} actions={<ComposerStackAction>Review</ComposerStackAction>}>
            <span className="font-medium">3 files changed</span> <DiffStat additions={80} deletions={12} />
          </ComposerStackRow>
          <ComposerStackRow
            icon={<PauseIcon />}
            muted
            actions={
              <>
                <ComposerStackAction>Resume</ComposerStackAction>
                <ComposerStackAction>Edit</ComposerStackAction>
              </>
            }
          >
            <strong>Queue paused</strong> · Paused after you stopped the turn
          </ComposerStackRow>
          <ComposerStackRow
            icon={<ArrowUpRightIcon />}
            actions={
              <>
                <ComposerStackAction variant="quiet">Steer</ComposerStackAction>
                {icon(PencilIcon, 'Edit queued message')}
                {icon(XIcon, 'Remove queued message')}
              </>
            }
          >
            <span className="font-medium">Also cover the MCP tools</span>
          </ComposerStackRow>
        </ComposerStack>
        <FakeField placeholder="Reply, or type / for commands" stop />
      </div>
      <div className="flex flex-col gap-2.5">
        <ComposerNotice
          icon={<HelpCircleIcon />}
          action={
            <>
              <ComposerStackAction>Try it</ComposerStackAction>
              {icon(XIcon, 'Dismiss tip')}
            </>
          }
        >
          Press <span className="font-mono text-xs">⇧Tab</span> to switch to plan mode before large changes.
        </ComposerNotice>
        <ComposerNotice icon={<GitBranchIcon className="text-warning" />} action={<ComposerStackAction>Switch branch</ComposerStackAction>}>
          Thread is on <span className="font-mono text-xs">acme/cancel-path</span>, worktree is on{' '}
          <span className="font-mono text-xs">main</span>
        </ComposerNotice>
        <ComposerNotice icon={<ClockIcon />} action={<ComposerStackAction>Wake now</ComposerStackAction>}>
          Snoozed until <span className="font-mono text-xs">14:00</span>. The agent resumes on its own.
        </ComposerNotice>
        <ComposerNotice icon={<span className="size-1.5 rounded-pill bg-warning motion-safe:animate-pulse-dot" />}>
          Reconnecting to <span className="font-mono text-xs">optimus</span>… messages are held
        </ComposerNotice>
      </div>
    </div>
  );
}

// Decisions

const APPROVAL_CHOICES = [
  { label: 'Yes', description: 'Run it once' },
  { label: 'Yes, and don’t ask again', description: 'for pnpm test in this project' },
  { label: 'No, and tell the agent what to do differently' },
];

function ChatDecisionsBody() {
  const [kind, setKind] = React.useState<'command' | 'file' | 'computer'>('command');
  const [pick, setPick] = React.useState<number | null>(0);
  const [own, setOwn] = React.useState('');
  const detail =
    kind === 'command' ? (
      <ApprovalCommand>pnpm test runner -- --run cancel.test.ts</ApprovalCommand>
    ) : kind === 'file' ? (
      <ApprovalFile name="cancel.ts" folder="packages/gateway/src" />
    ) : (
      <ApprovalApp icon={<GlobeIcon />} name="Safari" description="Clicks, typing and scrolling in this app until the response ends" />
    );
  return (
    <div className="flex w-full max-w-184 flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div className="flex gap-1">
          {(['command', 'file', 'computer'] as const).map((k) => (
            <Button key={k} size="sm" variant={k === kind ? 'secondary' : 'ghost'} onClick={() => setKind(k)}>
              {{ command: 'Command', file: 'File change', computer: 'Computer use' }[k]}
            </Button>
          ))}
        </div>
        <ApprovalPanel
          title={kind === 'command' ? 'Run this command?' : kind === 'file' ? 'Apply these changes?' : 'Allow computer use?'}
          header={kind === 'command' ? 'Bash' : kind === 'file' ? 'Edit' : 'Computer'}
          end="1/2"
          detail={detail}
          choices={APPROVAL_CHOICES}
          onChoose={() => {}}
        />
      </div>
      <BotApprovalDemo />
      <QuestionPanel
        header="Base branch"
        question="Which branch should the pull request target?"
        index={0}
        total={2}
        options={[
          { label: 'main', description: 'The default branch', note: 'Recommended' },
          { label: 'release/0.9', description: 'Ships with Thursday’s cut' },
          { label: 'acme/cancel-path', description: 'Stack on the open PR' },
        ]}
        value={pick}
        onValueChange={setPick}
        answer={
          <QuestionOwnAnswer
            value={own}
            onChange={(event) => setOwn(event.target.value)}
            placeholder="Or type your own answer…"
            aria-label="Your answer"
          />
        }
        foot={
          <>
            <span className="flex-1">The agent keeps working while you answer</span>
            <Button variant="ghost" size="sm">
              Cancel
            </Button>
            <Button size="sm">Next</Button>
          </>
        }
      />
      <QuestionPanelSeveralDemo />
    </div>
  );
}

function QuestionPanelSeveralDemo() {
  const [picks, setPicks] = React.useState<number[]>([0, 2]);
  return (
    <QuestionPanel
      header="Platforms"
      question="Which platforms should it target?"
      index={1}
      total={2}
      options={[
        { label: 'Web', description: 'React' },
        { label: 'iOS', description: 'SwiftUI' },
        { label: 'Android', description: 'Compose' },
      ]}
      value={picks}
      onValueChange={(index) =>
        setPicks((held) => (held.includes(index) ? held.filter((i) => i !== index) : [...held, index]))
      }
      foot={
        <>
          <span className="flex-1">Pick as many as apply</span>
          <Button size="sm">Send answers</Button>
        </>
      }
    />
  );
}

function BotApprovalDemo() {
  return (
    <ApprovalPanel
      header="Release Bot wants to do this"
      end="push_tag"
      title="Tag v0.9.0 and push it?"
      caution="A pushed tag starts the release"
      choices={[
        { label: 'Approve once', shortcut: 'Y' },
        { label: 'Always allow', shortcut: 'A' },
        { label: 'Deny', description: 'Release Bot is told why and carries on', shortcut: 'N' },
      ]}
      picked={0}
      disabled
      onChoose={() => {}}
      foot={<span className="flex-1">Approving…</span>}
    />
  );
}

// Composer extras

const LEVELS = [0.2, 0.35, 0.5, 0.3, 0.7, 0.9, 0.6, 0.4, 0.75, 0.55, 0.3, 0.45, 0.8, 0.65, 0.35, 0.5, 0.9, 0.7, 0.4, 0.25, 0.6, 0.85, 0.5, 0.3];

function ChatComposerExtrasBody() {
  return (
    <div className="flex w-full max-w-240 flex-col gap-6">
      <div className="flex max-w-184 flex-col gap-2.5">
        <VoiceRecorderBar levels={LEVELS} elapsed="0:07" onCancel={() => {}} onStop={() => {}} />
        <VoiceRecorderBar state="waiting" />
        <VoiceRecorderBar state="transcribing" />
        <div className="flex items-center gap-2">
          <DictationButton onClick={() => {}} />
          <DictationButton recording onClick={() => {}} />
        </div>
        <DictationFrame dictation={{ mic: <DictationButton onClick={() => {}} /> }}>
          <Textarea placeholder="Notes, or dictate them" />
        </DictationFrame>
        <DictationFrame
          dictation={{
            mic: <DictationButton recording onClick={() => {}} />,
            recorder: <VoiceRecorderBar levels={LEVELS} elapsed="0:03" onCancel={() => {}} onStop={() => {}} />,
          }}
        >
          <Textarea defaultValue="Check the deploy, then" />
        </DictationFrame>
        <div className="flex items-center gap-2">
          <ComposerContextMeter value={23} onCompact={() => {}} />
          <ComposerContextMeter value={78} onCompact={() => {}} />
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <ComposerMenu>
          <ComposerMenuGroup label="Built-in">
            <ComposerMenuItem icon={<LayersIcon />} description="Think before changing anything" hint="/plan" highlighted>
              Plan
            </ComposerMenuItem>
            <ComposerMenuItem icon={<ListChecksIcon />} description="Review the working tree" hint="/review">
              Review
            </ComposerMenuItem>
            <ComposerMenuItem icon={<CpuIcon />} description="Summarise and free context" hint="/compact">
              Compact
            </ComposerMenuItem>
          </ComposerMenuGroup>
          <ComposerMenuGroup label="Skills">
            <ComposerMenuItem icon={<BoxesIcon />} description="Write tests in the repo's style">
              test-writer
            </ComposerMenuItem>
          </ComposerMenuGroup>
        </ComposerMenu>
        <ComposerMenu>
          <ComposerMenuGroup label="Files">
            <ComposerMenuItem icon={<FileTextIcon />} mono description="packages/gateway" highlighted>
              cancel.ts
            </ComposerMenuItem>
            <ComposerMenuItem icon={<FileTextIcon />} mono description="packages/gateway">
              cancel.test.ts
            </ComposerMenuItem>
            <ComposerMenuItem icon={<FolderIcon />} mono>
              runner/
            </ComposerMenuItem>
          </ComposerMenuGroup>
          <ComposerMenuGroup label="Agents and threads">
            <ComposerMenuItem icon={<BotIcon />} description="Claude Opus 4.1">
              Reviewer
            </ComposerMenuItem>
            <ComposerMenuItem icon={<GitPullRequestIcon />}>#668 Cancel in-flight tool calls</ComposerMenuItem>
          </ComposerMenuGroup>
        </ComposerMenu>
        <ComposerMenu>
          <ComposerMenuItem icon={<PaperclipIcon />} hint="⌘U">
            Attach files
          </ComposerMenuItem>
          <ComposerMenuItem icon={<TerminalIcon />} hint="⌘⇧T">
            Add terminal output
          </ComposerMenuItem>
          <ComposerMenuItem icon={<GitPullRequestIcon />}>Add a pull request</ComposerMenuItem>
          <ComposerMenuItem icon={<LayersIcon />} hint="⇧Tab">
            Plan mode
          </ComposerMenuItem>
        </ComposerMenu>
      </div>
      <p className="m-0 max-w-184 text-body">
        Use <ChatMention>@gateway/cancel.ts</ChatMention> and the{' '}
        <ChatMention variant="token" icon={<BoxesIcon />}>
          test-writer
        </ChatMention>{' '}
        skill. Ask{' '}
        <ChatMention variant="token" icon={<BotIcon />}>
          Reviewer
        </ChatMention>{' '}
        to check it.
      </p>
      <p className="m-0 max-w-184 text-body">
        <ChatCommand>/release</ChatCommand> Cut 0.6 from main once the tests pass
      </p>
    </div>
  );
}

// Header, find and empty state

const DEMO_TABS = {
  cancel: { agent: 'claude-code', attention: 'needs-you', working: false, name: 'Wire run cancel through the agent gateway' },
  quota: { agent: 'claude-code', attention: undefined, working: true, name: 'Quota warning at 90%' },
  retry: { agent: 'codex', attention: 'unread', working: false, name: 'Retry policy' },
} as const;
type DemoTabId = keyof typeof DEMO_TABS;

/** The strip with its tabs in a sortable group: drag one into another place. */
function DemoTabStrip() {
  const [order, setOrder] = React.useState<readonly string[]>(['cancel', 'quota', 'retry']);
  const drag = useSortableGroups({ tabs: order }, (next) => setOrder(next.tabs ?? []));
  const tab = (id: string) => {
    const one = DEMO_TABS[id as DemoTabId];
    return (
      <ChatTab
        active={id === 'cancel'}
        icon={<AgentMark agent={one.agent} />}
        attention={one.attention}
        working={one.working}
        onClose={() => {}}
      >
        {one.name}
      </ChatTab>
    );
  };
  return (
    <ChatTabStrip onNew={() => {}} label="Open sessions" className="px-1.5">
      <DragProvider {...drag} overlay={(active) => tab(active.id)}>
        <SortableGroup id="tabs" items={order} orientation="horizontal" accepts={['chat-tab']} className="contents">
          {order.map((id) => (
            <SortableChatTab key={id} id={id} label={DEMO_TABS[id as DemoTabId].name}>
              {tab(id)}
            </SortableChatTab>
          ))}
        </SortableGroup>
      </DragProvider>
    </ChatTabStrip>
  );
}

const MESSAGES = [
  ['Fix the flaky cancel test', 'The test raced the gateway: it read the run before the cancel had landed. It now waits for the event.'],
  ['Does the relay need the same fix?', 'No. The relay answers from its own log, which is written before the event goes out.'],
  ['Add a test for a second cancel', 'Added. A second cancel is refused with 409, and the run keeps its first end time.'],
  ['Now open the pull request', 'Opened, with the report and the two new tests in its description.'],
].map(([title, answer], at) => ({ id: String(at), label: title, answer }));

function ChatNavigatorBody() {
  const [current, setCurrent] = React.useState('3');
  return (
    <ChatNavigator label="Messages" items={MESSAGES} current={current} onJump={setCurrent}>
      {(id) => <ChatNavigatorPreview title={MESSAGES[Number(id)].label}>{MESSAGES[Number(id)].answer}</ChatNavigatorPreview>}
    </ChatNavigator>
  );
}

function ChatChromeBody() {
  const [query, setQuery] = React.useState('abort');
  return (
    <div className="flex w-full flex-col gap-6">
      <div className="overflow-hidden rounded-lg border border-border-subtle">
        <DemoTabStrip />
        <ChatHeader
          title="Wire run cancel through the agent gateway"
          meta={<ChatHeaderTag icon={<GitBranchIcon />}>acme/cancel-path</ChatHeaderTag>}
          status={
            <StatusDot state="running" pulse density="compact">
              Running
            </StatusDot>
          }
          actions={
            <>
              <Button variant="secondary" size="sm">
                <ExternalLinkIcon />
                Open
              </Button>
              {icon(TerminalIcon, 'Terminal')}
              {icon(GitPullRequestIcon, 'Diff')}
              {icon(PanelLeftIcon, 'Environment')}
            </>
          }
        />
      </div>
      <div className="relative h-32 rounded-lg border border-border-subtle bg-chat-ground">
        <ChatFloatingHead
          leading={
            <IconButton variant="floating" aria-label="Toggle sidebar">
              <PanelLeftIcon />
            </IconButton>
          }
          actions={<ChatFaceSkeleton />}
        >
          <ChatFace
            avatar={<BotAvatar option={{ initials: 'JU' }} size={56} face={{ color: 'mint' }} />}
            status={
              <StatusDot state="completed" density="compact">
                <span className="sr-only">Connected</span>
              </StatusDot>
            }
          >
            Juno
          </ChatFace>
        </ChatFloatingHead>
      </div>
      <div className="flex flex-wrap items-start gap-4">
        <ThreadFindBar value="" onValueChange={() => {}} onClose={() => {}} />
        <ThreadFindBar value={query} onValueChange={setQuery} current={2} total={7} onClose={() => setQuery('')} />
      </div>
      <ChatNavigatorBody />
      <ChatEmptyState
        title="What should the agent work on?"
        tray={
          <>
            <ChatTrayButton icon={<FolderIcon />}>acme-web</ChatTrayButton>
            <ChatTrayButton icon={<CpuIcon />}>New worktree</ChatTrayButton>
            <ChatTrayButton icon={<GitBranchIcon />} mono>
              main
            </ChatTrayButton>
          </>
        }
      >
        <FakeField placeholder="Describe the task, or type / for commands" />
      </ChatEmptyState>
      <div className="flex justify-center py-6">
        <ChatEmptyState align="center" title="Make your first bot." className="max-w-160">
          <p className="m-0 text-center text-sm text-fg-muted">Or type below. A new bot starts blank and proposes its own instructions.</p>
        </ChatEmptyState>
      </div>
    </div>
  );
}

export function ChatTranscriptDemo() {
  return (
    <ChatSurface>
      <ChatTranscriptBody />
    </ChatSurface>
  );
}

export function ChatWorkDemo() {
  return (
    <ChatSurface>
      <ChatWorkBody />
    </ChatSurface>
  );
}

export function ChatElementsDemo() {
  return (
    <ChatSurface>
      <ChatElementsBody />
    </ChatSurface>
  );
}

export function ChatCardsDemo() {
  return (
    <ChatSurface>
      <ChatCardsBody />
    </ChatSurface>
  );
}

export function ChatStatusDemo() {
  return (
    <ChatSurface>
      <ChatStatusBody />
    </ChatSurface>
  );
}

export function ChatStackDemo() {
  return (
    <ChatSurface>
      <ChatStackBody />
    </ChatSurface>
  );
}

export function ChatDecisionsDemo() {
  return (
    <ChatSurface>
      <ChatDecisionsBody />
    </ChatSurface>
  );
}

export function ChatComposerExtrasDemo() {
  return (
    <ChatSurface>
      <ChatComposerExtrasBody />
    </ChatSurface>
  );
}

export function ChatChromeDemo() {
  return (
    <ChatSurface>
      <ChatChromeBody />
    </ChatSurface>
  );
}

/** The Chat group: one Spec per family of the export's Chat Components inventory. */
export function ChatSection() {
  return (
    <>
      <GroupHead>Chat</GroupHead>

      <Spec
        id="chattranscript"
        title="Transcript"
        meta="chat-transcript.tsx"
        desc="The chat's column: the person's turns are blue bubbles on the right at 80%, attachments above and the time and copy and edit under, the actions on hover; an @file is a ChatMention. Each agent turn opens on a TurnHeader, a 14px line over a hairline that spans the column: working (breathing), worked for its time with a chevron after it (folding the turn's work), and its model and time when given, stopped, interrupted, resumed. The answer is ChatReply, unboxed at 15px on 1.7, its inline code, fenced blocks and table headers on the chat's grey wash, a table framed as a card; MessageTrail carries copy, fork and retry, then the time or the tokens. StreamingCaret is the write head."
        code={`<ChatTranscript><ChatUserMessage time="09:12" actions={…}>…</ChatUserMessage><TurnHeader state="done" elapsed="1m 13s" model="Claude Sonnet 4.5" onToggle={fold} /><ChatReply>{markdown}</ChatReply><MessageTrail actions={…} meta="3.1k tokens" /></ChatTranscript>`}
      >
        <ChatTranscriptDemo />
      </Spec>

      <Spec
        id="chatwork"
        title="Work and tools"
        meta="chat-work.tsx · chat-trace.tsx"
        desc="What the agent did, in muted ink so it never reads as the answer. A settled run of calls folds into one verb summary with failures named in red; open, each ToolCallRow hangs from a hairline: the glyph, the verb, the target in mono, its meta. A command with output folds over it on the terminal ground. A run of read-only calls is the same fold as Explored (Exploring while it runs) with its targets in detail, a file read twice named once. ToolCallOutput keeps a call's text to its first five lines, a line too long to read cut to its head and tail, under +N lines. ToolCallLive is the call in flight, and ToolCallTail under a command in flight the last three lines it printed, read off the terminal, in a window that holds its height; AgentActivity is the agent's own word for the moment at the foot of a session's chat, its spinner glyph turning in Claude's clay and its counts in mono; ReasoningRow folds the thinking into Thought for 9s. A bot\'s chat draws its work as a Trace instead (chat-trace.tsx): a 15px TraceStep per call that opens to its TraceOutput (numbered lines, cut with Show more or kept behind Show raw output) or TraceNote, and TraceLive while it runs. A step's action sits at the end of its line, outside the fold (Open session on a call that started one)."
        code={`<ToolCallGroup summary="Read 3 files, ran 2 commands" failed="1 failed"><ToolCallRow icon={<TerminalIcon />} verb="Ran" target="pnpm test" meta="exit 1" tone="danger" output={log} /></ToolCallGroup>`}
      >
        <ChatWorkDemo />
      </Spec>

      <Spec
        id="chatelements"
        title="AI elements"
        meta="chat-elements.tsx · json-tree.tsx · chat-composer.tsx · chat-image.tsx"
        desc="The bot chat's smaller parts. ChatSources are the pages a search found, numbered pills that open each one. ChatMarker is a note between turns, muted with its glyph and a mono figure: context compacted, a model switched for the next turn; a day boundary is a TranscriptDivider. ChatSuggestions are next steps as 34px pills on a hairline, one tap filling the composer. ChatCodeBlock is a fenced block in a reply on the chat's wash at the 10px radius: the language in small mono over the code, Copy at its end, and Wrap beside it when a line is wider than the block. A fence that parses as JSON is a ChatJsonBlock on the same wash: it opens on the code as written, Raw / Tree on its band, and Tree shows a JsonTree (json-tree.tsx), keys in the attribute yellow, objects and arrays folding with their size in mono, a muted note after a leaf such as a time in words, the path on hover; Copy keeps the text as written. The chat's composer is ChatComposer (chat-composer.tsx), one row in a 16px-radius card growing from one line to eight, sharing Composer's send rules and send button: a round + before the field opens the picker, the mic and an ink send at its end, send appearing only once there is something to send, and while the agent works a bare square Stop before the mic. The images a bot's message carries are ChatImage tiles over the text, 56px with a round cross, breathing while they upload and ringed in red when refused; on the sent turn they are 160px tiles above the bubble. A session's files are ComposerFile chips over the text, since they are as often a PDF or a log as a picture. FloatingChip round takes the reader back to the latest turn."
        code={`<ChatMarker icon={<CpuIcon />}>Switched to <strong>GPT-5.2 Codex</strong></ChatMarker><ChatSuggestions><ChatSuggestion onClick={fill}>Show the diff</ChatSuggestion></ChatSuggestions><ChatCodeBlock code={code} language="ts">{highlighted}</ChatCodeBlock>`}
      >
        <ChatElementsDemo />
      </Spec>

      <Spec
        id="chatcards"
        title="Cards"
        meta="chat-cards.tsx"
        desc="What a turn leaves in the transcript. ChangedFilesCard closes a turn that edited files: one file is its row alone, several sit under a head with the total, each row opening its diff. BotExchange is what one bot said to another and the reply, the arrow pointing the way the words went. ProposedFile is the instructions a bot proposes for itself: the added lines in green, quiet ProposedFileActions and Accept while it waits, the outcome once decided. ProposedPlanCard is plan mode's answer on the 16px-radius card, folding past ten lines, with Refine and the split Implement. SubagentRunCard lists the subagents a turn launched, live or finished, with Stop all. QuestionsPill folds questions asked without stopping; AnsweredQuestions keeps the record: each question over the answer, folded to what was chosen. ContextCard is an object made or given, one row that opens it."
        code={`<ChangedFilesCard title="3 files changed" additions={80} deletions={12} actions={…}><ChangedFileRow path="runner/step.ts" additions={42} deletions={8} /></ChangedFilesCard>`}
      >
        <ChatCardsDemo />
      </Spec>

      <Spec
        id="chatstatus"
        title="Dividers and status"
        meta="chat-status.tsx"
        desc="Boundaries and status. TranscriptDivider marks where who answers, or where the thread came from, changes; its action is a control after the label (Open session after an approval that started one). ChatErrorBanner is a failed turn: the error clamped to three lines with Show details and actions that name what they do. ChatNotice is one line about the run in its tone: a limit near or hit, a provider reconnecting. FloatingChip floats over the transcript while what it points to is scrolled away; its notice form is a quiet wash."
        code={`<ChatErrorBanner title="Turn failed" actions={<ChatErrorAction variant="danger">Continue task</ChatErrorAction>} onDismiss={…}>{error}</ChatErrorBanner>`}
      >
        <ChatStatusDemo />
      </Spec>

      <Spec
        id="chatstack"
        title="Above the composer"
        meta="chat-composer-stack.tsx"
        desc="Panels fuse onto the top of the composer: rounded on top, open at the bottom, on the hover wash, hairlines between. Top to bottom: the goal, the tasks with their count, the live changes, the queue (paused, steerable), then the input. ComposerNotice is one fact with at most one action in the same fused shape: a tip, a branch mismatch, a snooze, a reconnect."
        code={`<ComposerStack><ComposerStackRow icon={<FileTextIcon />} actions={<ComposerStackAction>Review</ComposerStackAction>}>3 files changed</ComposerStackRow></ComposerStack>`}
      >
        <ChatStackDemo />
      </Spec>

      <Spec
        id="chatdecisions"
        title="Decisions"
        meta="chat-decisions.tsx"
        desc="A blocking request takes the composer's place as a card, or stands over a bot's composer. ApprovalPanel asks may the agent do this, with what it would touch (a command, a file, an app) and one row per choice, each on its key, recommended first and stop-everything last; a caution marks a request worth a second look. QuestionPanel asks a question; its options are lettered, a pick takes the wash and a check, and the person may type their own answer. The panel's own keys (numbers, a question's letters) pick a row only while focus is inside the card; a choice with a `shortcut` shows that key, and whoever draws the panel listens for it. Where the agent allows several answers, QuestionPanel takes the set of picks and each row toggles."
        code={`<ApprovalPanel header="Bash" title="Run this command?" detail={<ApprovalCommand>pnpm test</ApprovalCommand>} choices={choices} onChoose={answer} />`}
      >
        <ChatDecisionsDemo />
      </Spec>

      <Spec
        id="chatcomposer"
        title="Composer extras"
        meta="chat-composer-extras.tsx"
        desc="VoiceRecorderBar takes the composer's foot while dictating: a waveform growing from the right, the time, cancel and stop; before the microphone answers and while it transcribes, it says so. DictationButton is the one mic every dictating field shows, red while it records. DictationFrame gives a plain field dictation: the mic in its bottom-right corner, the recorder or the last problem under it. Every host — this frame, Composer, ChatComposer, the comment drafts — takes the same DictationSlot (mic, recorder, notice). ComposerContextMeter is how full the context is, a click compacting. ComposerMenu opens above the composer for / commands, @ mentions and the + menu: groups under eyebrows, 32px rows with a mono hint. ChatMention's token form names a skill or an agent; ChatCommand marks the /command a message starts with, and ChatCommandText draws text with it marked, in a sent message and in ChatComposer's field (`command`)."
        code={`<ComposerMenu><ComposerMenuGroup label="Built-in"><ComposerMenuItem icon={<LayersIcon />} description="Think first" hint="/plan" highlighted>Plan</ComposerMenuItem></ComposerMenuGroup></ComposerMenu>`}
      >
        <ChatComposerExtrasDemo />
      </Spec>

      <Spec
        id="chatchrome"
        title="Header, find, empty"
        meta="chat-header.tsx · chat-navigator.tsx"
        desc="ChatHeader is the chat's 48px bar: the title and its branch, the run state, the tabs and the panels. A bot's chat has none: its ChatFace stands centred over the messages in a ChatFloatingHead, a floating button in each corner, and opens the bot's panel (at the right, its placeholder). Open things sit over it as ChatTabs, each with its mark and the dot of what it needs; the shown one on the canvas inside a hairline, the rest flat with their close on hover. ThreadFindBar floats top-right on ⌘F, its results row appearing with the first keystroke. ChatNavigator stands in a long chat's margin, a mark per message: pointing at one opens its preview, pressing it goes there. ChatEmptyState is an empty thread: a statement at 34px, the composer, and the tray of what the run will use. Centred, it opens a new bot's chat."
        code={`<ChatHeader title="Wire run cancel" meta={<ChatHeaderTag icon={<GitBranchIcon />}>acme/cancel-path</ChatHeaderTag>} status={<StatusDot state="running" pulse density="compact">Running</StatusDot>} actions={…} />`}
      >
        <ChatChromeDemo />
      </Spec>
    </>
  );
}
