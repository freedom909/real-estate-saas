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
import { voiceResolvers } from "./resolver"

import registerAuditDependencies from "@/modules/container/audit.register"
import { cacheContainer } from "@/modules/container/cache.register"
import registerListingDependencies from "@/modules/container/listing.register"
import { registerPicture } from "@/modules/container/picture.register"
import { BookingRegister } from "@/modules/container/booking.register"
import getUserFromToken from "@/infrastructure/auth/getUserFromToken"
import { sequelize, connectMySQL } from "@/infrastructure/config/seq"
import { initBookingModel } from "@/core/booking/infrastructure/models/booking.model"
import { initPictureModel } from "@/core/listing/infrastructure/models/picture.model"
import { initAssociations } from "@/core/listing/infrastructure/models/associations"
import { registerWisdom } from "../wisdom/container/registrations/wisdom.register"
import { registerVoice } from "./container/voice.container"

import { registerEventBus } from "@/modules/container/event.bus.register"
import voiceRoutes from "./presentation/routes/voice.routes"
import { setupVoiceWebSocket } from "./presentation/websocket/voice.websocket"

// ⭐ 注册 DI
registerAuditDependencies(container)
console.log("  ✅ Audit container loaded")
cacheContainer()
console.log("  ✅ Cache container loaded")
registerListingDependencies()
registerPicture()
console.log("  ✅ Listing container loaded")
BookingRegister()
console.log("  ✅ Booking container loaded")
registerWisdom()
console.log("  ✅ Wisdom container loaded")
registerVoice()
console.log("  ✅ Voice container loaded")
registerEventBus()
console.log("  ✅ Event Bus container loaded")
import dns from 'dns';
import { AuthGuard } from "@/subgraphs/auth/guards/auth.guard"
import { TOKENS_AUTH } from "@/modules/tokens/auth.tokens"
import { JwtService } from "@/subgraphs/auth/infrastructure/services/jwt.service"
import Blacklist from "@/security/blacklist/blacklist"
import { TOKENS_SECURITY } from "@/modules/tokens/security.tokens"
import SessionRepository from "@/subgraphs/auth/infrastructure/repos/session.repo"
import SessionModel from "@/subgraphs/auth/infrastructure/models/session.model"
import { createRedis } from "@/infrastructure/redis/redis"

// ⭐ MySQL — initialize BookingModel so SequelizeBookingRepository works
await connectMySQL()
initBookingModel(sequelize)
initPictureModel(sequelize)
initAssociations()
console.log("✅ MySQL connected & BookingModel initialized")
dns.setServers(["8.8.8.8", "1.1.1.1"]);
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
  JwtService,
);

container.registerSingleton(AuthGuard, AuthGuard);

const authGuard = container.resolve(AuthGuard);

console.log("✅ Existing AuthGuard registered in Voice");
// ⭐ schema
const typeDefs = gql(
  readFileSync(resolveSchemaPath("src/voice/schema.graphql", "schema.graphql"), "utf-8")
)

const schema = buildSubgraphSchema([{
  typeDefs,
  resolvers: voiceResolvers,
}])

// ⭐ Apollo server
const server = new ApolloServer({
  schema
})

await server.start()

const app = express()
const httpServer = http.createServer(app)

// ⭐ WebSocket for real-time voice chat
setupVoiceWebSocket(httpServer)

// ⭐ REST routes for voice
app.use("/api", authGuard.middleware(),voiceRoutes)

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
  context: async ({ req, res }) => ({
    req,
    res,
    container,
  }),
})
)


httpServer.listen(4300, () => {
  console.log("🎙️ Voice subgraph running at http://0.0.0.0:4300/graphql")
  console.log("🎙️ Voice REST API running at http://0.0.0.0:4300/api/voice")
  console.log("🎙️ Voice WebSocket running at ws://0.0.0.0:4300/ws/voice")
})
