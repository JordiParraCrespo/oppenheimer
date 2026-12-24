import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  AggregateRoot,
  ArgumentInvalidException,
  ArgumentNotProvidedException,
  type CreateEntityProps,
} from '@oppenheimer/backend-ddd/domain';
import {
  ARTIFACT_CONTENT_MAX,
  ARTIFACT_FORMATS,
  ARTIFACT_TITLE_MAX,
  type ArtifactFormat,
} from '@oppenheimer/shared';
import { ArtifactChangedDomainEvent } from './events/artifact-changed.domain-event';

export interface ArtifactProps {
  organizationId: string;
  /** The bot that published it; null once that bot is deleted, and then no bot may revise it. */
  botId: string | null;
  title: string;
  format: ArtifactFormat;
  /** The bot's HTML or Markdown, as it wrote it: never run on the console's origin. */
  content: string;
  /** The public link's address, `/a/<slug>`; null while it is not shared. */
  shareSlug: string | null;
  sharedAt: Date | null;
  /**
   * Every bot approval whose share opened a link to the page; kept when the
   * link is stopped, so one approval opens one link however often it runs.
   */
  shareApprovalIds: string[];
}

/** 16 random bytes: a 22-character address nobody can guess, as a shared session's. */
const SHARE_SLUG_BYTES = 16;

/** An artifact as the list shows it: everything but its content, and how long that is. */
export interface ArtifactSummary {
  id: string;
  botId: string | null;
  title: string;
  format: ArtifactFormat;
  length: number;
  shareSlug: string | null;
  sharedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** What a publish or a revision carries. */
export interface ArtifactPage {
  title: string;
  format: ArtifactFormat;
  content: string;
}

/**
 * A page a bot built and kept in its workspace. Only the bot that published
 * it revises it; the person reads and deletes it. Its content is whatever
 * the bot wrote, so its safety is where it is drawn, not what it holds.
 */
export class ArtifactEntity extends AggregateRoot<ArtifactProps> {
  static create(create: CreateEntityProps<ArtifactProps>): ArtifactEntity {
    return new ArtifactEntity(create);
  }

  static publish(organizationId: string, botId: string, page: ArtifactPage): ArtifactEntity {
    const artifact = new ArtifactEntity({
      id: randomUUID(),
      props: {
        organizationId,
        botId,
        ...ArtifactEntity.trimmed(page),
        shareSlug: null,
        sharedAt: null,
        shareApprovalIds: [],
      },
    });
    artifact.validate();
    artifact.announce('published');
    return artifact;
  }

  /**
   * The page as it stands, in a few characters: its title, format and
   * content, hashed. A share approved for one revision is refused once the
   * page is another, so a card never opens a link to words it did not show.
   */
  get revision(): string {
    const { title, format, content } = this.props;
    return createHash('sha256')
      .update(JSON.stringify([title, format, content]))
      .digest('hex');
  }

  get organizationId(): string {
    return this.props.organizationId;
  }
  get botId(): string | null {
    return this.props.botId;
  }
  get title(): string {
    return this.props.title;
  }
  get format(): ArtifactFormat {
    return this.props.format;
  }
  get content(): string {
    return this.props.content;
  }
  get shareSlug(): string | null {
    return this.props.shareSlug;
  }
  get sharedAt(): Date | null {
    return this.props.sharedAt;
  }
  get shareApprovalIds(): readonly string[] {
    return this.props.shareApprovalIds;
  }

  /**
   * Whether `approvalId` already opened a link to this page that has since
   * closed: run again, that approval must open nothing.
   */
  spentBy(approvalId: string | null): boolean {
    return (
      approvalId !== null &&
      this.props.shareApprovalIds.includes(approvalId) &&
      this.props.shareSlug === null
    );
  }

  /**
   * Opens a public link to the page, read by anyone who has it. Already
   * shared, it keeps its address, so sharing twice gives the same link.
   * A share a bot's approved card makes names its approval. Answers the
   * address.
   */
  share(approvalId: string | null = null, now: Date = new Date()): string {
    if (this.props.shareSlug !== null) return this.props.shareSlug;
    const slug = randomBytes(SHARE_SLUG_BYTES).toString('base64url');
    this.props.shareSlug = slug;
    this.props.sharedAt = now;
    if (approvalId !== null && !this.props.shareApprovalIds.includes(approvalId)) {
      this.props.shareApprovalIds = [...this.props.shareApprovalIds, approvalId];
    }
    this.announce('shared');
    return slug;
  }

  /** Closes the public link: its address opens nothing, and a later share gets a new one. */
  unshare(): void {
    if (this.props.shareSlug === null) return;
    this.props.shareSlug = null;
    this.props.sharedAt = null;
    this.announce('unshared');
  }

  /** The person deletes the page: its link closes with it. */
  remove(): void {
    this.announce('deleted');
  }

  /** Whether `botId` may revise it: the bot that published it, while it exists. */
  isPublishedBy(botId: string): boolean {
    return this.props.botId !== null && this.props.botId === botId;
  }

  /**
   * Replaces the page. A shared page's link closes with it: what a link shows
   * was approved as it was, and a bot (perhaps steered by what it read) must
   * not put new words behind it unasked. Answers whether a link was closed.
   */
  revise(page: ArtifactPage): boolean {
    Object.assign(this.props, ArtifactEntity.trimmed(page));
    const wasShared = this.props.shareSlug !== null;
    this.unshare();
    this.validate();
    this.announce('revised');
    return wasShared;
  }

  private announce(what: string): void {
    this.addEvent(
      new ArtifactChangedDomainEvent({
        aggregateId: this.id,
        organizationId: this.props.organizationId,
        artifactId: this.id,
        reason: `artifact ${this.id}: ${what}`,
      }),
    );
  }

  private static trimmed(page: ArtifactPage): ArtifactPage {
    return { title: page.title.trim(), format: page.format, content: page.content };
  }

  public validate(): void {
    const { props } = this;
    if (!props.organizationId) {
      throw new ArgumentNotProvidedException('An artifact is a workspace’s');
    }
    if (blank(props.title) || props.title.length > ARTIFACT_TITLE_MAX) {
      throw new ArgumentInvalidException(`A title is 1 to ${ARTIFACT_TITLE_MAX} characters`);
    }
    if ((props.shareSlug === null) !== (props.sharedAt === null)) {
      throw new ArgumentInvalidException('A shared artifact has an address and a time');
    }
    if (!ARTIFACT_FORMATS.includes(props.format)) {
      throw new ArgumentInvalidException(`${props.format} is not an artifact format`);
    }
    if (blank(props.content) || props.content.length > ARTIFACT_CONTENT_MAX) {
      throw new ArgumentInvalidException(
        `An artifact holds 1 to ${ARTIFACT_CONTENT_MAX} characters`,
      );
    }
  }
}

/** Empty once stored: Postgres drops NUL, so text of only NUL and spaces is no text. */
function blank(text: string): boolean {
  return text.replaceAll('\u0000', '').trim().length === 0;
}
