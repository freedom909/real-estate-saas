// FILE: src/MQ/consumer/bookingConsumer.ts 

// MQ/consumer/bookingConsumer.ts

import { PaymentProvider } from "@/core/payment/domain/entity/payment.entity";
import { PaymentStatus } from "@/core/payment/domain/value-object/payment.status";
import { ITransactionManager } from "@/core/shared/domain/transaction/i-transaction-manager";
import { TOKENS_BOOKING } from "@/modules/tokens/booking.tokens";
import { TOKENS_PAYMENT } from "@/modules/tokens/payment.tokens";
import { TOKENS_SHARED } from "@/modules/tokens/shared.tokens";
import amqp from "amqplib";
import { container } from "tsyringe";

const RABBIT_URL = "amqp://localhost:5672";
const EXCHANGE_NAME = "booking_exchange";

// routing keys（替代 Kafka topic）
const ROUTING_KEYS = [
  "booking.created",
  "booking.confirmed",
  "booking.cancelled",
  "booking.reminder",
  "owner.notification",
];


interface PaymentConfirmedMessage {
  type: "PAYMENT_CONFIRMED";
  eventName: "PAYMENT_CONFIRMED";
  paymentId: string;
  bookingId: string;
  customerId: string;
  tenantId: string;
  amount: number;
}

const handlePaymentConfirmed = async (
  event: PaymentConfirmedMessage
): Promise<void> => {
  if (
    !event.paymentId ||
    !event.bookingId ||
    !event.customerId ||
    !event.tenantId ||
    !Number.isSafeInteger(event.amount) ||
    event.amount <= 0
  ) {
    throw new Error("Invalid PAYMENT_CONFIRMED event");
  }

  const bookingRepository = container.resolve<any>(
    TOKENS_BOOKING.repository.bookingRepository
  );

  const paymentRepository = container.resolve<any>(
    TOKENS_PAYMENT.repos.paymentRepository
  );

  const transactionManager = container.resolve<ITransactionManager>(
    TOKENS_SHARED.sequelizeTransactionManager
  );

  await transactionManager.run(async () => {
    // Lock booking first.
    const booking =
      await bookingRepository.findByIdForUpdateById(
        event.bookingId
      );

    if (!booking) {
      throw new Error(
        `Booking not found: ${event.bookingId}`
      );
    }

    // Lock the payment record.
    const payment =
      await paymentRepository.findByIdForUpdate(
        event.paymentId
      );

    if (!payment) {
      throw new Error(
        `Payment not found: ${event.paymentId}`
      );
    }

    // Validate payment identity and ownership.
    if (
      payment.bookingId !== event.bookingId ||
      payment.customerId !== event.customerId ||
      payment.tenantId !== event.tenantId ||
      payment.amount !== event.amount
    ) {
      throw new Error("Payment identity or amount mismatch");
    }

    if (
      payment.paymentProvider !== PaymentProvider.PAYPAY ||
      payment.status !== PaymentStatus.SUCCEEDED
    ) {
      throw new Error(
        "Payment is not a successful PayPay payment"
      );
    }

    if (
      booking.customerId !== event.customerId ||
      booking.tenantId !== event.tenantId
    ) {
      throw new Error("Booking ownership mismatch");
    }

    // Idempotency: duplicate messages must not confirm twice.
    if (booking.status === "CONFIRMED") {
      console.log(
        `ℹ️ Booking already confirmed: ${booking.id}`
      );
      return;
    }

    // Domain transition validates the current status.
    booking.confirm();

    await bookingRepository.save(booking);

    console.log(
      `✅ Booking confirmed after PayPay payment: ${booking.id}`
    );
  });
};

const processPaymentConfirmed = async (
  msg: amqp.ConsumeMessage | null
): Promise<void> => {
  if (!msg) return;

  try {
    const event = JSON.parse(
      msg.content.toString()
    ) as PaymentConfirmedMessage;

    if (
      event.type !== "PAYMENT_CONFIRMED" &&
      event.eventName !== "PAYMENT_CONFIRMED"
    ) {
      throw new Error("Unexpected payment event type");
    }

    await handlePaymentConfirmed(event);

    channel.ack(msg);
  } catch (error) {
    console.error(
      "❌ Payment confirmation processing failed:",
      error
    );

    // Retry rather than silently dropping a payment confirmation.
    channel.nack(msg, false, true);
  }
};

// MQ/consumer/bookingConsumer.ts
let connection: amqp.Connection;
let channel: amqp.Channel;

const QUEUE = "booking_queue";
const PAYMENT_CONFIRMED_QUEUE = "payment_confirmed_queue";
export const initializeConsumer = async () => {
  try {
    const connection = await amqp.connect(process.env.RABBITMQ_URL!);

    channel = await connection.createChannel(); // ✅ 必须有

    await channel.assertQueue(QUEUE, {
      durable: true,
    });
    await channel.assertQueue(PAYMENT_CONFIRMED_QUEUE, {
      durable: true,
    });
    console.log("✅ RabbitMQ connected & channel created (booking notifications)");
  } catch (error) {
    console.error("❌ RabbitMQ init error:", error);
    throw error;
  }
};

// ✅ 处理消息
const processBookingEvent = async (msg: amqp.ConsumeMessage | null) => {
  if (!msg) return;

  try {
    const event = JSON.parse(msg.content.toString());

    console.log("📨 Received:", event);

    const eventType = event.type || event.eventName;

    switch (eventType) {
      case "BOOKING_CREATED":
      case "CREATED":
        console.log("✅ Booking created");
        await handleBookingCreated(event);
        break;

      case "BOOKING_CANCELLED":
      case "CANCELLED":
        console.log("❌ Booking cancelled");
        await handleBookingCancelled(event);
        break;

      case "BOOKING_CONFIRMED":

        console.log("✅ Booking confirmed");

        await handleBookingConfirmed(event);

        // await sendEmailNotification.sendEmail({
        //   to: event.customerId,
        //   subject: "Booking Confirmed",
        //   template: "booking_confirmed",
        //   data: event,
        // });

        console.log(
          "✅ Booking confirmed handled"
        );

        break;  

      default:
        console.warn("⚠️ Unknown event:", eventType);
    }

    channel.ack(msg); // ✅ 必须 ack
  } catch (error) {
    console.error("❌ Processing error:", error);
    channel.nack(msg, false, false); // ❗ 防止死循环
  }
};



// # 🚀 启动消费
export const startConsuming = async () => {
  await initializeConsumer();

  if (!channel) {
    throw new Error("❌ Channel not initialized");
  }

  await channel.consume(QUEUE, processBookingEvent);
await channel.consume(
  PAYMENT_CONFIRMED_QUEUE,
  processPaymentConfirmed
);

console.log(
  `📥 Listening for ${PAYMENT_CONFIRMED_QUEUE}`
);
  console.log("📥 Waiting for messages...");
};



// # =========================
// # 以下业务逻辑保持不变
// # =========================

// Handle booking created event
const handleBookingCreated = async (event: any) => {
  await sendEmailNotification({
    to: event.customerId,
    subject: "Booking Created",
    template: "booking_created",
    data: event,
  });

  await sendTenantNotification({
    tenantId: event.tenantId,
    type: "NEW_BOOKING",
    bookingId: event.bookingId,
    customerId: event.customerId,
  });

  console.log("📧 Booking created handled");
};

const handleBookingConfirmed = async (event: any) => {
  await sendEmailNotification({
    to: event.customerId,
    subject: "Booking Confirmed",
    template: "booking_confirmed",
    data: event,
  });

  console.log("✅ Booking confirmed handled");
};

const handleBookingCancelled = async (event: any) => {
  await sendEmailNotification({
    to: event.customerId,
    subject: "Booking Cancelled",
    template: "booking_cancelled",
    data: event,
  });

  await sendTenantNotification({
    tenantId: event.tenantId,
    type: "BOOKING_CANCELLED",
    bookingId: event.bookingId,
    customerId: event.customerId,
  });

  console.log("❌ Booking cancelled handled");
};

const handleBookingReminder = async (event: any) => {
  await sendEmailNotification({
    to: event.customerId,
    subject: "Booking Reminder",
    template: "booking_reminder",
    data: event,
  });

  console.log("🔔 Reminder handled");
};

const handleTenantNotification = async (event: any) => {
  await sendTenantNotification({
    tenantId: event.tenantId,
    type: event.notificationType,
    bookingId: event.bookingId,
    customerId: event.customerId,
  });

  console.log("🏠 Tenant notification handled");
};



// # 🔧 mock（保持你的原逻辑）

const sendEmailNotification = async (data: any) => {
  console.log("📧 Email:", data);
};

const sendTenantNotification = async (data: any) => {
  console.log("🔔 Tenant:", data);
};

export default {
  initializeConsumer,
  startConsuming,
};