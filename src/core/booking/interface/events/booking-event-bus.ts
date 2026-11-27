//src/core/booking/interface/events/booking-event-bus.ts


import { injectable } from "tsyringe";
import * as amqp from "amqplib";

@injectable()
export class BookingMQEventBus {
  private connection!: amqp.ChannelModel;
  private channel!: amqp.Channel;

  private readonly BOOKING_QUEUE = "booking_queue";
  private readonly PAYMENT_QUEUE = "payment_queue";

  async init(): Promise<void> {
    this.connection = await amqp.connect(
      process.env.RABBITMQ_URL!
    );

    this.channel = await this.connection.createChannel();

    await this.channel.assertQueue(this.BOOKING_QUEUE, {
      durable: true,
    });

    await this.channel.assertQueue(this.PAYMENT_QUEUE, {
      durable: true,
    });

    console.log("✅ Booking MQ EventBus initialized");
  }

  async publish(event: any): Promise<void> {
    if (!this.channel) {
      throw new Error("Booking MQ EventBus not initialized");
    }

    const message = Buffer.from(JSON.stringify(event));

    // Booking notifications
    this.channel.sendToQueue(
      this.BOOKING_QUEUE,
      message,
      { persistent: true }
    );

    const eventType = event.type || event.eventName;

    // Booking creation must also reach Payment service.
    if (
      eventType === "CREATED" ||
      eventType === "BOOKING_CREATED" ||
      eventType === "BookingCreated"
    ) {
      this.channel.sendToQueue(
        this.PAYMENT_QUEUE,
        message,
        { persistent: true }
      );

      console.log("📢 Booking creation forwarded to Payment queue");
    }

    console.log("📢 Booking event published:", eventType);
  }

  async close(): Promise<void> {
    if (this.channel) {
      await this.channel.close();
    }

    if (this.connection) {
      await this.connection.close();
    }
  }
}
