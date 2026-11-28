//src/core/payment/infra/provider/paypay/paypay.client.ts


import axios, { AxiosError, AxiosInstance } from "axios";
import { createHash, createHmac, randomUUID } from "crypto";

export interface PayPayCreateCodeInput {
  merchantPaymentId: string;
  amount: number;
  redirectUrl?: string;
}

export interface PayPayCreateCodeResult {
  codeId: string;
  url: string;
  deeplink?: string;
  merchantPaymentId: string;
  status?: string;
}

export interface PayPayPaymentDetails {
  paymentId?: string;
  status: string;
  acceptedAt?: number;
  requestedAt?: number;
  amount?: {
    amount: number;
    currency: string;
  };
}

interface PayPayApiResponse<T> {
  resultInfo?: {
    code?: string;
    message?: string;
    codeId?: string;
  };
  data?: T;
}

/**
 * A typed error returned by PayPay.
 *
 * The caller must inspect `code` before deciding
 * whether a payment attempt can be marked as FAILED.
 */
export class PayPayApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly httpStatus?: number,
  ) {
    super(`PayPay API error: ${code} - ${message}`);
    this.name = "PayPayApiError";
    Object.setPrototypeOf(this, PayPayApiError.prototype);
  }
}

export class PayPayClient {
  private readonly http: AxiosInstance;
  private readonly apiKey: string;
  private readonly apiSecret: string;
  private readonly baseUrl: string;

  private readonly contentType = "application/json;charset=UTF-8";

  constructor() {
    const environment = (
      process.env.PAYPAY_ENV ?? "sandbox"
    ).toLowerCase();

    if (
      environment !== "sandbox" &&
      environment !== "production"
    ) {
      throw new Error(`Unsupported PAYPAY_ENV: ${environment}`);
    }

    this.baseUrl =
      environment === "production"
        ? "https://apigw.paypay.ne.jp"
        : "https://apigw.sandbox.paypay.ne.jp";

    this.apiKey = process.env.PAYPAY_API_KEY ?? "";
    this.apiSecret = process.env.PAYPAY_API_SECRET ?? "";

    this.http = axios.create({
      baseURL: this.baseUrl,
      timeout: 30000,
      headers: {
        Accept: "application/json",
      },
    });
  }

  private ensureCredentials(): void {
    if (!this.apiKey || !this.apiSecret) {
      throw new Error(
        "PayPay API credentials are not configured"
      );
    }
  }

  private createAuthorization(
    requestUrl: string,
    method: string,
    body?: string
  ): Record<string, string> {
    this.ensureCredentials();

    const nonce = randomUUID();
    const epoch = Math.floor(Date.now() / 1000).toString();

    const contentType = body ? this.contentType : "empty";

    const hash = body
      ? createHash("md5")
          .update(contentType)
          .update(body)
          .digest("base64")
      : "empty";

    const signatureSource = [
      requestUrl,
      method.toUpperCase(),
      nonce,
      epoch,
      contentType,
      hash,
    ].join("\n");

    const macData = createHmac("sha256", this.apiSecret)
      .update(signatureSource)
      .digest("base64");

    return {
      Authorization:
        `hmac OPA-Auth:${this.apiKey}:${macData}:${nonce}:${epoch}:${hash}`,
      ...(body ? { "Content-Type": this.contentType } : {}),
    };
  }

  private extractErrorInfo(data: unknown): {
    code?: string;
    message?: string;
  } {
    if (!data || typeof data !== "object") {
      return {};
    }

    const body = data as Record<string, unknown>;

    const resultInfo =
      body.resultInfo &&
      typeof body.resultInfo === "object"
        ? (body.resultInfo as Record<string, unknown>)
        : undefined;

    return {
      code:
        typeof resultInfo?.code === "string"
          ? resultInfo.code
          : typeof body.code === "string"
            ? body.code
            : undefined,

      message:
        typeof resultInfo?.message === "string"
          ? resultInfo.message
          : typeof body.message === "string"
            ? body.message
            : undefined,
    };
  }

private normalizeHttpError(error: unknown): never {
  if (!axios.isAxiosError(error)) {
    throw error;
  }

  const axiosError = error as AxiosError<unknown>;

  const info = this.extractErrorInfo(
    axiosError.response?.data
  );

  const isTimeout =
    axiosError.code === "ECONNABORTED" ||
    axiosError.code === "ETIMEDOUT";

  const errorCode =
    info.code ??
    (isTimeout
      ? "PAYPAY_REQUEST_TIMEOUT"
      : `HTTP_${axiosError.response?.status ?? "NETWORK"}`);

  const errorMessage =
    info.message ??
    (isTimeout
      ? `PayPay API request timed out. Axios code: ${axiosError.code}`
      : `${axiosError.message}. Axios code: ${axiosError.code ?? "UNKNOWN"}`);

  throw new PayPayApiError(
    errorCode,
    errorMessage,
    axiosError.response?.status
  );
}

  private extractData<T>(
    response: PayPayApiResponse<T>
  ): T {
    if (response.resultInfo?.code !== "SUCCESS") {
      throw new PayPayApiError(
        response.resultInfo?.code ?? "UNKNOWN",
        response.resultInfo?.message ?? "No error message"
      );
    }

    if (!response.data) {
      throw new Error(
        "PayPay API returned an empty data response"
      );
    }

    return response.data;
  }

  async createCode(
    input: PayPayCreateCodeInput
  ): Promise<PayPayCreateCodeResult> {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(input.merchantPaymentId)) {
      throw new Error("Invalid PayPay merchantPaymentId");
    }

    if (
      !Number.isSafeInteger(input.amount) ||
      input.amount <= 0
    ) {
      throw new Error(
        "PayPay amount must be a positive integer in JPY"
      );
    }

    const redirectUrl =
      input.redirectUrl ?? process.env.PAYPAY_REDIRECT_URL;

    if (!redirectUrl) {
      throw new Error("PAYPAY_REDIRECT_URL is not configured");
    }

    const requestUrl = "/v2/codes";

    const requestBody = {
      merchantPaymentId: input.merchantPaymentId,
      amount: {
        amount: input.amount,
        currency: "JPY",
      },
      codeType: "ORDER_QR",
      redirectUrl,
      redirectType: "WEB_LINK",
      isAuthorization: false,
    };

    const body = JSON.stringify(requestBody);

    const headers = this.createAuthorization(
      requestUrl,
      "POST",
      body
    );

    try {
      const response =
        await this.http.post<
          PayPayApiResponse<PayPayCreateCodeResult>
        >(requestUrl, body, { headers });

      const result = this.extractData(response.data);

      if (
        !result.codeId ||
        !result.url ||
        result.merchantPaymentId !== input.merchantPaymentId
      ) {
        throw new Error(
          "PayPay returned incomplete or mismatched payment data"
        );
      }

      return result;
    } catch (error) {
      this.normalizeHttpError(error);
    }
  }

  async getPaymentDetails(
    merchantPaymentId: string
  ): Promise<PayPayPaymentDetails> {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(merchantPaymentId)) {
      throw new Error("Invalid PayPay merchantPaymentId");
    }

    const requestUrl =
      `/v2/codes/payments/${encodeURIComponent(merchantPaymentId)}`;

    const headers = this.createAuthorization(
      requestUrl,
      "GET"
    );

    try {
      const response =
        await this.http.get<
          PayPayApiResponse<PayPayPaymentDetails>
        >(requestUrl, { headers });

      

const result = this.extractData(response.data);

if (!result.status) {
  throw new Error(
    "PayPay returned payment details without a status"
  );
}

return result;
    } catch (error) {
      this.normalizeHttpError(error);
    }
  }
}
