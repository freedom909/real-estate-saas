//src/__tests__/integration/booking-confirmation-authorization.integration.test.ts


import "reflect-metadata";

import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { buildSchema, graphql } from "graphql";
import { container } from "tsyringe";

import { resolvers } from "@/subgraphs/booking/resolvers";
import { TOKENS_BOOKING } from "@/modules/tokens/booking.tokens";

// Mock only the DI container.
// Keep the real withAuthorization and PolicyEngine.
jest.mock("tsyringe", () => ({
  container: {
    resolve: jest.fn(),
  },
}));

const mockBookingRepository = {
  findById: jest.fn<(...args: any[]) => Promise<any>>(),
};

const mockConfirmBookingUseCase = {
  execute: jest.fn<(...args: any[]) => Promise<any>>(),
};

// Minimal executable schema matching the production Mutation signature.
// The production resolver and authorization middleware are used directly.
const testSchema = buildSchema(`
  type Booking {
    id: ID!
    status: String!
  }

  type Mutation {
    confirmBooking(id: ID!): Booking!
  }

  type Query {
    health: String
  }
`);

const confirmBookingResolver = (resolvers as any).Mutation.confirmBooking;

// Adapt GraphQL rootValue's (args, context, info)
// to the production resolver's (parent, args, context, info).
const rootValue = {
  confirmBooking: (args: any, context: any, info: any) =>
    confirmBookingResolver(null, args, context, info),
};

async function executeConfirmBooking(
  user: { userId: string; role?: string } | undefined,
) {
  return graphql({
    schema: testSchema,
    source: `
      mutation ConfirmBooking($id: ID!) {
        confirmBooking(id: $id) {
          id
          status
        }
      }
    `,
    variableValues: {
      id: "booking-1",
    },
    rootValue,
    contextValue: user ? { user } : {},
  });
}

describe("Booking confirmation authorization - GraphQL integration", () => {
  beforeEach(() => {
    jest.clearAllMocks();

    mockBookingRepository.findById.mockResolvedValue({
      id: "booking-1",
      customerId: "customer-1",
    });

    mockConfirmBookingUseCase.execute.mockResolvedValue({
      id: "booking-1",
      status: "CONFIRMED",
    });

    (container.resolve as jest.Mock).mockImplementation((token: unknown) => {
      if (
        token === TOKENS_BOOKING.repository.bookingRepository
      ) {
        return mockBookingRepository;
      }

      if (
        token === TOKENS_BOOKING.usecase.confirmBookingUseCase
      ) {
        return mockConfirmBookingUseCase;
      }

      throw new Error(`Unexpected DI token: ${String(token)}`);
    });
  });

  it("allows CUSTOMER to confirm their own booking", async () => {
    const result = await executeConfirmBooking({
      userId: "customer-1",
      role: "CUSTOMER",
    });

    expect(result.errors).toBeUndefined();

    expect(result.data).toEqual({
      confirmBooking: {
        id: "booking-1",
        status: "CONFIRMED",
      },
    });

    expect(mockBookingRepository.findById).toHaveBeenCalledWith(
      "booking-1",
    );

    expect(mockConfirmBookingUseCase.execute).toHaveBeenCalledWith(
      "booking-1",
    );
  });

  it("rejects CUSTOMER attempting to confirm another customer's booking", async () => {
    const result = await executeConfirmBooking({
      userId: "customer-2",
      role: "CUSTOMER",
    });

    expect(result.errors).toBeDefined();
    expect(result.errors?.[0].extensions?.code).toBe("FORBIDDEN");

    expect(mockConfirmBookingUseCase.execute).not.toHaveBeenCalled();
  });

  it("rejects HOST attempting to confirm another customer's booking", async () => {
    const result = await executeConfirmBooking({
      userId: "host-1",
      role: "HOST",
    });

    expect(result.errors).toBeDefined();
    expect(result.errors?.[0].extensions?.code).toBe("FORBIDDEN");

    expect(mockConfirmBookingUseCase.execute).not.toHaveBeenCalled();
  });

  it("allows ADMIN to confirm another customer's booking", async () => {
    const result = await executeConfirmBooking({
      userId: "admin-1",
      role: "ADMIN",
    });

    expect(result.errors).toBeUndefined();

    expect(result.data).toEqual({
      confirmBooking: {
        id: "booking-1",
        status: "CONFIRMED",
      },
    });

    expect(mockConfirmBookingUseCase.execute).toHaveBeenCalledWith(
      "booking-1",
    );
  });

  it("rejects unauthenticated requests before accessing the booking", async () => {
    const result = await executeConfirmBooking(undefined);

    expect(result.errors).toBeDefined();
    expect(result.errors?.[0].extensions?.code).toBe("UNAUTHENTICATED");

    expect(mockBookingRepository.findById).not.toHaveBeenCalled();
    expect(mockConfirmBookingUseCase.execute).not.toHaveBeenCalled();
  });
});
