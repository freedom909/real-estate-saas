//src/core/calendar/application/usecases/block-dates.usecase.ts

import { injectable, inject } from "tsyringe";
import { TOKENS_CALENDAR } from "@/modules/tokens/calendar.tokens";
import { ICalendarRepository } from "../../domain/repositories/i-calendar.repository";
import { parseDateOnly } from "@/infrastructure/utils/parseDateOnly";
import { CalendarDateRange } from "../../domain/value-objects/date-range.vo";

export interface BlockDatesInput {
  listingId: string;
  userId: string;
  checkIn: string;
  checkOut: string;
}

@injectable()
export class BlockDatesUseCase {
  constructor(
    @inject(TOKENS_CALENDAR.repos.calendarRepository)
    private readonly repo: ICalendarRepository
  ) {}

  async execute(input: BlockDatesInput) {
    if (!input.listingId?.trim() || !input.userId?.trim()) {
      throw new Error("listingId and userId are required");
    }

    const checkIn = parseDateOnly(input.checkIn);
    const checkOut = parseDateOnly(input.checkOut);

    // Reuse the domain date-range validation.
    const range = new CalendarDateRange(checkIn, checkOut);

    const blocked = await this.repo.blockRange(
      input.listingId,
      input.userId,
      range.checkIn,
      range.checkOut
    );

    return {
      blocked,
      listingId: input.listingId,
      userId: input.userId,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
    };
  }
}