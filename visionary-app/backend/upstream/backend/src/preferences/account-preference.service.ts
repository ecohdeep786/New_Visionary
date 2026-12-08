import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { AccountPreferenceStore, WorkspacePreferenceError } from './account-preference.store';

function selection(input: unknown) {
  const value = input as { version?: unknown; commandId?: unknown; expectedRevision?: unknown; payload?: { lastWorkspaceId?: unknown } } | null;
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 4 || value.version !== 1 ||
      typeof value.commandId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value.commandId) ||
      typeof value.expectedRevision !== 'number' || !Number.isInteger(value.expectedRevision) ||
      value.expectedRevision < 0 || value.expectedRevision >= 2147483647 ||
      !value.payload || typeof value.payload !== 'object' || Object.keys(value.payload).length !== 1 ||
      typeof value.payload.lastWorkspaceId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value.payload.lastWorkspaceId)) {
    throw new BadRequestException('Invalid workspace selection.');
  }
  return { commandId: value.commandId, expectedRevision: value.expectedRevision, workspaceId: value.payload.lastWorkspaceId };
}

@Injectable()
export class AccountPreferenceService {
  constructor(private readonly connection: WorkspaceRuntimeConnection) {}

  private async scoped<T>(operation: (store: AccountPreferenceStore) => Promise<T>) {
    try {
      const { client, identity } = this.connection.connect();
      return await operation(new AccountPreferenceStore(client, identity));
    } catch (error) {
      if (error instanceof WorkspacePreferenceError) {
        if (error.reason === 'workspace') throw new NotFoundException('This workspace is unavailable.');
        if (error.reason === 'account') throw new ForbiddenException('This account is unavailable.');
        throw new ConflictException('Your workspace preference changed. Check the saved workspace and try again.');
      }
      throw new ServiceUnavailableException('Your saved workspace could not be checked.');
    }
  }

  read(uid: string) { return this.scoped(store => store.read(uid)); }

  select(uid: string, input: unknown) {
    const command = selection(input);
    return this.scoped(store => store.select(uid, command));
  }
}
