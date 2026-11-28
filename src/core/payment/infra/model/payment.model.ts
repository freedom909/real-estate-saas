// src/core/payment/infra/model/payment.model.ts

import {
    DataTypes,
    ENUM,
    Model,
    Optional
} from "sequelize";

import { PaymentStatus } from "../../domain/value-object/payment.status";
import { sequelize } from "@/infrastructure/config/seq";
import { PaymentProvider } from "../../domain/entity/payment.entity";

export interface PaymentAttributes {

    id: string;

    bookingId: string;

    customerId: string;

    tenantId: string;

    checkInDate: Date;
    checkOutDate: Date;

    amount: number;

    status: PaymentStatus;

    cancelReason?: string | null;

    processedAt?: Date | null;
    paymentProvider: PaymentProvider;
    transactionId: string;
    completedAt?: Date | null;

    refundedAt?: Date | null;
    paymentIntentId?: string | null;
    merchantPaymentId?: string | null;
    paypayCodeId?: string | null;
    redirectUrl?: string | null;
    createdAt: Date;

    updatedAt: Date;
}

export interface PaymentCreationAttributes
    extends Optional<
        PaymentAttributes,
        | "cancelReason"
        | "processedAt"
        | "completedAt"
        | "refundedAt"
        | "paymentIntentId"
        | "createdAt"
        | "updatedAt"
        | "merchantPaymentId"
        | "paypayCodeId"
        | "redirectUrl"

    > { }

export class PaymentModel extends Model<PaymentAttributes, PaymentCreationAttributes>
    implements PaymentAttributes {

    public paymentProvider!: PaymentProvider;
    public transactionId!: string;
    public id!: string;

    public bookingId!: string;

    public customerId!: string;

    public tenantId!: string;

    public checkInDate!: Date;
    public checkOutDate!: Date;

    public amount!: number;

    public status!: PaymentStatus;

    public cancelReason!: string | null;

    public processedAt!: Date | null;

    public completedAt!: Date | null;

    public refundedAt!: Date | null;
    public paymentIntentId!: string | null;
    public merchantPaymentId!: string | null;
    public paypayCodeId!: string | null;
    public redirectUrl!: string | null;
    public readonly createdAt!: Date;

    public readonly updatedAt!: Date;

}

PaymentModel.init(
    {
        id: {
            type: DataTypes.UUID,
            primaryKey: true,
            allowNull: false,
        },

        bookingId: {
            type: DataTypes.STRING,
            allowNull: false,
            field: 'booking_id', // Explicitly map to snake_case
        },

        customerId: {
            type: DataTypes.STRING,
            allowNull: false,
            field: 'customer_id', // Explicitly map to snake_case
        },

        tenantId: {
            type: DataTypes.STRING,
            allowNull: false,
            field: 'tenant_id', // Explicitly map to snake_case
        },

        checkInDate: {
            type: DataTypes.DATE,
            allowNull: false,
            field: 'check_in_date',
        },

        checkOutDate: {
            type: DataTypes.DATE,
            allowNull: false,
            field: 'check_out_date',
        },

        amount: {
             type: DataTypes.DECIMAL(10, 0),
            allowNull: false,
            defaultValue: 0,
        },

        createdAt: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW, // Sequelize will map this to 'created_at' due to underscored: true
        },

        updatedAt: {
            type: DataTypes.DATE,
            allowNull: false,
            // Sequelize will map this to 'updated_at' due to underscored: true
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

        cancelReason: {
            type: DataTypes.STRING,
            allowNull: true,
            field: 'cancel_reason', // Explicitly map to snake_case
        },

        processedAt: {
            type: DataTypes.DATE,
            allowNull: true,
            field: 'processed_at', // Explicitly map to snake_case
        },

        completedAt: {
            type: DataTypes.DATE,
            allowNull: true,
            field: 'completed_at', // Explicitly map to snake_case
        },

        refundedAt: {
            type: DataTypes.DATE,
            allowNull: true,
            field: 'refunded_at', // Explicitly map to snake_case
        },

        paymentIntentId: {
            type: DataTypes.STRING,
            allowNull: true,
            field: 'payment_intent_id',
        },

        merchantPaymentId: {
            type: DataTypes.STRING(100),
            allowNull: true,
            field: 'merchant_payment_id',
        },
        paypayCodeId: {
            type: DataTypes.STRING(255),
            allowNull: true,
            field: 'paypay_code_id',
        },
        redirectUrl: {
            type: DataTypes.TEXT,
            allowNull: true,
            field: 'redirect_url',
        },
        paymentProvider: {
            type: DataTypes.ENUM("MOCK", "PAYPAY"),
            allowNull: false,
            defaultValue: "MOCK",
            field: "payment_provider"
        },

        transactionId: {
            type: DataTypes.STRING,
            allowNull: false,
            field: 'transaction_id'
        },
    },

    {
        sequelize,
        tableName: "payments",
        timestamps: true,
        underscored: true, // This will automatically map camelCase attributes to snake_case columns
    }
);

export default PaymentModel;