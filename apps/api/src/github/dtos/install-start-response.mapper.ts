import type { InstallStartResponseDto } from './install-start.response.dto';

/** What starting an install hands the browser: the App's page, and the state it brings back. */
interface InstallStart {
  url: string;
  state: string;
  expiresAt: Date;
}

export class InstallStartResponseMapper {
  static toResponse(started: InstallStart): InstallStartResponseDto {
    return { ...started, expiresAt: started.expiresAt.toISOString() };
  }
}
