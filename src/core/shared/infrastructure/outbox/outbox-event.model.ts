//src/core/shared/infrastructure/outbox/outbox-event.model.ts


// src/core/shared/infrastructure/outbox/outbox-event.model.ts

import {
  DataTypes,
  Model,
  Optional,
  Sequelize,
} from "sequelize";

import {
  OutboxEventAttributes,
  OutboxStatus,
} from "./outbox.types";

type OutboxModelCreationAttributes = Optional<
  OutboxEventAttributes,
  | "id"
  | "status"
  | "retryCount"
  | "nextAttemptAt"
  | "lockedUntil"
  | "publishedAt"
  | "lastError"
>;

export class OutboxEventModel
  extends Model<
    OutboxEventAttributes,
    OutboxModelCreationAttributes
  >
  implements OutboxEventAttributes
{
  public id!: string;
  public eventId!: string;

  public aggregateType!: "BOOKING" | "PAYMENT";
  public aggregateId!: string;
  public eventType!: string;

  public tenantId!: string;
  public customerId!: string | null;
  public actorUserId!: string | null;
  public correlationId!: string | null;

  public payload!: Record<string, unknown>;

  public status!: OutboxStatus;
  public retryCount!: number;

  public nextAttemptAt!: Date | null;
  public lockedUntil!: Date | null;

  public createdAt!: Date;
  public publishedAt!: Date | null;
  public lastError!: string | null;
}

/**
 * Initialize OutboxEventModel with the supplied Sequelize instance.
 *
 * Production:
 *   initOutboxEventModel(sharedMySqlSequelize);
 *
 * Integration tests:
 *   initOutboxEventModel(testSqliteSequelize);
 */
export function initOutboxEventModel(
  sequelizeInstance: Sequelize
): typeof OutboxEventModel {
  if (OutboxEventModel.sequelize) {
    if (OutboxEventModel.sequelize !== sequelizeInstance) {
      throw new Error(
        "OutboxEventModel has already been initialized with another Sequelize instance."
      );
    }

    return OutboxEventModel;
  }

  OutboxEventModel.init(
    {
      id: {
        type: DataTypes.STRING(36),
        primaryKey: true,
        allowNull: false,
      },

      eventId: {
        type: DataTypes.STRING(36),
        allowNull: false,
        unique: true,
        field: "event_id",
      },

      aggregateType: {
        type: DataTypes.STRING(30),
        allowNull: false,
        field: "aggregate_type",
      },

      aggregateId: {
        type: DataTypes.STRING(255),
        allowNull: false,
        field: "aggregate_id",
      },

      eventType: {
        type: DataTypes.STRING(100),
        allowNull: false,
        field: "event_type",
      },

      tenantId: {
        type: DataTypes.STRING(255),
        allowNull: false,
        field: "tenant_id",
      },

      customerId: {
        type: DataTypes.STRING(255),
        allowNull: true,
        field: "customer_id",
      },

      actorUserId: {
        type: DataTypes.STRING(255),
        allowNull: true,
        field: "actor_user_id",
      },

      correlationId: {
        type: DataTypes.STRING(255),
        allowNull: true,
        field: "correlation_id",
      },

      payload: {
        type: DataTypes.JSON,
        allowNull: false,
      },

      status: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: "PENDING",
      },

      retryCount: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        field: "retry_count",
      },

      nextAttemptAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: "next_attempt_at",
      },

      lockedUntil: {
        type: DataTypes.DATE,
        allowNull: true,
        field: "locked_until",
      },

      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        field: "created_at",
      },

      publishedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: "published_at",
      },

      lastError: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: "last_error",
      },
    },
    {
      sequelize: sequelizeInstance,
      tableName: "outbox_events",
      timestamps: false,
      underscored: true,
    }
  );

  return OutboxEventModel;
}

export default OutboxEventModel;
