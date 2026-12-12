import "reflect-metadata"
import "dotenv/config"

import express from "express"
import http from "http"
import cors from "cors"
import cookieParser from "cookie-parser"
import { verifyInternalServiceRequest } from "@/infrastructure/auth/verifyInternalServiceRequest"

import { gql } from "graphql-tag"
import { readFileSync } from "fs"
import { resolveSchemaPath } from "@/infrastructure/config/resolveSchemaPath";
import path from "path"

import { ApolloServer } from "@apollo/server"
import { expressMiddleware } from "@as-integrations/express4"
import { buildSubgraphSchema } from "@apollo/subgraph"

import mongoose from "mongoose"
import { container } from "tsyringe"
import {resolvers} from "./resolvers/resolvers"

import registerAuditDependencies from "@/modules/container/audit.register"
import { cacheContainer } from "@/modules/container/cache.register"
import registerListingDependencies from "@/modules/container/listing.register"
import { registerPicture } from "@/modules/container/picture.register"
import { BookingRegister } from "@/modules/container/booking.register"
import getUserFromContext from "@/infrastructure/auth/getUserFromContext"
import { sequelize, connectMySQL } from "@/infrastructure/config/seq"
import { initBookingModel } from "@/core/booking/infrastructure/models/booking.model"
import { initPictureModel } from "@/core/listing/infrastructure/models/picture.model"
import { initAssociations } from "@/core/listing/infrastructure/models/associations"
import { registerWisdom } from "./container/registrations/wisdom.register"
import dns from 'dns';
import { registerEventBus } from "@/modules/container/event.bus.register"
import registerLocationDependencies from "@/modules/container/location.container"
import registerCalendarDependencies from "@/modules/container/calendar.register"
import { initCalendarSlotModel } from "@/core/calendar/infrastructure/models/calendar-slot.model"
import { TOKENS_SHARED } from "@/modules/tokens/shared.tokens"
import { SequelizeTransactionManager } from "@/core/shared/infrastructure/transaction/sequelize-transaction-manager"
import { createRedis } from "@/infrastructure/redis/redis"
import { TOKENS_AUTH } from "@/modules/tokens/auth.tokens"
import SessionModel from "@/subgraphs/auth/infrastructure/models/session.model"
import SessionRepository from "@/subgraphs/auth/infrastructure/repos/session.repo"
import { TOKENS_SECURITY } from "@/modules/tokens/security.tokens"
import Blacklist from "@/security/blacklist/blacklist"
import { JwtService } from "@/subgraphs/auth/infrastructure/services/jwt.service"
import { AuthGuard } from "@/subgraphs/auth/guards/auth.guard"

dns.setServers(["8.8.8.8", "1.1.1.1"]);
// ⭐ 注册 DI
registerAuditDependencies(container)
console.log("  ✅ Audit container loaded")
cacheContainer()
console.log("  ✅ Cache container loaded")
// Location must be registered in the Wisdom process,
registerLocationDependencies()
console.log("  ✅ Location container loaded")
// because ListingAgent depends on ILocationRepository.
registerListingDependencies()
registerPicture()
console.log("  ✅ Listing container loaded")

// Calendar must be registered in the Wisdom process.
// BookingAgent resolves CreateBookingUseCase, which injects CalendarRepository.
registerCalendarDependencies()
console.log("  ✅ Calendar container loaded")
// Register the shared SQL transaction manager in the Wisdom process.
// CreateBookingUseCase depends on TOKENS_SHARED.sequelizeTransactionManager.
if (!container.isRegistered(TOKENS_SHARED.sequelizeTransactionManager)) {
  container.registerSingleton(
    TOKENS_SHARED.sequelizeTransactionManager,
    SequelizeTransactionManager
  );
}

console.log("  ✅ Sequelize transaction manager loaded")

BookingRegister()
console.log("  ✅ Booking container loaded")

registerWisdom()
console.log("  ✅ Wisdom container loaded")
registerEventBus()
console.log("  ✅ Event Bus container loaded")
// ⭐ MySQL — initialize BookingModel so SequelizeBookingRepository works
await connectMySQL()
initBookingModel(sequelize)
initCalendarSlotModel(sequelize)
initPictureModel(sequelize)
initAssociations()
console.log("✅ MySQL connected & BookingModel initialized")

// ⭐ Mongo
await mongoose.connect(
  process.env.MONGO_URI || "mongodb://localhost:27017/sendai"
)
// ==========================================
// AUTH GUARD — reuse existing authentication
// ==========================================

const redis = createRedis();

container.register(TOKENS_AUTH.models.session, {
  useValue: SessionModel,
});

container.register(TOKENS_AUTH.repos.sessionRepo, {
  useClass: SessionRepository,
});

container.register(TOKENS_SECURITY.services.blacklist, {
  useValue: new Blacklist(redis),
});

container.registerSingleton(
  TOKENS_AUTH.services.jwtService,
  JwtService
);

container.registerSingleton(AuthGuard, AuthGuard);

console.log("✅ Existing AuthGuard registered in Wisdom");
// ⭐ schema
const typeDefs = gql(
  readFileSync(resolveSchemaPath('src/wisdom/schemas/schema.graphql', 'schemas/schema.graphql'), { encoding: 'utf-8' }),
)

const schema = buildSubgraphSchema([{
  typeDefs,
  resolvers,
}])

// ⭐ Apollo server
const server = new ApolloServer({
  schema
})

await server.start()

const app = express()
const httpServer = http.createServer(app)

app.use(
  "/graphql",
  cors({
    origin: "http://localhost:3000",
    credentials: true
  }),
  verifyInternalServiceRequest,
  express.json(),
  cookieParser(),
  expressMiddleware(server, {
  context: async ({ req, res }) => {
    return {
      req,
      res,
      container,
      user: null,
      tenant: null,
    };
  },
})
)

httpServer.listen(4200, () => {
  console.log("🔐 wisdom running at http://0.0.0.0:4200/graphql")
})
