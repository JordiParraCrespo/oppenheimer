import { Module, type Provider } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthzModule as AuthzKernelModule } from '@oppenheimer/backend-authz';
import { configKeySealer } from '@oppenheimer/backend-core';
import { sealingKeyBytes } from '../config/sealing-key';
import { GoogleConnectStateResolver } from './application/google-connect-state.resolver';
import {
  CALENDAR_CONNECTION_REPOSITORY,
  CALENDAR_EVENT_REPOSITORY,
  CALENDAR_PROVIDER,
  TOKEN_SEALER,
} from './calendar.di-tokens';
import { CalendarResource } from './calendar.resource';
import { ConnectGoogleCalendarCommandHandler } from './commands/connect-google-calendar/connect-google-calendar.command-handler';
import { ConnectGoogleCalendarHttpController } from './commands/connect-google-calendar/connect-google-calendar.http.controller';
import { CreateCalendarEventCommandHandler } from './commands/create-calendar-event/create-calendar-event.command-handler';
import { CreateCalendarEventHttpController } from './commands/create-calendar-event/create-calendar-event.http.controller';
import { DeleteCalendarEventCommandHandler } from './commands/delete-calendar-event/delete-calendar-event.command-handler';
import { DeleteCalendarEventHttpController } from './commands/delete-calendar-event/delete-calendar-event.http.controller';
import { RecordGoogleCalendarFindingsCommandHandler } from './commands/record-google-calendar-findings/record-google-calendar-findings.command-handler';
import { RemoveGoogleCalendarConnectionCommandHandler } from './commands/remove-google-calendar-connection/remove-google-calendar-connection.command-handler';
import { RemoveGoogleCalendarConnectionHttpController } from './commands/remove-google-calendar-connection/remove-google-calendar-connection.http.controller';
import { StartGoogleCalendarConnectionCommandHandler } from './commands/start-google-calendar-connection/start-google-calendar-connection.command-handler';
import { StartGoogleCalendarConnectionHttpController } from './commands/start-google-calendar-connection/start-google-calendar-connection.http.controller';
import { UpdateCalendarEventCommandHandler } from './commands/update-calendar-event/update-calendar-event.command-handler';
import { UpdateCalendarEventHttpController } from './commands/update-calendar-event/update-calendar-event.http.controller';
import { CalendarConnectionMapper } from './database/calendar-connection.mapper';
import { CalendarConnectionOrmEntity } from './database/calendar-connection.orm-entity';
import { CalendarConnectionRepository } from './database/calendar-connection.repository';
import { CalendarEventMapper } from './database/calendar-event.mapper';
import { CalendarEventOrmEntity } from './database/calendar-event.orm-entity';
import { CalendarEventRepository } from './database/calendar-event.repository';
import { CalendarConnectionResponseMapper } from './dtos/calendar-connection-response.mapper';
import { CalendarEventResponseMapper } from './dtos/calendar-event-response.mapper';

import { GoogleCalendarGateway } from './infrastructure/google-calendar.gateway';
import { FindCalendarEventQueryHandler } from './queries/find-calendar-event/find-calendar-event.query-handler';
import { FindCalendarEventsHttpController } from './queries/find-calendar-events/find-calendar-events.http.controller';
import { FindCalendarEventsQueryHandler } from './queries/find-calendar-events/find-calendar-events.query-handler';
import { FindCalendarEventsPageHttpController } from './queries/find-calendar-events-page/find-calendar-events-page.http.controller';
import { FindCalendarEventsPageQueryHandler } from './queries/find-calendar-events-page/find-calendar-events-page.query-handler';
import { FindGoogleCalendarConnectionQueryHandler } from './queries/find-google-calendar-connection/find-google-calendar-connection.query-handler';
import { FindGoogleCalendarConnectionsHttpController } from './queries/find-google-calendar-connections/find-google-calendar-connections.http.controller';
import { FindGoogleCalendarConnectionsQueryHandler } from './queries/find-google-calendar-connections/find-google-calendar-connections.query-handler';
import { FindGoogleCalendarEventsHttpController } from './queries/find-google-calendar-events/find-google-calendar-events.http.controller';
import { FindGoogleCalendarEventsQueryHandler } from './queries/find-google-calendar-events/find-google-calendar-events.query-handler';

const httpControllers = [
  FindCalendarEventsHttpController,
  FindCalendarEventsPageHttpController,
  CreateCalendarEventHttpController,
  UpdateCalendarEventHttpController,
  DeleteCalendarEventHttpController,
  FindGoogleCalendarConnectionsHttpController,
  StartGoogleCalendarConnectionHttpController,
  ConnectGoogleCalendarHttpController,
  RemoveGoogleCalendarConnectionHttpController,
  FindGoogleCalendarEventsHttpController,
];

const commandHandlers: Provider[] = [
  CreateCalendarEventCommandHandler,
  UpdateCalendarEventCommandHandler,
  DeleteCalendarEventCommandHandler,
  StartGoogleCalendarConnectionCommandHandler,
  ConnectGoogleCalendarCommandHandler,
  RemoveGoogleCalendarConnectionCommandHandler,
  RecordGoogleCalendarFindingsCommandHandler,
];
const queryHandlers: Provider[] = [
  FindCalendarEventsQueryHandler,
  FindCalendarEventsPageQueryHandler,
  FindCalendarEventQueryHandler,
  FindGoogleCalendarConnectionQueryHandler,
  FindGoogleCalendarConnectionsQueryHandler,
  FindGoogleCalendarEventsQueryHandler,
];

/**
 * Plan's calendar: the workspace's own events, and a person's Google accounts
 * (up to five) read through to Google and never stored. Task due dates and
 * automation runs are the console's to place beside them, from the modules that
 * own them.
 */
@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([CalendarEventOrmEntity, CalendarConnectionOrmEntity]),
    AuthzKernelModule.forFeature([CalendarResource]),
  ],
  controllers: [...httpControllers],
  providers: [
    ...commandHandlers,
    ...queryHandlers,
    CalendarEventMapper,
    CalendarEventResponseMapper,
    CalendarConnectionMapper,
    CalendarConnectionResponseMapper,
    GoogleConnectStateResolver,
    { provide: CALENDAR_EVENT_REPOSITORY, useClass: CalendarEventRepository },
    { provide: CALENDAR_CONNECTION_REPOSITORY, useClass: CalendarConnectionRepository },
    { provide: CALENDAR_PROVIDER, useClass: GoogleCalendarGateway },
    configKeySealer(TOKEN_SEALER, {
      configKey: 'calendar.tokenKey',
      envName: 'CALENDAR_TOKEN_KEY',
      keyOf: sealingKeyBytes,
    }),
  ],
})
export class CalendarModule {}
