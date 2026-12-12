//src/__tests__/unit/infrastructure/auth/withAuthorization.test.ts


import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";

import { withAuthorization } from "@/infrastructure/auth/withAuthorization";
import PolicyEngine from "@/rbac/policy.engine";
import { Action, Resource } from "@/rbac/types";
import { Role } from "@/core/shared/domain/role";

type ResolverFn = (
  parent: any,
  args: any,
  context: any,
  info: any
) => Promise<any>;
describe("withAuthorization - real BOOKING confirmation authorization", () => {
  const customerId = "customer-001";
  const anotherCustomerId = "customer-002";
  const bookingId = "booking-001";

  let canSpy: ReturnType<typeof jest.spyOn>;

  beforeEach(() => {
    // Spy only: the real PolicyEngine.can implementation still executes.
    canSpy = jest.spyOn(PolicyEngine.prototype, "can");
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function createConfirmResolver(
    resolverFn: ResolverFn,
    resourceOwnerId: string | null
  ) {
    return withAuthorization(
      Action.CONFIRM,
      Resource.BOOKING,
      resolverFn,
      {
        resolveOwnerId: jest.fn(async (_context, args: { id: string }) => {
          expect(args.id).toBe(bookingId);
          return resourceOwnerId;
        }),
      }
    );
  }

  it("should pass userId, role and resourceOwnerId to the real PolicyEngine", async () => {
    const resolverFn = jest.fn<ResolverFn>(async () => ({
      success: true,
    }));

    const resolve = createConfirmResolver(
      resolverFn,
      customerId
    );

    const context = {
      user: {
        userId: customerId,
        role: Role.CUSTOMER,
      },
    };

    const result = await resolve(
      null,
      { id: bookingId },
      context,
      {}
    );

    expect(result).toEqual({ success: true });

    expect(canSpy).toHaveBeenCalledWith(
      Action.CONFIRM,
      Resource.BOOKING,
      expect.objectContaining({
        user: {
          id: customerId,
          role: Role.CUSTOMER,
        },
        resourceOwnerId: customerId,
      })
    );

    expect(resolverFn).toHaveBeenCalledTimes(1);
  });

  it("should allow CUSTOMER to confirm their own booking", async () => {
    const resolverFn = jest.fn<ResolverFn>(async () => ({
      confirmed: true,
    }));

    const resolve = createConfirmResolver(
      resolverFn,
      customerId
    );

    const result = await resolve(
      null,
      { id: bookingId },
      {
        user: {
          userId: customerId,
          role: Role.CUSTOMER,
        },
      },
      {}
    );

    expect(result).toEqual({ confirmed: true });
    expect(resolverFn).toHaveBeenCalledTimes(1);
  });

  it("should reject CUSTOMER confirming another customer's booking before resolver execution", async () => {
    const resolverFn = jest.fn<ResolverFn>(async () => ({
      confirmed: true,
    }));

    const resolve = createConfirmResolver(
      resolverFn,
      anotherCustomerId
    );

    await expect(
      resolve(
        null,
        { id: bookingId },
        {
          user: {
            userId: customerId,
            role: Role.CUSTOMER,
          },
        },
        {}
      )
    ).rejects.toMatchObject({
      extensions: {
        code: "FORBIDDEN",
      },
    });

    expect(canSpy).toHaveBeenCalledWith(
      Action.CONFIRM,
      Resource.BOOKING,
      expect.objectContaining({
        user: {
          id: customerId,
          role: Role.CUSTOMER,
        },
        resourceOwnerId: anotherCustomerId,
      })
    );

    // Critical: the protected resolver must not execute.
    expect(resolverFn).not.toHaveBeenCalled();
  });

  it("should use CUSTOMER as the fallback role when context.user.role is missing", async () => {
    const resolverFn = jest.fn<ResolverFn>(async () => ({
      confirmed: true,
    }));

    const resolve = createConfirmResolver(
      resolverFn,
      customerId
    );

    await resolve(
      null,
      { id: bookingId },
      {
        user: {
          userId: customerId,
        },
      },
      {}
    );

    expect(canSpy).toHaveBeenCalledWith(
      Action.CONFIRM,
      Resource.BOOKING,
      expect.objectContaining({
        user: {
          id: customerId,
          role: Role.CUSTOMER,
        },
        resourceOwnerId: customerId,
      })
    );
  });

  it("should reject unauthenticated users before calling PolicyEngine", async () => {
    const resolverFn = jest.fn<ResolverFn>(async () => ({
      confirmed: true,
    }));

    const resolve = createConfirmResolver(
      resolverFn,
      customerId
    );

    await expect(
      resolve(
        null,
        { id: bookingId },
        { user: null },
        {}
      )
    ).rejects.toMatchObject({
      extensions: {
        code: "UNAUTHENTICATED",
      },
    });

    expect(canSpy).not.toHaveBeenCalled();
    expect(resolverFn).not.toHaveBeenCalled();
  });
});
