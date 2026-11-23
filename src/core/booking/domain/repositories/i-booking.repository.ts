// src/core/booking/domain/repositories/i-booking.repository.ts

import { Booking } from "../entities/booking.entity";
import { BookingStatus } from "../value-objects/booking-status";

export interface BookingPaginatedResult {
 items: Booking[];
 total:number;
 page:number;
 limit:number;
 totalPages:number;
}

export interface BookingQuery {
    page: number;
    limit: number;

    status?: BookingStatus;

    sortBy?: string;
    sortOrder?: "ASC" | "DESC";
}



export interface IBookingRepository {
findById(id: string): Promise<Booking | null>;

findByIdForUpdate(id: string,tenantId: string,): Promise<Booking | null>;
findByIdForUpdateById(id: string): Promise<Booking | null>;
save(booking: Booking): Promise<void>;
  findByTenantId(tenantId:string):Promise<Booking[] >;
  findLatestBookingByCustomerId(customerId:string):Promise<Booking|null>;
  findByCustomerId(customerId: string): Promise<Booking[]>;
  delete(id: string): Promise<void>;
  findAll(query:BookingQuery):Promise<BookingPaginatedResult>
  findByListingOwnerId(ownerId: string): Promise<Booking[]>;
  findByListingIds(listingIds: string[]): Promise<Booking[]>;
  findByCustomerIdAndReservationNumber(
    customerId: string,
    reservationNumber: string,
  ): Promise<Booking | null>;
  findByListingIdsAndTenantId(
  listingIds: string[],
  tenantId: string
): Promise<Booking[]>;
}
