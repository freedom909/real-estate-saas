//migrations/20261212170000-create-outbox-events.ts

import { QueryInterface, DataTypes } from "sequelize";


const TABLE = "outbox_events";
const EVENT_ID_INDEX = "uq_outbox_events_event_id";

export async function up(queryInterface: QueryInterface): Promise<void> {
    const tableExists = await queryInterface.tableExists(TABLE);

    if (!tableExists) {
        await queryInterface.createTable(TABLE, {
            id: {
                type: DataTypes.STRING(36),
                primaryKey: true,
                allowNull: false,
            },
            event_id: {
                type: DataTypes.STRING(36),
                allowNull: false,
            },
            aggregate_type: {
                type: DataTypes.STRING(30),
                allowNull: false,
            },
            aggregate_id: {
                type: DataTypes.STRING(255),
                allowNull: false,
            },
            event_type: {
                type: DataTypes.STRING(100),
                allowNull: false,
            },
            tenant_id: {
                type: DataTypes.STRING(255),
                allowNull: false,
            },
            customer_id: {
                type: DataTypes.STRING(255),
                allowNull: true,
            },
            actor_user_id: {
                type: DataTypes.STRING(255),
                allowNull: true,
            },
            correlation_id: {
                type: DataTypes.STRING(255),
                allowNull: true,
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
            retry_count: {
                type: DataTypes.INTEGER,
                allowNull: false,
                defaultValue: 0,
            },
            next_attempt_at: {
                type: DataTypes.DATE,
                allowNull: true,
            },
            locked_until: {
                type: DataTypes.DATE,
                allowNull: true,
            },
            created_at: {
                type: DataTypes.DATE,
                allowNull: false,
            },
            published_at: {
                type: DataTypes.DATE,
                allowNull: true,
            },
            last_error: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
        });

        console.log("[migration] created table: outbox_events");
    }

    const indexes = await queryInterface.showIndex(TABLE);

    const indexExists = (
        indexes as Array<{ name?: string }>
    ).some(
        (index) => index.name === EVENT_ID_INDEX
    );

    if (!indexExists) {
        await queryInterface.addIndex(TABLE, ["event_id"], {
            unique: true,
            name: EVENT_ID_INDEX,
        });
    }

    console.log("[migration] outbox_events migration completed");
}

export async function down(queryInterface: QueryInterface): Promise<void> {
    const tableExists = await queryInterface.tableExists(TABLE);

    if (tableExists) {
        await queryInterface.dropTable(TABLE);
    }
}
