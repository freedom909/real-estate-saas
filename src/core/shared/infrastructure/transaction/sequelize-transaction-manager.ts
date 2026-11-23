// src/core/shared/infrastructure/transaction/sequelize-transaction-manager.ts

import { injectable } from "tsyringe";

import { ITransactionManager } from
  "../../domain/transaction/i-transaction-manager";

import { sequelize } from "@/infrastructure/config/seq";

import {
  runWithSequelizeTransaction,
} from "./sequelize-transaction-context";


@injectable()
export class SequelizeTransactionManager implements ITransactionManager {

  async run<T>(work: () => Promise<T>): Promise<T> {
    return sequelize.transaction(async (transaction) => {
      return runWithSequelizeTransaction(
        transaction,
        work
      );
    });
  }
}
