// src/modules/tokens/shared.tokens.ts

export const TOKENS_SHARED = {
  transactionManager: Symbol.for("TransactionManager"),
  sequelizeTransactionManager: Symbol.for("SequelizeTransactionManager"),
  repos: {
    outboxRepository: Symbol.for("OutboxRepository"),
    
  },
  services: {
    outboxWriter: Symbol.for("OutboxWriter"),
  },
};