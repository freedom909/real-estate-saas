// src/core/shared/infrastructure/outbox/outbox.writer.ts

import { TOKENS_SHARED } from "@/modules/tokens/shared.tokens";

import { IOutboxRepository, OutboxEventInput } from "./outbox.types";


import { inject, injectable } from "tsyringe";




@injectable()
export class OutboxWriter {
  constructor(
    @inject(TOKENS_SHARED.repos.outboxRepository)
    private readonly outboxRepository: IOutboxRepository
  ) {}

  async write(event: OutboxEventInput): Promise<void> {
    await this.outboxRepository.create(event);
  }
}
