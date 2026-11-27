//src/core/payment/domain/event/payment.eventbus.ts


import * as amqp from "amqplib";
import { injectable } from "tsyringe";

@injectable()
export class PaymentMQEventBus {
  private connection!: amqp.ChannelModel;
  private channel!: amqp.ConfirmChannel;

  private readonly QUEUE = "payment_confirmed_queue";

  async init(): Promise<void> {
    this.connection = await amqp.connect(
      process.env.RABBITMQ_URL!
    );

    this.channel = await this.connection.createConfirmChannel();

    await this.channel.assertQueue(this.QUEUE, {
      durable: true,
    });

    console.log(
      `✅ Payment MQ EventBus initialized: ${this.QUEUE}`
    );
  }

  async publish(event: unknown): Promise<void> {
    if (!this.channel) {
      throw new Error("Payment MQ EventBus not initialized");
    }

    await new Promise<void>((resolve, reject) => {
      this.channel.sendToQueue(
        this.QUEUE,
        Buffer.from(JSON.stringify(event)),
        { persistent: true },
        (error) => {
          if (error) {
            reject(error);
            return;
          }

          resolve();
        }
      );
    });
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
