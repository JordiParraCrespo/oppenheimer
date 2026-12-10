import { ContainerModule } from 'inversify';
import { TOKENS } from '../../di/tokens';
import { ArtifactsRepository } from './artifacts.repository';

export const ArtifactsModule = new ContainerModule(({ bind }) => {
  bind(TOKENS.ArtifactsRepository).to(ArtifactsRepository).inSingletonScope();
});
