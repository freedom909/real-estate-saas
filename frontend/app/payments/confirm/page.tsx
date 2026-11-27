"use client";

import { useCallback, useEffect, useRef, useState, Suspense } from "react";
import { useMutation, useQuery } from "@apollo/client/react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";

import Navbar from "@/app/components/navbar";
import { GET_PAYMENT } from "@/app/graphql/payment/queries/payment";
import { BOOKING_BY_ID } from "@/app/graphql/booking/queries/bookingById";
import { VERIFY_PAYPAY_PAYMENT } from "@/app/graphql/payment/mutations/payment";

function formatJPY(value: unknown) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "¥—";
  return `¥${amount.toLocaleString("ja-JP")}`;
}

const STATUS_CONFIG: Record<string, {
  icon: string;
  title: string;
  subtitle: string;
  background: string;
  border: string;
  iconBackground: string;
  iconColor: string;
  titleColor: string;
  textColor: string;
}> = {
  SUCCEEDED: {
    icon: "✓",
    title: "Payment Successful",
    subtitle: "PayPay has confirmed your payment.",
    background: "bg-green-50",
    border: "border-green-200",
    iconBackground: "bg-green-100",
    iconColor: "text-green-600",
    titleColor: "text-green-800",
    textColor: "text-green-700",
  },
  PROCESSING: {
    icon: "...",
    title: "Processing Payment",
    subtitle: "Your payment is still being processed. Please check again shortly.",
    background: "bg-blue-50",
    border: "border-blue-200",
    iconBackground: "bg-blue-100",
    iconColor: "text-blue-600",
    titleColor: "text-blue-800",
    textColor: "text-blue-700",
  },
  PENDING: {
    icon: "…",
    title: "Payment Pending",
    subtitle: "PayPay has not confirmed the payment yet.",
    background: "bg-yellow-50",
    border: "border-yellow-200",
    iconBackground: "bg-yellow-100",
    iconColor: "text-yellow-600",
    titleColor: "text-yellow-800",
    textColor: "text-yellow-700",
  },
  FAILED: {
    icon: "✕",
    title: "Payment Failed",
    subtitle: "The payment could not be completed.",
    background: "bg-red-50",
    border: "border-red-200",
    iconBackground: "bg-red-100",
    iconColor: "text-red-600",
    titleColor: "text-red-800",
    textColor: "text-red-700",
  },
  CANCELLED: {
    icon: "⊘",
    title: "Payment Cancelled",
    subtitle: "This payment was cancelled.",
    background: "bg-gray-50",
    border: "border-gray-200",
    iconBackground: "bg-gray-100",
    iconColor: "text-gray-600",
    titleColor: "text-gray-800",
    textColor: "text-gray-700",
  },
  REFUNDED: {
    icon: "↩",
    title: "Payment Refunded",
    subtitle: "This payment has been refunded.",
    background: "bg-purple-50",
    border: "border-purple-200",
    iconBackground: "bg-purple-100",
    iconColor: "text-purple-600",
    titleColor: "text-purple-800",
    textColor: "text-purple-700",
  },
};

function PaymentConfirmContent() {
  const searchParams = useSearchParams();
  const paymentId = searchParams.get("paymentId");

  const initialVerificationStarted = useRef(false);
  const [verifiedPayment, setVerifiedPayment] = useState<any>(null);
  const [verificationError, setVerificationError] = useState<string | null>(null);

  const {
    data: paymentData,
    loading: paymentLoading,
    refetch: refetchPayment,
  } = useQuery<any>(GET_PAYMENT, {
    variables: { id: paymentId },
    skip: !paymentId,
    fetchPolicy: "network-only",
  });

  const bookingId =
    verifiedPayment?.bookingId ||
    paymentData?.payment?.bookingId ||
    null;

  const {
    data: bookingData,
    loading: bookingLoading,
  } = useQuery<any>(BOOKING_BY_ID, {
    variables: { id: bookingId },
    skip: !bookingId,
    fetchPolicy: "network-only",
  });

  const [verifyPayPayPayment, { loading: verifying }] =
    useMutation<any>(VERIFY_PAYPAY_PAYMENT);

  const verifyNow = useCallback(async () => {
    if (!paymentId || verifying) return;

    setVerificationError(null);

    try {
      const result = await verifyPayPayPayment({
        variables: { paymentId },
      });

      const payment = result.data?.verifyPayPayPayment;

      if (!payment?.id || !payment?.status) {
        throw new Error("The server returned an invalid payment verification result.");
      }

      setVerifiedPayment(payment);
      await refetchPayment();
    } catch (error: any) {
      setVerificationError(
        error?.message || "Unable to verify the PayPay payment."
      );
    }
  }, [paymentId, verifying, verifyPayPayPayment, refetchPayment]);

  useEffect(() => {
    if (!paymentId || initialVerificationStarted.current) return;

    initialVerificationStarted.current = true;
    void verifyNow();
  }, [paymentId, verifyNow]);

  const loading = paymentLoading || bookingLoading;
  const booking = bookingData?.booking ?? null;

  // A database query alone must not produce a success screen.
  // Only the verifyPayPayPayment mutation result can confirm success here.
  const status = verifiedPayment?.status || "PROCESSING";
  const config = STATUS_CONFIG[status] || STATUS_CONFIG.PROCESSING;

  const amount =
    verifiedPayment?.amount ??
    paymentData?.payment?.amount ??
    null;

  const createdAt =
    verifiedPayment?.createdAt ??
    paymentData?.payment?.createdAt ??
    null;

  if (!paymentId) {
    return (
      <>
        <Navbar />
        <main className="min-h-screen flex items-center justify-center bg-gray-50 p-6">
          <div className="w-full max-w-md rounded-2xl border bg-white p-8 text-center">
            <h1 className="text-xl font-bold text-gray-900">Missing Payment ID</h1>
            <p className="mt-3 text-gray-600">
              The PayPay return URL does not contain a payment ID.
            </p>
            <Link href="/payments" className="mt-6 inline-block text-blue-600">
              View Payment History
            </Link>
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      <Navbar />
      <main className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="w-full max-w-lg">
          <section className={`overflow-hidden rounded-2xl border ${config.border} ${config.background} shadow-sm`}>
            <div className="flex justify-center pt-8">
              <div className={`flex h-20 w-20 items-center justify-center rounded-full ${config.iconBackground}`}>
                {verifying ? (
                  <span className="h-9 w-9 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
                ) : (
                  <span className={`text-4xl font-bold ${config.iconColor}`}>
                    {config.icon}
                  </span>
                )}
              </div>
            </div>

            <div className="px-6 pb-4 pt-4 text-center">
              <h1 className={`text-2xl font-bold ${config.titleColor}`}>
                {verifying ? "Verifying PayPay Payment..." : config.title}
              </h1>
              <p className={`mt-2 ${config.textColor}`}>
                {verifying
                  ? "Checking the actual transaction status with PayPay."
                  : config.subtitle}
              </p>
            </div>

            {verificationError && (
              <div className="mx-6 mb-4 rounded-lg border border-red-200 bg-white p-4">
                <p className="text-sm font-medium text-red-700">
                  Verification could not be completed.
                </p>
                <p className="mt-1 break-words text-sm text-gray-600">
                  {verificationError}
                </p>
              </div>
            )}

            {(verifiedPayment || paymentData?.payment) && (
              <div className="mx-6 my-4 space-y-3 rounded-xl bg-white p-4">
                <div className="flex justify-between gap-4 text-sm">
                  <span className="text-gray-500">Payment ID</span>
                  <span className="break-all text-right font-mono text-gray-900">
                    {paymentId}
                  </span>
                </div>

                <div className="flex justify-between text-sm">
                  <span className="text-gray-500">Amount</span>
                  <span className="font-semibold text-gray-900">
                    {formatJPY(amount)}
                  </span>
                </div>

                <div className="flex justify-between text-sm">
                  <span className="text-gray-500">Status</span>
                  <span className={`font-semibold ${config.textColor}`}>
                    {verifiedPayment ? status : "Awaiting verification"}
                  </span>
                </div>

                {createdAt && (
                  <div className="flex justify-between gap-4 text-sm">
                    <span className="text-gray-500">Created</span>
                    <span className="text-right text-gray-900">
                      {new Date(createdAt).toLocaleString("ja-JP")}
                    </span>
                  </div>
                )}
              </div>
            )}

            {booking && (
              <div className="mx-6 mb-4 space-y-3 rounded-xl bg-white p-4">
                <h2 className="text-sm font-semibold text-gray-900">
                  Booking Details
                </h2>
                <div className="flex justify-between gap-4 text-sm">
                  <span className="text-gray-500">Listing</span>
                  <span className="max-w-[220px] truncate text-right text-gray-900">
                    {booking.listing?.title || "Accommodation"}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-gray-500">Check-in</span>
                  <span className="text-gray-900">
                    {booking.checkInDate
                      ? new Date(booking.checkInDate).toLocaleDateString("ja-JP")
                      : "—"}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-gray-500">Check-out</span>
                  <span className="text-gray-900">
                    {booking.checkOutDate
                      ? new Date(booking.checkOutDate).toLocaleDateString("ja-JP")
                      : "—"}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-gray-500">Booking Total</span>
                  <span className="font-bold text-gray-900">
                    {formatJPY(booking.price)}
                  </span>
                </div>
              </div>
            )}

            {loading && (
              <div className="mx-6 mb-4 rounded-xl bg-white p-4 text-center text-sm text-gray-500">
                Loading payment and booking details...
              </div>
            )}

            <div className="px-6 pb-6">
              {(status === "PENDING" || status === "PROCESSING" || verificationError) && (
                <button
                  type="button"
                  onClick={() => void verifyNow()}
                  disabled={verifying}
                  className="w-full rounded-xl bg-blue-600 py-3 font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {verifying ? "Verifying..." : "Check Payment Status Again"}
                </button>
              )}

              {status === "FAILED" && bookingId && (
                <Link
                  href={`/payments/pay?bookingId=${encodeURIComponent(bookingId)}`}
                  className="block w-full rounded-xl bg-blue-600 py-3 text-center font-semibold text-white hover:bg-blue-700"
                >
                  Try Payment Again
                </Link>
              )}

              {status === "SUCCEEDED" && (
                <p className="text-center text-sm font-medium text-green-800">
                  Your payment has been verified successfully.
                </p>
              )}
            </div>
          </section>

          <div className="mt-6 space-y-3">
            {bookingId && (
              <Link
                href={`/bookings/${bookingId}`}
                className="block w-full rounded-xl bg-blue-600 py-3 text-center font-semibold text-white hover:bg-blue-700"
              >
                View Booking
              </Link>
            )}

            <Link
              href="/payments"
              className="block w-full rounded-xl border border-gray-300 py-3 text-center font-semibold text-gray-700 hover:bg-gray-100"
            >
              View Payment History
            </Link>

            <Link
              href="/"
              className="block w-full py-3 text-center text-gray-500 hover:text-gray-700"
            >
              Back to Home
            </Link>
          </div>
        </div>
      </main>
    </>
  );
}

export default function PaymentConfirmPage() {
  return (
    <Suspense
      fallback={
        <>
          <Navbar />
          <main className="min-h-screen flex items-center justify-center bg-gray-50">
            <p className="text-gray-500">Loading...</p>
          </main>
        </>
      }
    >
      <PaymentConfirmContent />
    </Suspense>
  );
}
