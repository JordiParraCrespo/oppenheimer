import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { CalendarEventNotFoundError } from '../../application/calendar-errors.factory';
import { CALENDAR_EVENT_REPOSITORY } from '../../calendar.di-tokens';
import type { CalendarEventRepositoryPort } from '../../database/calendar-event.repository.port';
import { DeleteCalendarEventCommand } from './delete-calendar-event.command';

@CommandHandler(DeleteCalendarEventCommand)
export class DeleteCalendarEventCommandHandler
  implements ICommandHandler<DeleteCalendarEventCommand, AggregateID>
{
  constructor(
    @Inject(CALENDAR_EVENT_REPOSITORY)
    private readonly events: CalendarEventRepositoryPort,
  ) {}

  async execute({ scope, eventId }: DeleteCalendarEventCommand): Promise<AggregateID> {
    const found = await this.events.findOneById(scope, eventId);
    if (found.isNone())
      throw new CalendarEventNotFoundError({ detail: `No event with id ${eventId}` });
    const event = found.unwrap();
    await this.events.delete(event);
    return event.id;
  }
}
