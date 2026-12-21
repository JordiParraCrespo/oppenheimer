import { applyDecorators } from '@nestjs/common';
import { ApiQuery } from '@nestjs/swagger';
import {
  BRANCHES_PAGE_SIZE,
  INSTALLATION_REPOSITORIES_QUERY_MAX,
  listRepositoryBranchesQuerySchema,
  PAGINATION,
} from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class ListRepositoryBranchesRequest extends createZodDto(
  listRepositoryBranchesQuerySchema,
) {}

/** The query `ListRepositoryBranchesRequest` reads, as Swagger shows it. */
export function ApiListRepositoryBranchesQuery() {
  return applyDecorators(
    ApiQuery({
      name: 'q',
      required: false,
      type: String,
      description: `Only the branches whose name holds this, case-insensitive and literally. At most ${INSTALLATION_REPOSITORIES_QUERY_MAX} characters.`,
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
      description: `Branches per page: ${BRANCHES_PAGE_SIZE} unless asked, at most ${PAGINATION.MAX_LIMIT}.`,
    }),
  );
}
