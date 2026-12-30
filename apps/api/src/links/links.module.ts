import { Module } from '@nestjs/common';
import { CacheParkedFileAdapter } from './infrastructure/cache-parked-file.adapter';
import { InProcessLinkReplies } from './infrastructure/in-process-link-replies.adapter';
import { InProcessLinkStreams } from './infrastructure/in-process-link-streams.adapter';
import { InProcessLinkRegistry } from './infrastructure/link-registry.adapter';
import {
  LINK_REGISTRY,
  LINK_REPLIES,
  LINK_STREAMS,
  PARKED_FILES,
  STAGED_FILE_READER,
} from './links.di-tokens';

/**
 * Links: which host holds a live runner link, the replies and streams that come back
 * on it, and the files waiting for a host to pull them. A leaf, so dependencies run
 * one way: it names no feature and owns no table, and imports no other module's code.
 *
 * A module that asks something of a host declares its own port and implements it with
 * a `relay-*.adapter.ts` in its own `infrastructure/`, over `LINK_REGISTRY` and
 * `LINK_REPLIES` or `LINK_STREAMS`. Binding those adapters here instead would make this
 * module import every feature that imports it. `relay/` registers the sockets it
 * accepts and settles what they answer.
 */
@Module({
  providers: [
    // A factory, so the registry's clock parameter is not mistaken for a dependency.
    { provide: LINK_REGISTRY, useFactory: () => new InProcessLinkRegistry() },
    { provide: PARKED_FILES, useClass: CacheParkedFileAdapter },
    // The same store: an upload is staged once, wherever it is for.
    { provide: STAGED_FILE_READER, useExisting: PARKED_FILES },
    // One instance: the folder lister waits on it, the relay's gateway settles it.
    { provide: LINK_REPLIES, useClass: InProcessLinkReplies },
    // One instance too: a bot turn reads its stream, the relay's gateway fills it.
    { provide: LINK_STREAMS, useClass: InProcessLinkStreams },
  ],
  exports: [LINK_REGISTRY, PARKED_FILES, STAGED_FILE_READER, LINK_REPLIES, LINK_STREAMS],
})
export class LinksModule {}
