
"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  Suspense,
} from "react";
import { useMutation, useQuery } from "@apollo/client/react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";

import Navbar from "@/app/components/navbar";
import { GET_PAYMENT } from "@/app/graphql/payment/queries/payment";
import { CREATE_PAYPAY_PAYMENT } from "@/app/graphql/payment/mutations/payment";

type PaymentPageState =
  | "preparing"
  | "creating"
  | "redirecting"
  | "error";
interface PaymentQueryData {
  payment: {
    id: string;
    bookingId: string;
    status: string;
  } | null;
}

interface PaymentQueryVariables {
  id: string;
}

interface CreatePayPayPaymentData {
  createPayPayPayment: {
    paymentId: string;
    merchantPaymentId: string;
    redirectUrl: string;
    status: string;
  };
}

interface CreatePayPayPaymentVariables {
  bookingId: string;
}
function PaymentPageContent() {
  const searchParams = useSearchParams();

  const paymentId = searchParams.get("paymentId");
  const bookingIdFromUrl = searchParams.get("bookingId");

  const startedRef = useRef(false);

  const [pageState, setPageState] =
    useState<PaymentPageState>("preparing");

  const [message, setMessage] = useState(
    "正在准备 PayPay 支付..."
  );

  const [createPayPayPayment] = useMutation<CreatePayPayPaymentData, CreatePayPayPaymentVariables>(
    CREATE_PAYPAY_PAYMENT
  );

  // 兼容旧的支付历史记录链接。
  // 如果 URL 已有 bookingId，则不需要再查询 Payment。
  const {
    data: paymentData,
    loading: paymentLoading,
    error: paymentError,
  } = useQuery<PaymentQueryData, PaymentQueryVariables>(GET_PAYMENT, {
    variables: { id: paymentId ?? "" },
    skip: !paymentId || !!bookingIdFromUrl,
    fetchPolicy: "network-only",
  });

  const bookingId =
    bookingIdFromUrl ||
    paymentData?.payment?.bookingId || // プロパティ 'payment' は型 '{}' に存在しません。
    "";

  const startPayment = useCallback(async () => {
    if (!bookingId || startedRef.current) {
      return;
    }

    startedRef.current = true;
    setPageState("creating");
    setMessage("正在向 PayPay 创建支付订单...");

    try {
      const result = await createPayPayPayment({
        variables: { bookingId },
      });


      const response =
        result.data?.createPayPayPayment; // プロパティ 'createPayPayPayment' は型 '{}' に存在しません。

      if (!response?.paymentId) {
        throw new Error(
          "后端没有返回有效的 Payment ID"
        );
      }

      if (!response.redirectUrl) {
        throw new Error(
          "PayPay 没有返回支付页面地址"
        );
      }

      let redirectUrl: URL;

      try {
        redirectUrl = new URL(response.redirectUrl);
      } catch {
        throw new Error(
          "PayPay 返回的支付地址无效"
        );
      }

      // 只允许 HTTPS 的 PayPay Cashier 地址。
      const allowedHosts = [
        "stg-www.sandbox.paypay.ne.jp",
        "www.paypay.ne.jp",
      ];

      if (
        redirectUrl.protocol !== "https:" ||
        !allowedHosts.includes(redirectUrl.hostname) ||
        !redirectUrl.pathname.startsWith("/app/cashier")
      ) {
        throw new Error(
          "PayPay 返回的收银台地址不符合预期"
        );
      }

      setPageState("redirecting");
      setMessage(
        "支付订单已创建，正在跳转到 PayPay..."
      );

      window.location.assign(redirectUrl.toString());
    } catch (error: unknown) {
      console.error(
        "PayPay payment creation failed:",
        error
      );

      startedRef.current = false;
      setPageState("error");

      setMessage(
        error instanceof Error
          ? error.message
          : "创建 PayPay 支付订单失败，请稍后重试。"
      );
    }
  }, [bookingId, createPayPayPayment]);

  useEffect(() => {
    if (bookingId) {
      void startPayment();
    }
  }, [bookingId, startPayment]);

  const waitingForBooking =
    !bookingId && !!paymentId && paymentLoading;

  const missingBooking =
    !bookingId &&
    !waitingForBooking &&
    (
      !paymentId ||
      !!paymentError ||
      !paymentData?.payment?.bookingId
    );

  return (
    <>
      <Navbar />

      <main className="min-h-screen bg-gray-50 px-4 py-12">
        <div className="mx-auto max-w-lg rounded-xl bg-white p-8 shadow">
          <h1 className="mb-6 text-2xl font-bold text-gray-900">
            PayPay Payment
          </h1>

          {waitingForBooking && (
            <p className="text-gray-600">
              正在查询预约信息...
            </p>
          )}

          {missingBooking && (
            <div className="space-y-4">
              <p className="text-red-600">
                无法取得有效的预约编号。
                请从预约详情页面重新进入支付。
              </p>

              <Link
                href="/bookings"
                className="inline-block rounded-lg bg-blue-600 px-5 py-3 text-white hover:bg-blue-700"
              >
                返回我的预约
              </Link>
            </div>
          )}

          {bookingId && (
            <div className="space-y-5">
              <div className="rounded-lg bg-gray-50 p-4">
                <p className="text-sm text-gray-500">
                  Booking ID
                </p>

                <p className="break-all font-medium text-gray-900">
                  {bookingId}
                </p>
              </div>

              <div
                className={`rounded-lg border p-4 ${
                  pageState === "error"
                    ? "border-red-200 bg-red-50"
                    : "border-blue-200 bg-blue-50"
                }`}
              >
                <p
                  className={
                    pageState === "error"
                      ? "font-medium text-red-900"
                      : "font-medium text-blue-900"
                  }
                >
                  {message}
                </p>
              </div>

              {(pageState === "creating" ||
                pageState === "redirecting") && (
                <p className="text-sm text-gray-500">
                  请稍候，不要关闭此页面。
                </p>
              )}

              {pageState === "error" && (
                <button
                  type="button"
                  onClick={() => void startPayment()}
                  className="w-full rounded-lg bg-red-500 px-5 py-3 font-semibold text-white hover:bg-red-600"
                >
                  重试 PayPay 支付
                </button>
              )}

              <p className="text-sm text-gray-500">
                页面将跳转到 PayPay 官方收银台。
                支付完成后，系统会向服务器验证真实支付结果。
              </p>
            </div>
          )}

          <div className="mt-8 border-t pt-5">
            <Link
              href="/bookings"
              className="text-sm text-blue-600 hover:underline"
            >
              返回我的预约
            </Link>
          </div>
        </div>
      </main>
    </>
  );
}

export default function PaymentPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-gray-600">
          Loading payment page...
        </div>
      }
    >
      <PaymentPageContent />
    </Suspense>
  );
}
