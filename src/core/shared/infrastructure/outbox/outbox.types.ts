// src/core/shared/infrastructure/outbox/outbox.types.ts

export type OutboxAggregateType = "BOOKING" | "PAYMENT";

export type OutboxStatus =
  | "PENDING"
  | "PROCESSING"
  | "PUBLISHED"
  | "FAILED";

export interface OutboxEventInput {
  eventId: string;
  aggregateType: OutboxAggregateType;
  aggregateId: string;
  eventType: string;

  tenantId: string;
  customerId?: string | null;
  actorUserId?: string | null;
  correlationId?: string | null;

  payload: Record<string, unknown>;
}

export interface OutboxEventAttributes extends OutboxEventInput {
  id: string;
  status: OutboxStatus;
  retryCount: number;
  nextAttemptAt: Date | null;
  lockedUntil: Date | null;
  createdAt: Date;
  publishedAt: Date | null;
  lastError: string | null;
}

export type OutboxEventCreationAttributes = Omit<
  OutboxEventAttributes,
  | "id"
  | "status"
  | "retryCount"
  | "nextAttemptAt"
  | "lockedUntil"
  | "createdAt"
  | "publishedAt"
  | "lastError"
>;

export interface IOutboxRepository {
  create(
    event: OutboxEventCreationAttributes
  ): Promise<void>;
}