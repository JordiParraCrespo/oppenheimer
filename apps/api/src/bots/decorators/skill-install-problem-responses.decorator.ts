import { applyDecorators } from '@nestjs/common';
import { ApiBody, ApiConsumes } from '@nestjs/swagger';
import { ApiProblemResponse } from '@oppenheimer/backend-core';

/**
 * The problems reading and installing a skill from elsewhere can answer with,
 * documented once and carried by each preview and install route: the bot, the
 * source, the package, and for an install the scan's acceptance, the source
 * moving since its preview, the name and the cap.
 */
export const SkillInstallProblemResponses = (install: boolean) =>
  applyDecorators(
    ApiProblemResponse({
      status: 404,
      description: 'Bot, or source, not found',
      code: ['BOTS_001', 'BOTS_058'],
    }),
    ApiProblemResponse({
      status: 422,
      description:
        'Not a source Oppenheimer reads, not an installable skill, or for an install: Install anyway not chosen, or no room',
      code: install ? ['BOTS_057', 'BOTS_061', 'BOTS_062', 'BOTS_040'] : ['BOTS_057', 'BOTS_061'],
    }),
    ApiProblemResponse({ status: 502, description: 'GitHub could not be read', code: 'BOTS_059' }),
    ApiProblemResponse({ status: 429, description: 'GitHub is busy', code: 'BOTS_060' }),
    ...(install
      ? [
          ApiProblemResponse({
            status: 409,
            description: 'The name is taken, or the source moved since its preview',
            code: ['BOTS_039', 'BOTS_063'],
          }),
        ]
      : []),
  );

/**
 * The multipart body of a skill's upload: the file, and for an install the
 * person's choices as JSON in one form field beside it.
 */
export const SkillUploadBody = (install: boolean) =>
  applyDecorators(
    ApiConsumes('multipart/form-data'),
    ApiBody({
      schema: {
        type: 'object',
        properties: {
          file: { type: 'string', format: 'binary' },
          ...(install
            ? {
                install: {
                  type: 'string',
                  description:
                    'JSON: `revision` (the preview’s), and optionally `name`, `description`, `userInvocable`, `modelInvocable`, `acceptFindings`.',
                },
              }
            : {}),
        },
        required: install ? ['file', 'install'] : ['file'],
      },
    }),
  );
