// src/__tests__/unit/rbac/policy.engine.test.ts

import { describe, it, expect, beforeEach } from "@jest/globals";


import PolicyEngine from "@/rbac/policy.engine";
import { Action, Resource } from "@/rbac/types";
import { Role } from "@/core/shared/domain/role";
import { PolicyContext } from "@/rbac/policyContext";

describe("PolicyEngine - BOOKING CONFIRM", () => {
let policyEngine: PolicyEngine;

const customerId = "customer-001";
const anotherCustomerId = "customer-002";

beforeEach(() => {
policyEngine = new PolicyEngine();
});

function createContext(
userId: string,
role: Role,
resourceOwnerId: string
): PolicyContext {
return {
user: {
id: userId,
role,
},
resourceOwnerId,
};
}

function canConfirm(context: PolicyContext): boolean {
return policyEngine.can(
Action.CONFIRM,
Resource.BOOKING,
context
);
}

it("should allow CUSTOMER to confirm their own booking", () => {
const context = createContext(
customerId,
Role.CUSTOMER,
customerId
);

expect(canConfirm(context)).toBe(true);
});

it("should deny CUSTOMER from confirming another customer's booking", () => {
const context = createContext(
customerId,
Role.CUSTOMER,
anotherCustomerId
);

expect(canConfirm(context)).toBe(false);
});

it("should deny HOST from confirming another customer's booking", () => {
const context = createContext(
"host-001",
Role.HOST,
customerId
);

expect(canConfirm(context)).toBe(false);
});

it("should allow HOST when the booking belongs to the same user", () => {
const hostId = "host-customer-001";

const context = createContext(
hostId,
Role.HOST,
hostId
);

expect(canConfirm(context)).toBe(true);
});

it("should allow ADMIN to confirm another customer's booking", () => {
const context = createContext(
"admin-001",
Role.ADMIN,
customerId
);

expect(canConfirm(context)).toBe(true);
});

it("should deny unauthenticated users from confirming bookings", () => {
const context: PolicyContext = {
user: null,
resourceOwnerId: customerId,
};

expect(canConfirm(context)).toBe(false);
});
});