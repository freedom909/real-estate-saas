//src/infrastructure/container/initBookingContainer.ts


import "reflect-metadata";
import { container } from "tsyringe";

import { sequelize } from "@/infrastructure/config/seq";

import { initBookingModel } from "@/core/booking/infrastructure/models/booking.model";
import { BookingRegister } from "@/modules/container/booking.register";

import { initCalendarSlotModel } from "@/core/calendar/infrastructure/models/calendar-slot.model";
import registerCalendarDependencies from "@/modules/container/calendar.register";

import { TOKENS_SHARED } from "@/modules/tokens/shared.tokens";
import { SequelizeTransactionManager } from "@/core/shared/infrastructure/transaction/sequelize-transaction-manager";

export async function initializeBookingContainer() {
  // Initialize models with the shared Sequelize instance.
  initBookingModel(sequelize);
  initCalendarSlotModel(sequelize);

  // Register the shared Sequelize instance.
  container.register("Sequelize", {
    useValue: sequelize,
  });

  // Register the SQL transaction manager once.
  // PaymentRegister may also register this token in another boot flow.
  if (!container.isRegistered(TOKENS_SHARED.sequelizeTransactionManager)) {
    container.registerSingleton(
      TOKENS_SHARED.sequelizeTransactionManager,
      SequelizeTransactionManager
    );
  }

  BookingRegister();
  registerCalendarDependencies();

  return container;
}
