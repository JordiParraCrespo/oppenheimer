import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { HostsModule } from '../../../hosts/hosts.module';
import { LinksModule } from '../../../links/links.module';
import { SessionsModule } from '../../sessions.module';
import { RunHostCommandCommandHandler } from './commands/run-host-command/run-host-command.command-handler';
import { SetHostSettingsCommandHandler } from './commands/set-host-settings/set-host-settings.command-handler';
import { UpdateHostPreferencesCommandHandler } from './commands/update-host-preferences/update-host-preferences.command-handler';
import { UpdateHostPreferencesHttpController } from './commands/update-host-preferences/update-host-preferences.http.controller';
import { UseHostBrowserCommandHandler } from './commands/use-host-browser/use-host-browser.command-handler';
import { UseHostComputerCommandHandler } from './commands/use-host-computer/use-host-computer.command-handler';
import { HOST_BROWSER, HOST_COMPUTER, HOST_EXEC, HOST_FOLDERS } from './host-access.di-tokens';
import { RelayHostBrowserAdapter } from './infrastructure/relay-host-browser.adapter';
import { RelayHostComputerAdapter } from './infrastructure/relay-host-computer.adapter';
import { RelayHostExecAdapter } from './infrastructure/relay-host-exec.adapter';
import { RelayHostFoldersAdapter } from './infrastructure/relay-host-folders.adapter';
import { FindHostFoldersHttpController } from './queries/find-host-folders/find-host-folders.http.controller';
import { FindHostFoldersQueryHandler } from './queries/find-host-folders/find-host-folders.query-handler';
import { FindHostPreferencesHttpController } from './queries/find-host-preferences/find-host-preferences.http.controller';
import { FindHostPreferencesQueryHandler } from './queries/find-host-preferences/find-host-preferences.query-handler';
import { SearchHostFoldersHttpController } from './queries/search-host-folders/search-host-folders.http.controller';
import { SearchHostFoldersQueryHandler } from './queries/search-host-folders/search-host-folders.query-handler';

/**
 * What a person or a bot does on a host outside any session: pick a folder, change its settings,
 * run a command, use its screen or its browser.
 */
@Module({
  imports: [
    CqrsModule,
    // `HOST_ACCESS` and `HOST_SETTINGS`: whether the caller may use the host, and its switches.
    HostsModule,
    // The runner link that the host is asked over.
    LinksModule,
    // The parent: the folders of the caller's own sessions. It never imports this module.
    SessionsModule,
  ],
  controllers: [
    UpdateHostPreferencesHttpController,
    FindHostFoldersHttpController,
    FindHostPreferencesHttpController,
    SearchHostFoldersHttpController,
  ],
  providers: [
    RunHostCommandCommandHandler,
    SetHostSettingsCommandHandler,
    UpdateHostPreferencesCommandHandler,
    UseHostBrowserCommandHandler,
    UseHostComputerCommandHandler,
    FindHostFoldersQueryHandler,
    FindHostPreferencesQueryHandler,
    SearchHostFoldersQueryHandler,
    { provide: HOST_BROWSER, useClass: RelayHostBrowserAdapter },
    { provide: HOST_COMPUTER, useClass: RelayHostComputerAdapter },
    { provide: HOST_EXEC, useClass: RelayHostExecAdapter },
    { provide: HOST_FOLDERS, useClass: RelayHostFoldersAdapter },
  ],
})
export class HostAccessModule {}
