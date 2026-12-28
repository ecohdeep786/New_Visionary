import { ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { AccountPreferenceStore, WorkspacePreferenceError } from './account-preference.store';
import { accountPreferenceCommand, preferenceWorkspace, workspacePreferenceCommand } from './preference-contract';

@Injectable()
export class AccountPreferenceService {
  constructor(private readonly connection: WorkspaceRuntimeConnection, private readonly config: ConfigService) {}

  private get settingsEnabled() { return this.config.get('DATA_WORKSPACE_SETTINGS_ENABLED') === 'true'; }

  private requireSettings() {
    if (!this.settingsEnabled) throw new NotFoundException('Settings are unavailable.');
  }

  private async scoped<T>(operation: (store: AccountPreferenceStore) => Promise<T>) {
    try {
      const { client, identity } = this.connection.connect();
      return await operation(new AccountPreferenceStore(client, identity));
    } catch (error) {
      if (error instanceof WorkspacePreferenceError) {
        if (error.reason === 'workspace') throw new NotFoundException('This workspace is unavailable.');
        if (error.reason === 'activity') throw new NotFoundException('This activity is unavailable.');
        if (error.reason === 'account') throw new ForbiddenException('This account is unavailable.');
        throw new ConflictException({ code: 'revision_conflict', message: 'Your saved preferences changed. Check the latest values and try again.' });
      }
      throw new ServiceUnavailableException('Your saved preferences could not be checked.');
    }
  }

  read(uid: string) { return this.scoped(store => store.read(uid, this.settingsEnabled)); }

  select(uid: string, input: unknown) {
    const command = accountPreferenceCommand(input);
    if (command.kind === 'workspace') return this.scoped(store => store.select(uid, command, this.settingsEnabled));
    this.requireSettings();
    return this.scoped(store => store.updateSettings(uid, command));
  }

  readWorkspace(uid: string, id: string) {
    this.requireSettings();
    const workspaceId = preferenceWorkspace(id);
    return this.scoped(store => store.readWorkspace(uid, workspaceId));
  }

  updateWorkspace(uid: string, id: string, input: unknown) {
    this.requireSettings();
    const workspaceId = preferenceWorkspace(id);
    const command = workspacePreferenceCommand(input);
    return this.scoped(store => store.updateWorkspace(uid, workspaceId, command));
  }
}
