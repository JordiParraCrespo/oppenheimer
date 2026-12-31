import { Injectable } from '@nestjs/common';
import type { WatchedSubject } from '../domain/watched-subject.types';
import type { WatchedSubjectsPort } from './watched-subjects.port';

/**
 * Hands a source's question to the one reader the running application contributed
 * (`InboundEventsModule.contributeWatchedSubjects`). With none it throws: an empty
 * answer would read as "nobody is watching", and a source would drop its mail,
 * its messages and its marks without a word.
 */
@Injectable()
export class WatchedSubjectsRegistry implements WatchedSubjectsPort {
  private reader: WatchedSubjectsPort | null = null;

  register(reader: WatchedSubjectsPort): void {
    if (this.reader && this.reader !== reader) {
      // allow(plain-error): two modules wired as the reader stop the start, before any client
      throw new Error('Two readers were contributed for the watched subjects');
    }
    this.reader = reader;
  }

  async findWatchedSubjects(
    ...question: Parameters<WatchedSubjectsPort['findWatchedSubjects']>
  ): Promise<WatchedSubject[]> {
    // allow(plain-error): a wiring fault no client can act on; AutomationsModule always contributes the reader
    if (!this.reader) throw new Error('No reader was contributed for the watched subjects');
    return this.reader.findWatchedSubjects(...question);
  }
}
