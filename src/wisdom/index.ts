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

dns.setServers(["8.8.8.8", "1.1.1.1"]);
// ⭐ 注册 DI
registerAuditDependencies(container)
console.log("  ✅ Audit container loaded")
cacheContainer()
console.log("  ✅ Cache container loaded")
// Location must be registered in the Wisdom process,
// because ListingAgent depends on ILocationRepository.
registerLocationDependencies()
console.log("  ✅ Location container loaded")
registerListingDependencies()
registerPicture()
console.log("  ✅ Listing container loaded")
BookingRegister()
console.log("  ✅ Booking container loaded")
registerWisdom()
console.log("  ✅ Wisdom container loaded")
registerEventBus()
console.log("  ✅ Event Bus container loaded")
// ⭐ MySQL — initialize BookingModel so SequelizeBookingRepository works
await connectMySQL()
initBookingModel(sequelize)
initPictureModel(sequelize)
initAssociations()
console.log("✅ MySQL connected & BookingModel initialized")

// ⭐ Mongo
await mongoose.connect(
  process.env.MONGO_URI || "mongodb://localhost:27017/sendai"
)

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
    try {
      const parsedUser = await getUserFromContext(req);

      // Normalize the role field for AIRequestFactory.
      const user = parsedUser
        ? {
            ...parsedUser,
            globalRole: parsedUser.role,
          }
        : null;

      return {
        req,
        res,
        container,
        user,
        tenant: user?.tenantId ?? null,
      };
    } catch (err) {
      console.error("WISDOM CONTEXT ERROR", err);

      return {
        req,
        res,
        container,
        user: null,
        tenant: null,
      };
    }
  },
})
)


httpServer.listen(4200, () => {
  console.log("🔐 wisdom running at http://0.0.0.0:4200/graphql")
})
