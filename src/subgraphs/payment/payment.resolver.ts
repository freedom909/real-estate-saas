
import { GraphQLError } from "graphql";
import { container } from "tsyringe";

import { CancelPaymentUseCase } from "@/core/payment/application/usecase/cancel-payment.usecase";
import { CreatePaymentUseCase } from "@/core/payment/application/usecase/create-payment.usecase";
import { CreatePayPayPaymentUseCase } from "@/core/payment/application/usecase/create-paypay-payment.usecase";
import { VerifyPayPayPaymentUseCase } from "@/core/payment/application/usecase/verifyPayPayPayment.usecase";
import { ProcessPaymentUseCase } from "@/core/payment/application/usecase/process-payment.usecase";
import { RefundPaymentUseCase } from "@/core/payment/application/usecase/refund-payment.usecase";
import { ConfirmPaymentUseCase } from "@/core/payment/application/usecase/confirm-payment.usecase";
import { GetPaymentByBookingIdUseCase } from "@/core/payment/application/usecase/getPaymentByBookingId.usecase";
import { GetPaymentsByCustomerUseCase } from "@/core/payment/application/usecase/getPaymentsByCustomer.usecase";
import { FailPaymentUseCase } from "@/core/payment/application/usecase/fail-payment.usecase";

import { PaymentRepository } from "@/core/payment/infra/repository/payment.repository";
import { TOKENS_PAYMENT } from "@/modules/tokens/payment.tokens";
import { withAuthorization } from "@/infrastructure/auth/withAuthorization";
import { Action, Resource } from "@/rbac/types";

// Obtain identity exclusively from authenticated GraphQL context.
// Never accept customerId or tenantId from frontend mutation arguments.
function getPaymentIdentity(context: any) {
  const user = context?.user;

  if (!user?.userId) {
    throw new GraphQLError("Unauthenticated", {
      extensions: { code: "UNAUTHENTICATED" },
    });
  }

  return {
    customerId: user.userId,
  };
}

const resolvers = {
  Query: {
    paymentByBooking: async (_: any, { bookingId }: any) => {
      const useCase = container.resolve<GetPaymentByBookingIdUseCase>(
        TOKENS_PAYMENT.usecase.getPaymentByBookingIdUseCase
      );

      return useCase.execute(bookingId);
    },

    payment: async (_: any, { id }: any) => {
      const repo = container.resolve<PaymentRepository>(
        TOKENS_PAYMENT.repos.paymentRepository
      );

      return repo.findById(id);
    },

    paymentsByCustomer: async (_: any, { customerId }: any) => {
      const useCase = container.resolve<GetPaymentsByCustomerUseCase>(
        TOKENS_PAYMENT.usecase.getPaymentsByCustomerUseCase
      );

      return useCase.execute(customerId);
    },
  },

  Mutation: {
    // Existing Mock payment flow
    createPayment: withAuthorization(
      Action.CREATE,
      Resource.PAYMENT,
      async (_: any, { input }: any) => {
        return container
          .resolve<CreatePaymentUseCase>(
            TOKENS_PAYMENT.usecase.createPaymentUseCase
          )
          .execute(input);
      }
    ),

    // PayPay: create payment and return Cashier URL
createPayPayPayment: withAuthorization(
  Action.CREATE,
  Resource.PAYMENT,
  async (_: any, { bookingId }: any, context: any) => {
    const identity = getPaymentIdentity(context);

    const useCase = container.resolve<CreatePayPayPaymentUseCase>(
      TOKENS_PAYMENT.usecase.createPayPayPaymentUseCase,
    );

    return useCase.execute({
      bookingId,
      customerId: identity.customerId,
    });
  },
),

    // PayPay: verify payment directly against PayPay API
verifyPayPayPayment: withAuthorization(
  Action.UPDATE,
  Resource.PAYMENT,
  async (_: any, { paymentId }: any, context: any) => {
    const identity = getPaymentIdentity(context);

    const repo = container.resolve<PaymentRepository>(
      TOKENS_PAYMENT.repos.paymentRepository,
    );

    const payment = await repo.findById(paymentId);

    if (!payment || payment.customerId !== identity.customerId) {
      throw new GraphQLError("Payment not found", {
        extensions: { code: "NOT_FOUND" },
      });
    }

    const useCase = container.resolve<VerifyPayPayPaymentUseCase>(
      TOKENS_PAYMENT.usecase.verifyPayPayPaymentUseCase,
    );

    return useCase.execute({
      paymentId,
      customerId: identity.customerId,
      tenantId: payment.tenantId,
    });
  },
  {
    resolveOwnerId: async (_context, { paymentId }: any) => {
      const repo = container.resolve<PaymentRepository>(
        TOKENS_PAYMENT.repos.paymentRepository,
      );

      const payment = await repo.findById(paymentId);

      return payment?.customerId ?? null;
    },
  },
),

    processPayment: withAuthorization(
      Action.UPDATE,
      Resource.PAYMENT,
      async (_: any, { paymentId }: any) => {
        const payment = await container
          .resolve<ProcessPaymentUseCase>(
            TOKENS_PAYMENT.usecase.processPaymentUseCase
          )
          .execute(paymentId);

        return {
          code: 200,
          success: true,
          message: "Payment processing initiated",
          payment,
        };
      },
      {
        resolveOwnerId: async (_ctx, { paymentId }: any) => {
          const repo = container.resolve<PaymentRepository>(
            TOKENS_PAYMENT.repos.paymentRepository
          );

          const payment = await repo.findById(paymentId);

          return payment?.customerId ?? null;
        },
      }
    ),

    processRefund: withAuthorization(
      Action.UPDATE,
      Resource.PAYMENT,
      async (_: any, { input: { paymentId } }: any) => {
        const payment = await container
          .resolve<RefundPaymentUseCase>(
            TOKENS_PAYMENT.usecase.refundPaymentUseCase
          )
          .execute(paymentId);

        return {
          code: 200,
          success: true,
          message: "Payment refund initiated",
          refundAmount: payment.amount,
        };
      }
    ),

    cancelPayment: withAuthorization(
      Action.UPDATE,
      Resource.PAYMENT,
      async (_: any, { paymentId, reason }: any) => {
        return container
          .resolve<CancelPaymentUseCase>(
            TOKENS_PAYMENT.usecase.cancelPaymentUseCase
          )
          .execute(paymentId, reason);
      }
    ),

    confirmPayment: withAuthorization(
      Action.UPDATE,
      Resource.PAYMENT,
      async (_: any, { paymentId }: any) => {
        const payment = await container
          .resolve<ConfirmPaymentUseCase>(
            TOKENS_PAYMENT.usecase.confirmPaymentUseCase
          )
          .execute(paymentId);

        return {
          code: 200,
          success: true,
          message: "Payment confirmed",
          payment,
        };
      },
      {
        resolveOwnerId: async (_ctx, { paymentId }: any) => {
          const repo = container.resolve<PaymentRepository>(
            TOKENS_PAYMENT.repos.paymentRepository
          );

          const payment = await repo.findById(paymentId);

          return payment?.customerId ?? null;
        },
      }
    ),

    failPayment: withAuthorization(
      Action.UPDATE,
      Resource.PAYMENT,
      async (_: any, { paymentId }: any) => {
        const payment = await container
          .resolve<FailPaymentUseCase>(
            TOKENS_PAYMENT.usecase.failPaymentUseCase
          )
          .execute(paymentId);

        return {
          code: 200,
          success: true,
          message: "Payment marked as failed",
          payment,
        };
      }
    ),
  },

  Booking: {
    payment: async (booking: any) => {
      if (!booking.id) {
        return null;
      }

      const paymentUseCase =
        container.resolve<GetPaymentByBookingIdUseCase>(
          TOKENS_PAYMENT.usecase.getPaymentByBookingIdUseCase
        );

      return paymentUseCase.execute(booking.id);
    },
  },
};

export default resolvers;
