// src/core/shared/infrastructure/transaction/sequelize-transaction-context.ts

import { AsyncLocalStorage } from "node:async_hooks";
import { Transaction } from "sequelize";

const transactionStorage = new AsyncLocalStorage<Transaction>();

export function runWithSequelizeTransaction<T>(
  transaction: Transaction,
  work: () => Promise<T>
): Promise<T> {
  return transactionStorage.run(transaction, work);
}

export function getSequelizeTransaction():
  Transaction | undefined {
  return transactionStorage.getStore();
}
