import { Injectable } from '@nestjs/common';
import type { ChatgptDeviceCode } from '../infrastructure/chatgpt-auth.port';
import {
  ChatgptLoginResponseDto,
  ChatgptLoginStatusResponseDto,
} from './chatgpt-login.response.dto';

/** What the console is answered while a person signs in to ChatGPT. */
@Injectable()
export class ChatgptSignInResponseMapper {
  /** What the console gets to show a started sign-in: never the device code's own id, except sealed. */
  toLoginResponse(
    flowId: string,
    code: ChatgptDeviceCode,
    expiresAt: Date,
  ): ChatgptLoginResponseDto {
    const dto = new ChatgptLoginResponseDto();
    dto.flowId = flowId;
    dto.userCode = code.userCode;
    dto.verificationUrl = code.verificationUrl;
    dto.intervalSeconds = code.intervalSeconds;
    dto.expiresAt = expiresAt.toISOString();
    return dto;
  }

  toLoginStatusResponse(connected: boolean): ChatgptLoginStatusResponseDto {
    const dto = new ChatgptLoginStatusResponseDto();
    dto.status = connected ? 'connected' : 'pending';
    return dto;
  }
}
