
import "reflect-metadata";
import dns from "node:dns";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { verifyInternalServiceRequest } from "@/infrastructure/auth/verifyInternalServiceRequest";
// ✅ Define __dirname for ES module scope
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ✅ Dotenv must be configured BEFORE any other local imports that use environment variables
// This ensures we find the .env in the root, even if we are deep in the tree
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

console.log("Payment Subgraph - Secret Check:", {
  hasAccessTokenSecret: !!process.env.ACCESS_TOKEN_SECRET,
  hasRefreshTokenSecret: !!process.env.REFRESH_TOKEN_SECRET,
  hasServiceToken: !!process.env.INTERNAL_SERVICE_TOKEN
});

import { ApolloServer } from "@apollo/server";
import { buildSubgraphSchema } from "@apollo/subgraph";
import { gql } from "graphql-tag";
import { readFileSync } from "fs";
import express from "express";
import http from "http";
import { expressMiddleware } from "@as-integrations/express4"
import { ApolloServerPluginDrainHttpServer } from "@apollo/server/plugin/drainHttpServer";

import  resolvers  from "./payment.resolver";
import { container } from "tsyringe";

import { TOKENS_USER } from "@/modules/tokens/user.tokens";
import { UserClient } from "@/packages/user-sdk/src/client/user.client";

import { PaymentRegister } from "@/modules/container/payment.register";

import getUserFromContext from "@/infrastructure/auth/getUserFromContext";
import { registerEventBus } from "@/modules/container/event.bus.register";

import { initBookingModel } from "@/core/booking/infrastructure/models/booking.model";
import { sequelize } from "@/infrastructure/config/seq";
import { TOKENS_EVENT_BUS } from "@/modules/tokens/event.bus.token";
import { InMemoryEventBus } from "@/shared/eventbus/in-memory-event-bus";
import { TOKENS_PAYMENT } from "@/modules/tokens/payment.tokens";
import { PaymentMQEventBus } from "@/core/payment/domain/event/payment.eventbus";

dns.setServers(["8.8.8.8", "1.1.1.1"]);
const startApolloServer = async () => {
  try {
    // ✅ Robust Path Resolution for Schema
    const schemaPath = path.resolve(__dirname, "schema.graphql");
    const typeDefs = gql(readFileSync(schemaPath, { encoding: "utf-8" }));
    console.log("📖 Schema loaded from:", schemaPath);
    // ======================================================
// Database Initialization
// ======================================================

// PaymentModel is already initialized with the shared sequelize
// Initialize BookingModel with the same instance.
initBookingModel(sequelize);

// Register the shared Sequelize instance in DI.
container.register("Sequelize", {
  useValue: sequelize,
});

// Verify the database connection.
await sequelize.authenticate();

console.log("Payment and Booking models initialized");
console.log("MySQL connected successfully");
 
    // ✅ Register UserClient for getUserFromToken to use
    container.register(TOKENS_USER.userClient, {
      useFactory: () =>
        new UserClient(
         process.env.USER_SUBGRAPH_URL || "http://localhost:4020/graphql",
         process.env.INTERNAL_SERVICE_TOKEN
        ),
    });

    const app = express();
    const httpServer = http.createServer(app);

    // ✅ MQ Initialize (inside startup to catch errors)
PaymentRegister();
registerEventBus();

// Initialize RabbitMQ publisher for PayPay confirmation.
const paymentMQEventBus = container.resolve<PaymentMQEventBus>(
  TOKENS_PAYMENT.event.paymentMQEventBus
);

await paymentMQEventBus.init();

// Bridge Payment's local event bus to RabbitMQ.
const inMemoryEventBus = container.resolve<InMemoryEventBus>(
  TOKENS_EVENT_BUS.eventBus
);

inMemoryEventBus.subscribe(
  "PAYMENT_CONFIRMED",
  async (event) => {
    console.log(
      "[Payment → RabbitMQ] Forwarding PAYMENT_CONFIRMED:",
      event
    );

    await paymentMQEventBus.publish(event);
  }
);

console.log("✅ Payment → RabbitMQ event bridge registered");

    // Start payment MQ consumer
    try {
      const paymentConsumer = await import("@/MQ/consumer/payment.comsumer");
      await paymentConsumer.startConsuming();
      console.log("✅ Payment MQ Consumer started");
    } catch (error) {
      console.error("⚠️ Payment MQ Consumer failed to start:", error);
    }
   console.log(
  "🐰 ENV RabbitMQ:",
  process.env.RABBITMQ_URL
);
    console.log("✅ RabbitMQ Event Bus initialized");

    // ✅ Apollo Server
    const server = new ApolloServer({
      schema: buildSubgraphSchema({ typeDefs, resolvers }),
      plugins: [
        ApolloServerPluginDrainHttpServer({ httpServer }),
        {
          async serverWillStart() {
            return {
              async drainServer() {

                // ✅ 正确关闭 DB
                const sequelize = container.resolve("Sequelize") as any;
                if (sequelize) await sequelize.close();

                const mongoose = container.resolve("MongoConnection") as any;
                if (mongoose) await mongoose.disconnect();
              },
            };
          },
        },
      ],
    });

    await server.start();
    console.log("✅ Apollo Server started");

    app.use(
      "/graphql",
  verifyInternalServiceRequest,
      express.json(),
      async (req, _res, next) => {
        (req as any).user = await getUserFromContext(req);
        next();
      },
      expressMiddleware(server, {
        context: async ({ req }) => ({
          req,
          user: (req as any).user,
        }),
      })
    );

    const PORT = process.env.PAYMENT_PORT || 4050;
    httpServer.listen({ port: PORT, host: "0.0.0.0" }, () => {
      console.log(`💳 Payment subgraph running on http://0.0.0.0:${PORT}/graphql`);
    });
  } catch (error) {
    console.error("❌ Failed to start Payment Subgraph:", error);
    process.exit(1);
  }
};

startApolloServer();
