// src/core/calendar/domain/repositories/i-calendar.repository.ts

import { CalendarSlot } from "../entities/calendar-slot";

export interface ICalendarRepository {
  findSlots(
    listingId: string,
    checkIn: Date,
    checkOut: Date
  ): Promise<CalendarSlot[]>;

  findAllByListing(listingId: string): Promise<CalendarSlot[]>;

  findByBookingId(bookingId: string): Promise<CalendarSlot[]>;

  findByListingAndDate(
    listingId: string,
    date: Date
  ): Promise<CalendarSlot | null>;

  saveAll(slots: CalendarSlot[]): Promise<void>;

  tryReserve(slotId: string, bookingId: string): Promise<boolean>;

  findConflicts(
    listingId: string,
    checkIn: Date,
    checkOut: Date
  ): Promise<CalendarSlot[]>;

  deleteByListing(listingId: string): Promise<void>;

  reserveRange(
    listingId: string,
    bookingId: string,
    checkIn: Date,
    checkOut: Date
  ): Promise<number>;

  /**
   * Atomically release all RESERVED slots owned by a booking.
   * OCCUPIED and BLOCKED slots are intentionally preserved.
   * Returns the actual number of updated rows.
   */
  releaseByBookingId(bookingId: string): Promise<number>;

  /**
   * Atomically block every night in [checkIn, checkOut).
   * Existing non-AVAILABLE slots cause the entire operation to fail.
   * Returns the number of blocked nights.
   */
  blockRange(
    listingId: string,
    userId: string,
    checkIn: Date,
    checkOut: Date
  ): Promise<number>;

    /**
   * Atomically reschedule a booking's calendar reservation.
   *
   * - Keeps overlapping dates reserved by the same booking.
   * - Releases dates that belong only to the old range.
   * - Reserves dates that belong only to the new range.
   * - Rejects the whole operation if old dates are not owned
   *   by this booking or new dates are unavailable.
   *
   * Both ranges use [checkIn, checkOut).
   * Returns the number of nights in the new range.
   */
  rescheduleRange(
    listingId: string,
    bookingId: string,
    oldCheckIn: Date,
    oldCheckOut: Date,
    newCheckIn: Date,
    newCheckOut: Date
  ): Promise<number>;
}
