import { ApiProperty } from '@nestjs/swagger';
import { ARTIFACT_FORMATS, type ArtifactFormat } from '@oppenheimer/shared';

/** An artifact as the list shows it: everything but its page. */
export class ArtifactSummaryResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    nullable: true,
    type: String,
    format: 'uuid',
    description: 'The bot that published it; null once that bot is deleted.',
  })
  botId!: string | null;

  @ApiProperty()
  title!: string;

  @ApiProperty({ enum: ARTIFACT_FORMATS })
  format!: ArtifactFormat;

  @ApiProperty({ type: 'integer', description: 'The page’s length, in characters.' })
  length!: number;

  @ApiProperty({
    nullable: true,
    type: String,
    description:
      'The public link’s address: the page opens to anyone at `/a/<shareSlug>` on the console. Null while it is not shared.',
  })
  shareSlug!: string | null;

  @ApiProperty({ nullable: true, type: String, format: 'date-time' })
  sharedAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time', description: 'Its last publish or revision.' })
  updatedAt!: string;
}

/** What a public link opens: the page and its title, nothing about its workspace or bot. */
export class SharedArtifactResponseDto {
  @ApiProperty()
  title!: string;

  @ApiProperty({ enum: ARTIFACT_FORMATS })
  format!: ArtifactFormat;

  @ApiProperty({
    description:
      'The bot’s HTML or Markdown. Untrusted: run HTML only in a sandboxed frame on an origin of its own.',
  })
  content!: string;

  @ApiProperty({ type: String, format: 'date-time', description: 'Its last publish or revision.' })
  updatedAt!: string;

  @ApiProperty({
    description:
      'Whether the page’s workspace runs agents’ HTML (`visual_html`). False: show an HTML page as source, never run it, whoever reads the link.',
  })
  runsHtml!: boolean;
}

/** One artifact with its page. */
export class ArtifactResponseDto extends ArtifactSummaryResponseDto {
  @ApiProperty({
    description:
      'The bot’s HTML or Markdown, as it wrote it. Untrusted: never render it as HTML on a page with any credential; the console runs HTML only in its sandboxed visuals frame.',
  })
  content!: string;
}
