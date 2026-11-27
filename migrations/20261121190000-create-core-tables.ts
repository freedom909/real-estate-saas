
// migrations/20261121190000-create-core-tables.ts

import { QueryInterface, DataTypes } from "sequelize";

/**
 * Creates the remaining 14 MySQL business tables.
 *
 * Existing migrations are preserved:
 * - 20261102062352-create-calendar-slots.ts
 * - 20261121180000-create-bookings.ts
 *
 * No foreign keys are added here because the existing model
 * associations have not been confirmed as database constraints.
 */

async function createTableIfNotExists(
  queryInterface: QueryInterface,
  tableName: string,
  attributes: Record<string, any>
): Promise<void> {
  const exists = await queryInterface.tableExists(tableName);

  if (!exists) {
    await queryInterface.createTable(tableName, attributes);
    console.log(`[migration] created table: ${tableName}`);
  } else {
    console.log(`[migration] table already exists: ${tableName}`);
  }
}

async function dropTableIfExists(
  queryInterface: QueryInterface,
  tableName: string
): Promise<void> {
  const exists = await queryInterface.tableExists(tableName);

  if (exists) {
    await queryInterface.dropTable(tableName);
    console.log(`[migration] dropped table: ${tableName}`);
  }
}

export async function up(queryInterface: QueryInterface): Promise<void> {
  // ============================================================
  // 1. locations
  // ============================================================

  await createTableIfNotExists(queryInterface, "locations", {
    id: {
      type: DataTypes.STRING,
      primaryKey: true,
      allowNull: false,
    },
    name: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    country: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    postalCode: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    prefecture: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    city: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    town: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    address: {
      type: DataTypes.STRING,
      allowNull: false,
    },
  });

  // ============================================================
  // 2. categories
  // ============================================================

  await createTableIfNotExists(queryInterface, "categories", {
    id: {
      type: DataTypes.STRING,
      primaryKey: true,
      allowNull: false,
    },
    name: {
      type: DataTypes.STRING,
      allowNull: false,
    },
  });

  // ============================================================
  // 3. amenities
  // ============================================================

  await createTableIfNotExists(queryInterface, "amenities", {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
    },
    name: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    category: {
      type: DataTypes.STRING,
      allowNull: false,
    },
  });

  // ============================================================
  // 4. admin_users
  // ============================================================

  await createTableIfNotExists(queryInterface, "admin_users", {
    id: {
      type: DataTypes.STRING(50),
      primaryKey: true,
      allowNull: false,
    },
    email: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
    },
    name: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    role: {
      type: DataTypes.ENUM(
        "ADMIN",
        "SUPER_ADMIN",
        "MODERATOR"
      ),
      allowNull: false,
      defaultValue: "ADMIN",
    },
    avatar: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    immutable: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    lastLoginAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    createdAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    updatedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  });

  // ============================================================
  // 5. admin_notifications
  // ============================================================

  await createTableIfNotExists(
    queryInterface,
    "admin_notifications",
    {
      id: {
        type: DataTypes.STRING(50),
        primaryKey: true,
        allowNull: false,
      },
      adminId: {
        type: DataTypes.STRING(50),
        allowNull: false,
      },
      type: {
        type: DataTypes.ENUM(
          "INFO",
          "WARNING",
          "ERROR",
          "SUCCESS"
        ),
        allowNull: false,
        defaultValue: "INFO",
      },
      title: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      message: {
        type: DataTypes.TEXT,
        allowNull: false,
      },
      target: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      targetId: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      isRead: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
    }
  );

  // ============================================================
  // 6. system_settings
  // ============================================================

  await createTableIfNotExists(
    queryInterface,
    "system_settings",
    {
      id: {
        type: DataTypes.STRING(50),
        primaryKey: true,
        allowNull: false,
      },
      key: {
        type: DataTypes.STRING,
        allowNull: false,
        unique: true,
      },
      value: {
        type: DataTypes.TEXT,
        allowNull: false,
      },
      category: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "general",
      },
      description: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      updatedBy: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
    }
  );

  // ============================================================
  // 7. listings
  // ============================================================

  await createTableIfNotExists(queryInterface, "listings", {
    id: {
      type: DataTypes.STRING(50),
      primaryKey: true,
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM(
        "DRAFT",
        "PUBLISHED",
        "UNPUBLISHED",
        "SUSPENDED",
        "PENDING_REVIEW"
      ),
      allowNull: false,
      defaultValue: "DRAFT",
    },
    title: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    tenantId: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },
    ownerId: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },
    locationId: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },
    numOfBeds: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    numOfCustomers: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    numOfBathrooms: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    numOfRooms: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    pricePerNight: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      defaultValue: 1.0,
    },
    isFeatured: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    createdAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    updatedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    deletedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  });

  // ============================================================
  // 8. listing_ai_suggestions
  // ============================================================

  await createTableIfNotExists(
    queryInterface,
    "listing_ai_suggestions",
    {
      id: {
        type: DataTypes.STRING,
        primaryKey: true,
        allowNull: false,
      },
      listingId: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      type: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      prompt: {
        type: DataTypes.TEXT,
        allowNull: false,
      },
      suggestion: {
        type: DataTypes.TEXT,
        allowNull: false,
      },
      model: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      status: {
        type: DataTypes.ENUM(
          "PENDING",
          "APPROVED",
          "REJECTED",
          "ACCEPTED"
        ),
        allowNull: false,
        defaultValue: "PENDING",
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
    }
  );

  // ============================================================
  // 9. listing_amenities
  // ============================================================

  await createTableIfNotExists(
    queryInterface,
    "listing_amenities",
    {
      listingId: {
        type: DataTypes.STRING,
        primaryKey: true,
        allowNull: false,
      },
      amenityId: {
        type: DataTypes.UUID,
        primaryKey: true,
        allowNull: false,
      },
    }
  );

  // ============================================================
  // 10. listing_categories
  // ============================================================

  await createTableIfNotExists(
    queryInterface,
    "listing_categories",
    {
      listingId: {
        type: DataTypes.STRING,
        primaryKey: true,
        allowNull: false,
      },
      categoryId: {
        type: DataTypes.STRING,
        primaryKey: true,
        allowNull: false,
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
    }
  );

  // ============================================================
  // 11. pictures
  // ============================================================

  await createTableIfNotExists(queryInterface, "pictures", {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
      defaultValue: DataTypes.UUIDV4,
    },
    listingId: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },
    objectKey: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    mimeType: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    size: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    type: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    sortOrder: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    createdAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    updatedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  });

  // ============================================================
  // 12. carts
  // ============================================================

  await createTableIfNotExists(queryInterface, "carts", {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
      defaultValue: DataTypes.UUIDV4,
    },
    customerId: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    checkInDate: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    checkOutDate: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    price: {
      type: DataTypes.FLOAT,
      allowNull: false,
      defaultValue: 0,
    },
    createdAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    updatedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  });

  // ============================================================
  // 13. cart_items
  // ============================================================

  await createTableIfNotExists(queryInterface, "cart_items", {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
      defaultValue: DataTypes.UUIDV4,
    },
    cartId: {
      type: DataTypes.UUID,
      allowNull: false,
    },
    listingId: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    quantity: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    price: {
      type: DataTypes.FLOAT,
      allowNull: false,
      defaultValue: 0,
    },
    checkInDate: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    checkOutDate: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    createdAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    updatedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  });

  // ============================================================
  // 14. payments
  // ============================================================

  await createTableIfNotExists(queryInterface, "payments", {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
    },
    booking_id: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    customer_id: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    tenant_id: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    check_in_date: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    check_out_date: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    amount: {
      type: DataTypes.FLOAT,
      allowNull: false,
      defaultValue: 0,
    },
    status: {
      type: DataTypes.ENUM(
        "PENDING",
        "PROCESSING",
        "SUCCEEDED",
        "FAILED",
        "REFUNDED",
        "CANCELLED"
      ),
      allowNull: false,
      defaultValue: "PENDING",
    },
    cancel_reason: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    processed_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    completed_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    refunded_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    payment_intent_id: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    payment_provider: {
      type: DataTypes.ENUM("MOCK", "PAYPAY"),
      allowNull: false,
      defaultValue: "MOCK",
    },
    transaction_id: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    created_at: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    updated_at: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  });

  console.log("[migration] all 14 core tables processed.");
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  // Drop in reverse creation order.

  const tables = [
    "payments",
    "cart_items",
    "carts",
    "pictures",
    "listing_categories",
    "listing_amenities",
    "listing_ai_suggestions",
    "listings",
    "system_settings",
    "admin_notifications",
    "admin_users",
    "amenities",
    "categories",
    "locations",
  ];

  for (const table of tables) {
    await dropTableIfExists(queryInterface, table);
  }

  console.log("[migration] core tables rollback completed.");
}
