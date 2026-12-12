// src/__tests__/unit/gateway/operationMap.test.ts



import { parse } from "graphql";
import { Role } from "@/core/shared/domain/role";
import { getOperationAuthRequirements } from "@/gateway/auth/operationMap";

describe("getOperationAuthRequirements", () => {
  it("should match the GraphQL root field instead of operation name", () => {
    const document = parse(`
      mutation ConfirmBooking($id: ID!) {
        confirmBooking(id: $id) {
          id
        }
      }
    `);

    const result = getOperationAuthRequirements(
      document,
      "ConfirmBooking"
    );

    expect(result).toHaveLength(1);
    expect(result[0].fieldName).toBe("confirmBooking");
    expect(result[0].requirement).toEqual({
      authenticated: true,
      minRole: Role.CUSTOMER,
    });
  });

  it("should match the actual field name when an alias is used", () => {
    const document = parse(`
      mutation ConfirmBooking($id: ID!) {
        result: confirmBooking(id: $id) {
          id
        }
      }
    `);

    const result = getOperationAuthRequirements(
      document,
      "ConfirmBooking"
    );

    expect(result.map((item) => item.fieldName)).toEqual([
      "confirmBooking",
    ]);
    expect(result[0].requirement?.authenticated).toBe(true);
  });

  it("should check every protected root field in a mutation", () => {
    const document = parse(`
      mutation MultipleBookingActions(
        $id: ID!
        $input: CreateBookingInput!
      ) {
        createBooking(input: $input) {
          id
        }
        confirmBooking(id: $id) {
          id
        }
      }
    `);

    const result = getOperationAuthRequirements(
      document,
      "MultipleBookingActions"
    );

    expect(result.map((item) => item.fieldName)).toEqual([
      "createBooking",
      "confirmBooking",
    ]);

    expect(result.every(
      (item) => item.requirement?.authenticated === true
    )).toBe(true);
  });

  it("should support inline fragments at the root selection level", () => {
    const document = parse(`
      query ProtectedBooking {
        ... on Query {
          myBookings {
            id
          }
        }
      }
    `);

    const result = getOperationAuthRequirements(
      document,
      "ProtectedBooking"
    );

    expect(result.map((item) => item.fieldName)).toEqual([
      "myBookings",
    ]);
  });

  it("should support fragment spreads at the root selection level", () => {
    const document = parse(`
      query ProtectedBooking {
        ...BookingFields
      }

      fragment BookingFields on Query {
        myBookings {
          id
        }
      }
    `);

    const result = getOperationAuthRequirements(
      document,
      "ProtectedBooking"
    );

    expect(result.map((item) => item.fieldName)).toEqual([
      "myBookings",
    ]);
  });

  it("should select the requested operation from a document with multiple operations", () => {
    const document = parse(`
      query PublicReviews {
        reviewsByListing(listingId: "listing-1") {
          id
        }
      }

      query PrivateBookings {
        myBookings {
          id
        }
      }
    `);

    const result = getOperationAuthRequirements(
      document,
      "PrivateBookings"
    );

    expect(result.map((item) => item.fieldName)).toEqual([
      "myBookings",
    ]);
  });

  it("should support a single operation without an operation name", () => {
    const document = parse(`
      query {
        myBookings {
          id
        }
      }
    `);

    const result = getOperationAuthRequirements(document);

    expect(result.map((item) => item.fieldName)).toEqual([
      "myBookings",
    ]);
  });

  it("should ignore nested fields when collecting root fields", () => {
    const document = parse(`
      query BookingDetails {
        booking(id: "booking-1") {
          id
          customer {
            myBookings {
              id
            }
          }
        }
      }
    `);

    const result = getOperationAuthRequirements(
      document,
      "BookingDetails"
    );

    expect(result.map((item) => item.fieldName)).toEqual([
      "booking",
    ]);
  });

  it("should return no protected requirements for public root fields", () => {
    const document = parse(`
      query PublicReviews {
        reviewsByListing(listingId: "listing-1") {
          id
        }
      }
    `);

    const result = getOperationAuthRequirements(
      document,
      "PublicReviews"
    );

    expect(result).toEqual([]);
  });
});
