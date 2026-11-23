// src/core/calendar/application/usecases/release-slot.usecase.ts

import { injectable, inject } from "tsyringe";
import { TOKENS_CALENDAR } from "@/modules/tokens/calendar.tokens";
import { ICalendarRepository } from "../../domain/repositories/i-calendar.repository";

export interface ReleaseSlotInput {
  bookingId: string;
  reason?: string;
}

@injectable()
export class ReleaseSlotUseCase {
  constructor(
    @inject(TOKENS_CALENDAR.repos.calendarRepository)
    private readonly repo: ICalendarRepository
  ) {}

  async execute(input: ReleaseSlotInput) {
    if (!input.bookingId?.trim()) {
      throw new Error("bookingId is required");
    }

    const released = await this.repo.releaseByBookingId(input.bookingId);

    return {
      released,
      bookingId: input.bookingId,
      reason: input.reason,
    };
  }
}
