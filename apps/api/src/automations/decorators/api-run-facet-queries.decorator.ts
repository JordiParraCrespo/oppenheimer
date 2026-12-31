import { applyDecorators } from '@nestjs/common';
import { ApiQuery } from '@nestjs/swagger';

/** The facets the runs list and the run history share: one automation, one project. */
export function ApiRunFacetQueries() {
  return applyDecorators(
    ApiQuery({
      name: 'automationId',
      required: false,
      type: String,
      description: 'One automation’s runs',
    }),
    ApiQuery({
      name: 'projectId',
      required: false,
      type: String,
      description: 'One project’s runs',
    }),
  );
}
