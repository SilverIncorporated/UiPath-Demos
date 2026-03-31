import { UiPath } from '@uipath/uipath-typescript/core';
import { Entities } from '@uipath/uipath-typescript/entities';

import type { AppConfig } from './config.js';
import type { RelayCommand } from './types.js';

type RelayExecutionResult = {
  entityId: string;
  data: unknown;
};

export class UiPathRelay {
  private readonly entities: Entities;

  private readonly entityIdByName = new Map<string, string>();

  public constructor(config: AppConfig) {
    const sdk = new UiPath({
      baseUrl: config.uipathBaseUrl,
      orgName: config.uipathOrgName,
      tenantName: config.uipathTenantName,
      secret: config.uipathPat,
    });

    this.entities = new Entities(sdk);
  }

  public async execute(command: RelayCommand): Promise<RelayExecutionResult> {
    const entityId = await this.resolveEntityId(command);

    switch (command.command) {
      case 'GET': {
        if (!command.recordId) {
          throw new Error('GET requires `recordId`');
        }

        return {
          entityId,
          data: await this.entities.getRecordById(entityId, command.recordId, command.options),
        };
      }

      case 'GET_MANY': {
        if (command.recordId) {
          throw new Error('GET_MANY does not accept `recordId`; use `GET` for single-record fetches');
        }

        return {
          entityId,
          data: await this.entities.getAllRecords(entityId, command.options),
        };
      }

      case 'CREATE': {
        if (!command.data) {
          throw new Error('CREATE requires `data`');
        }

        return {
          entityId,
          data: await this.entities.insertRecordById(entityId, command.data, command.options),
        };
      }

      case 'UPDATE': {
        if (!command.recordId) {
          throw new Error('UPDATE requires `recordId`');
        }

        if (!command.data) {
          throw new Error('UPDATE requires `data`');
        }

        return {
          entityId,
          data: await this.entities.updateRecordById(
            entityId,
            command.recordId,
            command.data,
            command.options,
          ),
        };
      }

      case 'DELETE': {
        const recordIds = command.recordIds ?? (command.recordId ? [command.recordId] : []);

        if (recordIds.length === 0) {
          throw new Error('DELETE requires `recordId` or `recordIds`');
        }

        return {
          entityId,
          data: await this.entities.deleteRecordsById(entityId, recordIds, command.options),
        };
      }

      default: {
        const commandValue: never = command.command;
        throw new Error(`Unsupported command: ${commandValue}`);
      }
    }
  }

  private async resolveEntityId(command: RelayCommand): Promise<string> {
    if (command.entityId) {
      return command.entityId;
    }

    const entityTypeName = command.entityTypeName;

    if (!entityTypeName) {
      throw new Error('command requires `entityId` or `entityTypeName`');
    }

    const cachedEntityId = this.entityIdByName.get(entityTypeName);

    if (cachedEntityId) {
      return cachedEntityId;
    }

    const entities = await this.entities.getAll();
    const matchedEntity = entities.find(
      (entity) => entity.name === entityTypeName || entity.displayName === entityTypeName,
    );

    if (!matchedEntity) {
      throw new Error(`Unable to resolve entity type \`${entityTypeName}\``);
    }

    this.entityIdByName.set(matchedEntity.name, matchedEntity.id);
    this.entityIdByName.set(matchedEntity.displayName, matchedEntity.id);

    return matchedEntity.id;
  }
}
