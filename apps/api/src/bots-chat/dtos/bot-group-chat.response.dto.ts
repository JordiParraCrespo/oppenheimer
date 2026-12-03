import { ApiProperty } from '@nestjs/swagger';
import {
  BOT_GROUP_CHAT_AUTHORS,
  BOT_GROUP_CHAT_LINE_KINDS,
  type BotGroupChatAuthor,
  type BotGroupChatLineKind,
} from '@oppenheimer/shared';

export class BotGroupChatResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Launch team' })
  name!: string;

  @ApiProperty({
    type: [String],
    format: 'uuid',
    description: 'The member bots, in the order the room answers in.',
  })
  botIds!: string[];

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'When its newest line was written; when it was made, before the first.',
  })
  lastLineAt!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string;
}

export class BotGroupChatListResponseDto {
  @ApiProperty({ type: [BotGroupChatResponseDto] })
  data!: BotGroupChatResponseDto[];
}

export class BotGroupChatLineResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: BOT_GROUP_CHAT_AUTHORS })
  author!: BotGroupChatAuthor;

  @ApiProperty({
    enum: BOT_GROUP_CHAT_LINE_KINDS,
    description: '`failure`: the bot could not answer, and `content` says why.',
  })
  kind!: BotGroupChatLineKind;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: "The bot that wrote it; null on the person's, and once that bot is deleted.",
  })
  botId!: string | null;

  @ApiProperty()
  content!: string;

  @ApiProperty({ type: [String], format: 'uuid', description: 'The members it named.' })
  mentions!: string[];

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
}

export class BotGroupChatLinesResponseDto {
  @ApiProperty({ type: [BotGroupChatLineResponseDto], description: 'Oldest first.' })
  data!: BotGroupChatLineResponseDto[];

  @ApiProperty({ description: 'Whether older lines are left to read (`before` the first).' })
  hasMore!: boolean;

  @ApiProperty({
    type: [String],
    format: 'uuid',
    description: 'The members answering now, or waiting their turn to.',
  })
  workingBotIds!: string[];
}
