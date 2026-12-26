import { applyDecorators } from '@nestjs/common';
import { ApiQuery } from '@nestjs/swagger';

/** The days a calendar read covers, as Swagger shows them. */
export function ApiDayRangeQuery() {
  return applyDecorators(
    ApiQuery({
      name: 'from',
      required: true,
      type: String,
      format: 'date',
      description: 'The first day.',
    }),
    ApiQuery({
      name: 'to',
      required: true,
      type: String,
      format: 'date',
      description: 'The last day, included.',
    }),
  );
}
