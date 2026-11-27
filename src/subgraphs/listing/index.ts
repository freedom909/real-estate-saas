//src/subgraphs/listing/index.ts

import "reflect-metadata"
import dotenv from 'dotenv';
dotenv.config();
import crypto from "node:crypto";

const token = process.env.INTERNAL_SERVICE_TOKEN;

console.log("[Listing Env Diagnostic]", {
  cwd: process.cwd(),
  tokenConfigured: Boolean(token),
  tokenLength: token?.length ?? 0,
  tokenFingerprint: token
    ? crypto.createHash("sha256").update(token).digest("hex").slice(0, 16)
    : null,
});
import { ApolloServer } from '@apollo/server';
import { buildSubgraphSchema } from '@apollo/subgraph';
import { gql } from 'graphql-tag';
import { readFileSync } from 'fs';
import { resolveSchemaPath } from "@/infrastructure/config/resolveSchemaPath";
import path from 'path';
import express from 'express';
import http from 'http';
import { expressMiddleware } from "@as-integrations/express4"
import { ApolloServerPluginDrainHttpServer } from '@apollo/server/plugin/drainHttpServer';
import cors from 'cors';
import { container } from "tsyringe";

import { sequelize } from "@/infrastructure/config/seq";
import { initAssociations } from "@/core/listing/infrastructure/models/associations";
import { resolvers } from './resolvers/listing.resolver';
import authRegister from "../../modules/container/auth.register";
import { registerUserDependencies } from "../user/registerUserDependencies";
import { TOKENS_LISTING } from "@/modules/tokens/listing.tokens";
import registerListingDependencies from "@/modules/container/listing.register";
import { registerPicture } from "@/modules/container/picture.register";
import "@/shared/category/container";
import { registerAIContainer } from "@/modules/container/ai.register";
import getUserFromContext from "@/infrastructure/auth/getUserFromContext";
import { initPictureModel } from "@/core/listing/infrastructure/models/picture.model";
import graphqlUploadExpress from "graphql-upload/graphqlUploadExpress.mjs";
import { verifyInternalServiceRequest } from "@/infrastructure/auth/verifyInternalServiceRequest";
import { initMongoContainer } from "@/infrastructure/container/initMongoContainer";
import { AuthorizationIdentityProvider } from "@/core/authorization/application/authorizationIdentity.provider";
import { registerTenantDependencies } from "@/modules/container/tenant.container";
import { MembershipRepository } from "@/core/tenant/infrastructure/repos/membership.repo";
import { TOKENS_TENANT } from "@/modules/tokens/tenant.tokens";

console.log(TOKENS_LISTING.adapters.amenityAdapter);
console.info("Listing subgraph configuration loaded");

registerAIContainer()
authRegister(container);

registerListingDependencies();
registerPicture();
registerUserDependencies(container);

initPictureModel(sequelize);
initAssociations();

// NOTE: schema.graphql is read via readFileSync at startup — tsx watch does NOT
// watch it, so restart this subgraph manually after schema edits.
const typeDefs = gql(readFileSync(resolveSchemaPath('src/subgraphs/listing/schema.graphql', 'schema.graphql'), { encoding: 'utf-8' }));

const startApolloServer = async () => {
  try {
    console.info("Connecting to MySQL...");

await sequelize.authenticate();

console.info("MySQL authenticated");

// Database schema is managed separately.
// Do not run sequelize.sync() during Subgraph startup.

    console.info("Orphaned pictures cleaned");

// 1. Connect MongoDB first
await initMongoContainer();
console.info("MongoDB connected (mongoose)");
const membershipRepository =
  container.resolve<MembershipRepository>(
    TOKENS_TENANT.repos.membershipRepo
  );

const identityProvider =
  container.resolve(AuthorizationIdentityProvider);

console.log("[Authorization DI Check]", {
  membershipRepositoryRegistered: Boolean(membershipRepository),
  identityProviderRegistered: Boolean(identityProvider),
});

// 2. Register Tenant dependencies
registerTenantDependencies(container);

console.info("Tenant dependencies registered");

// 3. Register Authorization Identity Provider
container.registerSingleton(
  AuthorizationIdentityProvider,
  AuthorizationIdentityProvider
);

console.info("Authorization Identity Provider registered");

    const app = express();
    app.use(cors({ origin: ["http://localhost:3000", "http://localhost:3001"], credentials: true }));
    const httpServer = http.createServer(app);

    const server = new ApolloServer({
      schema: buildSubgraphSchema({ typeDefs, resolvers }),
      csrfPrevention: false,
      plugins: [
        ApolloServerPluginDrainHttpServer({ httpServer }),
        {
          async serverWillStart() {
            return {
              async drainServer() {
                container.clearInstances();
              },
            };
          },
        },
      ],
    });

    await server.start();


    app.use(
      "/graphql",
      verifyInternalServiceRequest,
      graphqlUploadExpress({ maxFileSize: 10_000_000, maxFiles: 10 }),
      express.json(),
      async (req, res, next) => {
        try {
          (req as any).user = await getUserFromContext(req);
          next();
        } catch (error) {
          next(error);
        }
      },
      expressMiddleware(server, {
        context: async ({ req }) => ({
          req,
          user: (req as any).user,
        }),
      })
    );


    httpServer.listen({ port: 4101, host: "0.0.0.0" }, () =>
      console.info('Listing Subgraph running on http://0.0.0.0:4101/graphql')
    );
  } catch (error) {
    console.error('Error starting Apollo Server for Listing Subgraph:', error);
  }
};

startApolloServer();