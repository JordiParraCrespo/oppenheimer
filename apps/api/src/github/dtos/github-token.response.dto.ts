import {
  githubTokenPageResponseSchema,
  githubTokenReadsMetaSchema,
  githubTokenReadsPageResponseSchema,
  githubTokenReadsResponseSchema,
  githubTokenRepositorySchema,
  githubTokenResponseSchema,
} from '@oppenheimer/api-contracts/github';
import { createZodDto } from 'nestjs-zod';

export class GithubTokenRepositoryDto extends createZodDto(githubTokenRepositorySchema) {}

/** One of the caller's own GitHub tokens. Its secret is never answered. */
export class GithubTokenResponseDto extends createZodDto(githubTokenResponseSchema) {}

/** A repository the caller's tokens open, and the token that reads it now. */
export class GithubTokenReadsResponseDto extends createZodDto(githubTokenReadsResponseSchema) {}

/** One page of a person’s GitHub tokens, oldest first. */
export class GithubTokenPageResponseDto extends createZodDto(githubTokenPageResponseSchema) {}

/** Where the page is among the repositories the caller's tokens open. */
export class GithubTokenReadsMetaDto extends createZodDto(githubTokenReadsMetaSchema) {}

/** One page of the repositories the caller's tokens open, by name. */
export class GithubTokenReadsPageResponseDto extends createZodDto(
  githubTokenReadsPageResponseSchema,
) {}
