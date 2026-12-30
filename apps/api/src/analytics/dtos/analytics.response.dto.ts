import {
  analyticsBySourceSchema,
  analyticsModelSchema,
  analyticsModelSourceSchema,
  analyticsModelSourcesSchema,
  analyticsResponseSchema,
  analyticsSourceFiguresSchema,
  analyticsToolSchema,
  analyticsTotalsSchema,
} from '@oppenheimer/api-contracts/analytics';
import { createZodDto } from 'nestjs-zod';

/** The figures every row of Analytics carries. */
export class AnalyticsTotalsDto extends createZodDto(analyticsTotalsSchema) {}

/** One source's spend over the range, in the sessions' token convention. */
export class AnalyticsSourceFiguresDto extends createZodDto(analyticsSourceFiguresSchema) {}

/** The range's spend split by where it came from. */
export class AnalyticsBySourceDto extends createZodDto(analyticsBySourceSchema) {}

/** One source's part of a model's work. */
export class AnalyticsModelSourceDto extends createZodDto(analyticsModelSourceSchema) {}

/** A model's work split by source. */
export class AnalyticsModelSourcesDto extends createZodDto(analyticsModelSourcesSchema) {}

/** One model's tokens. */
export class AnalyticsModelDto extends createZodDto(analyticsModelSchema) {}

/** One tool's calls. */
export class AnalyticsToolDto extends createZodDto(analyticsToolSchema) {}

/** A person's analytics over a range. */
export class AnalyticsResponseDto extends createZodDto(analyticsResponseSchema) {}
