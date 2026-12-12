
 // src/core/shared/infrastructure/outbox/outbox.repository.ts

import { randomUUID } from "node:crypto";

import {
  getSequelizeTransaction,
} from "@/core/shared/infrastructure/transaction/sequelize-transaction-context";

import OutboxEventModel from "./outbox-event.model";

import {
  IOutboxRepository,
  OutboxEventCreationAttributes,
} from "./outbox.types";

export class OutboxRepository implements IOutboxRepository {
  async create(
    event: OutboxEventCreationAttributes
  ): Promise<void> {
    await OutboxEventModel.create(
      {
        ...event,
        id: randomUUID(),
        status: "PENDING",
        retryCount: 0,
        nextAttemptAt: null,
        lockedUntil: null,
        createdAt: new Date(),
        publishedAt: null,
        lastError: null,
      },
      {
        transaction: getSequelizeTransaction(),
      }
    );
  }
}
