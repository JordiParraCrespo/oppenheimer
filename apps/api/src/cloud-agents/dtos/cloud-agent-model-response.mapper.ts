import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { CloudAgentModel } from '../application/cloud-agent-provider.port';
import type { CloudAgentModelResponseDto } from './cloud-agent-model.response.dto';

@Injectable()
export class CloudAgentModelResponseMapper
  implements ResponseMapper<CloudAgentModel, CloudAgentModelResponseDto>
{
  toResponse(model: CloudAgentModel): CloudAgentModelResponseDto {
    return { id: model.id, label: model.label };
  }
}
