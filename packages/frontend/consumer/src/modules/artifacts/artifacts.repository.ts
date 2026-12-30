import {
  type ArtifactResponseDto,
  type ArtifactSummaryResponseDto,
  heyApiSdk,
  type SharedArtifactResponseDto,
} from '@oppenheimer/api-client';
import { callApi } from '@oppenheimer/frontend-core/kernel';
import { injectable } from 'inversify';
import type { ArtifactEntity, ArtifactSummary, SharedArtifact } from './artifact.entity';
import { ArtifactsErrors } from './artifacts.errors';

function toSummary(dto: ArtifactSummaryResponseDto): ArtifactSummary {
  return {
    id: dto.id,
    botId: dto.botId,
    title: dto.title,
    format: dto.format,
    length: dto.length,
    shareSlug: dto.shareSlug,
    sharedAt: dto.sharedAt ? new Date(dto.sharedAt) : null,
    createdAt: new Date(dto.createdAt),
    updatedAt: new Date(dto.updatedAt),
  };
}

function toEntity(dto: ArtifactResponseDto): ArtifactEntity {
  return { ...toSummary(dto), content: dto.content };
}

/** The workspace's artifacts (`/v1/artifacts`): read and deleted here, published by bots. */
@injectable()
export class ArtifactsRepository {
  /** Every artifact of the workspace, last changed first, without its page. */
  findAll(): Promise<ArtifactSummary[]> {
    return callApi(ArtifactsErrors.FETCH_ARTIFACTS_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findArtifacts());
      return data.map(toSummary);
    });
  }

  findOne(id: string): Promise<ArtifactEntity> {
    return callApi(ArtifactsErrors.FETCH_ARTIFACT_FAILED, async (api) =>
      toEntity(await api.body(heyApiSdk.findArtifact({ path: { id } }))),
    );
  }

  /** Opens the page's public link, or answers the one it has. */
  share(id: string): Promise<ArtifactEntity> {
    return callApi(ArtifactsErrors.SHARE_ARTIFACT_FAILED, async (api) =>
      toEntity(await api.body(heyApiSdk.shareArtifact({ path: { id } }))),
    );
  }

  /** Closes the page's public link; its address opens nothing after. */
  unshare(id: string): Promise<void> {
    return callApi(ArtifactsErrors.UNSHARE_ARTIFACT_FAILED, async (api) => {
      await api.result(heyApiSdk.unshareArtifact({ path: { id } }));
    });
  }

  /** What a public link opens; no account needed. */
  findShared(slug: string): Promise<SharedArtifact> {
    return callApi(ArtifactsErrors.FETCH_SHARED_ARTIFACT_FAILED, async (api) => {
      const dto: SharedArtifactResponseDto = await api.body(
        heyApiSdk.findSharedArtifact({ body: { slug } }),
      );
      return { ...dto, updatedAt: new Date(dto.updatedAt) };
    });
  }

  delete(id: string): Promise<void> {
    return callApi(ArtifactsErrors.DELETE_ARTIFACT_FAILED, async (api) => {
      await api.result(heyApiSdk.deleteArtifact({ path: { id } }));
    });
  }
}
