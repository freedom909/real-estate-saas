// FILE: src/modules/container/share.register.ts

import { container } from "tsyringe";
import { TOKENS_SHARED } from "../tokens/shared.tokens";
import { OutboxRepository } from "@/core/shared/infrastructure/outbox/outbox.repository";
import { OutboxWriter } from "@/core/shared/infrastructure/outbox/outbox.writer";
import { initOutboxEventModel } from "@/core/shared/infrastructure/outbox/outbox-event.model";
import { sequelize } from "@/infrastructure/config/seq";

export default function registerSharedDependencies() {
  // Initialize Outbox Model with the shared MySQL connection.
  initOutboxEventModel(sequelize);

  // Register Outbox Repository.
  container.register(TOKENS_SHARED.repos.outboxRepository, {
    useClass: OutboxRepository,
  });

  // Register Outbox Writer.
  container.register(TOKENS_SHARED.services.outboxWriter, {
    useClass: OutboxWriter,
  });
}