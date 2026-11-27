
import { PaymentTransitionService } from "../service/paymentTransition.service";
import { randomUUID } from "crypto";
import { PaymentStatus } from "../value-object/payment.status";

export enum PaymentProvider {
  MOCK = "MOCK",
  PAYPAY = "PAYPAY",
}

export interface PaymentProps {
  id: string;
  bookingId: string;
  customerId: string;
  tenantId: string;

  dateRange: {
    checkInDate: Date;
    checkOutDate: Date;
  };
  paymentProvider: PaymentProvider;
  transactionId: string;
  amount: number;

  status: PaymentStatus;

  createdAt: Date;

  updatedAt?: Date;

  processedAt?: Date;

  completedAt?: Date;

  refundedAt?: Date;

  cancelReason?: string;
  paymentIntentId?: string;
  merchantPaymentId?: string | null;
  paypayCodeId?: string | null;
  redirectUrl?: string | null;
}

export class Payment {

  private constructor(private props: PaymentProps) { }
  private static validateAmount(amount: number): void {
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new Error("Payment amount must be a positive integer in JPY");
    }
  }
  static create(

    props: Omit<
      PaymentProps,
      | "status"
      | "createdAt"
      | "updatedAt"
      | "processedAt"
      | "completedAt"
      | "refundedAt"
      | "cancelReason"
      | "paymentProvider"
      | "transactionId"
    > & {
      paymentProvider?: PaymentProvider;
      transactionId?: string;
    }
  ): Payment {

    Payment.validateAmount(props.amount);
    return new Payment({
      ...props,
      status: PaymentStatus.PENDING,
      paymentProvider: props.paymentProvider ?? PaymentProvider.MOCK,
      transactionId: props.transactionId ?? `mock_${randomUUID()}`,
      createdAt: new Date(),
    });
  }

  static rehydrate(props: PaymentProps): Payment {
    Payment.validateAmount(props.amount);
    return new Payment(props);
  }

  // =====================
  // PENDING -> PROCESSING
  // =====================

  process(): void {

    PaymentTransitionService.ensureTransition(
      this.props.status,
      PaymentStatus.PROCESSING
    );

    this.props.status =
      PaymentStatus.PROCESSING;

    this.props.processedAt =
      new Date();

    this.props.updatedAt =
      new Date();
  }

  // =====================
  // PROCESSING -> SUCCEEDED
  // =====================

  succeed(): void {

    PaymentTransitionService.ensureTransition(
      this.props.status,
      PaymentStatus.SUCCEEDED
    );

    this.props.status =
      PaymentStatus.SUCCEEDED;

    this.props.completedAt =
      new Date();

    this.props.updatedAt =
      new Date();
  }

  // =====================
  // PROCESSING -> FAILED
  // =====================

  fail(): void {

    PaymentTransitionService.ensureTransition(
      this.props.status,
      PaymentStatus.FAILED
    );

    this.props.status =
      PaymentStatus.FAILED;

    this.props.updatedAt =
      new Date();
  }

  // =====================
  // SUCCEEDED -> REFUNDED
  // =====================

  refund(): void {

    PaymentTransitionService.ensureTransition(
      this.props.status,
      PaymentStatus.REFUNDED
    );

    this.props.status =
      PaymentStatus.REFUNDED;

    this.props.refundedAt =
      new Date();

    this.props.updatedAt =
      new Date();
  }

  // =====================
  // PENDING -> CANCELLED
  // =====================
  cancel(reason: string): void {
    if (!reason || !reason.trim()) {
      throw new Error("Payment cancellation reason is required");
    }

    PaymentTransitionService.ensureTransition(
      this.props.status,
      PaymentStatus.CANCELLED
    );

    this.props.status = PaymentStatus.CANCELLED;
    this.props.cancelReason = reason.trim();
    this.props.updatedAt = new Date();
  }

  // =====================
  // JSON
  // =====================

  toJSON() {
    return {
      ...this.props,
    };
  }

  // =====================
  // GETTERS
  // =====================

  get checkInDate() {
    return this.props.dateRange.checkInDate;//
  }

  get checkOutDate() {
    return this.props.dateRange.checkOutDate;
  }

  get id() {
    return this.props.id;
  }

  get bookingId() {
    return this.props.bookingId;
  }

  get customerId() {
    return this.props.customerId;
  }

  get tenantId() {
    return this.props.tenantId;
  }

  get amount() {
    return this.props.amount;
  }

  get status() {
    return this.props.status;
  }

  get createdAt() {
    return this.props.createdAt;
  }

  get updatedAt() {
    return this.props.updatedAt;
  }

  get processedAt() {
    return this.props.processedAt;
  }

  get completedAt() {
    return this.props.completedAt;
  }

  get refundedAt() {
    return this.props.refundedAt;
  }

  get cancelReason() {
    return this.props.cancelReason;
  }

  get paymentIntentId() {
    return this.props.paymentIntentId;
  }

  get merchantPaymentId() {
    return this.props.merchantPaymentId;
  }

  get paypayCodeId() {
    return this.props.paypayCodeId;
  }

  get redirectUrl() {
    return this.props.redirectUrl;
  }

  get paymentProvider() {
    return this.props.paymentProvider;
  }

  get transactionId() {
    return this.props.transactionId;
  }
}