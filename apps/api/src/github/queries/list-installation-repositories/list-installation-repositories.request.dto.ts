import { applyDecorators } from '@nestjs/common';
import { ApiQuery } from '@nestjs/swagger';
import {
  INSTALLATION_REPOSITORIES_PAGE_SIZE,
  INSTALLATION_REPOSITORIES_QUERY_MAX,
  listInstallationRepositoriesQuerySchema,
  PAGINATION,
  REPOSITORY_IDS_MAX,
} from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class ListInstallationRepositoriesRequest extends createZodDto(
  listInstallationRepositoriesQuerySchema,
) {}

/** The query `ListInstallationRepositoriesRequest` reads, as Swagger shows it. */
export function ApiListInstallationRepositoriesQuery() {
  return applyDecorators(
    ApiQuery({
      name: 'q',
      required: false,
      type: String,
      description: `Only the repositories whose full name (\`owner/name\`) holds this, case-insensitive and literally. At most ${INSTALLATION_REPOSITORIES_QUERY_MAX} characters.`,
    }),
    ApiQuery({
      name: 'ids',
      required: false,
      type: String,
      description: `Only these repositories, by GitHub’s ids, comma-separated: at most ${REPOSITORY_IDS_MAX}. One the installation does not cover is left out.`,
    }),
    ApiQuery({
      name: 'page',
      required: false,
      type: Number,
      description: '1-based; 1 unless asked.',
    }),
    ApiQuery({
      name: 'limit',
      required: false,
      type: Number,
      description: `Repositories per page: ${INSTALLATION_REPOSITORIES_PAGE_SIZE} unless asked, at most ${PAGINATION.MAX_LIMIT}.`,
    }),
  );
}
