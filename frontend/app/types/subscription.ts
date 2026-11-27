// src/wisdom-web/app/types/subscription.ts
export interface Subscription {
  id: string;
  tenantId: string;

  providerSubscriptionId: string;
  providerPriceId: string;

  status: "active" | "past_due" | "canceled";

  currentPeriodEnd: Date;
}
