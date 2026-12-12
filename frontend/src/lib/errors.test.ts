import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import { describe, expect, it } from "vitest";
import { ApiError, toApiError } from "./errors";

function httpError(status: number, data: unknown, headers: Record<string, string> = {}): AxiosError {
  const response = { status, data, headers, statusText: "", config: { headers: new AxiosHeaders() } } as AxiosResponse;
  return new AxiosError("fail", "ERR_BAD_RESPONSE", undefined, undefined, response);
}

describe("toApiError", () => {
  it("uses FastAPI string details", () => {
    const error = toApiError(httpError(404, { detail: "Transaction 9 not found." }, { "x-request-id": "abc" }));
    expect(error).toBeInstanceOf(ApiError);
    expect(error.kind).toBe("http");
    expect(error.status).toBe(404);
    expect(error.message).toBe("Transaction 9 not found.");
    expect(error.requestId).toBe("abc");
    expect(error.isClientError).toBe(true);
    expect(error.isRetryable).toBe(false);
  });

  it("maps 422 validation lists to field errors", () => {
    const error = toApiError(
      httpError(422, {
        detail: [
          { type: "less_than_equal", loc: ["query", "limit"], msg: "Input should be less than or equal to 100", input: "500" },
          { type: "value_error", loc: ["body", "transactions", 0, "Amount"], msg: "Value error, bad", input: -1 },
        ],
      }),
    );
    expect(error.status).toBe(422);
    expect(error.message).toBe("Some values are not valid.");
    expect(error.fieldErrors).toEqual([
      { field: "limit", message: "Input should be less than or equal to 100" },
      { field: "transactions.0.Amount", message: "bad" },
    ]);
  });

  it("uses a status message for the proxy's plain-text 401 instead of echoing the body", () => {
    const error = toApiError(httpError(401, "Unauthorized"));
    expect(error.message).toBe("Not authorised: the API key is missing or invalid.");
  });

  it("treats 503 and 504 as retryable, and 504 as a timeout", () => {
    expect(toApiError(httpError(503, { detail: "Database is unavailable." })).isRetryable).toBe(true);
    const timeout = toApiError(httpError(504, { detail: "The fraud API did not respond in time." }));
    expect(timeout.kind).toBe("timeout");
  });

  it("classifies network errors, timeouts and cancellations", () => {
    expect(toApiError(new AxiosError("Network Error", "ERR_NETWORK")).kind).toBe("network");
    expect(toApiError(new AxiosError("timeout", "ECONNABORTED")).kind).toBe("timeout");
    expect(toApiError(new AxiosError("canceled", "ERR_CANCELED")).kind).toBe("cancelled");
  });

  it("wraps unknown values", () => {
    expect(toApiError(new Error("boom")).kind).toBe("unknown");
    expect(toApiError("x").message).toBe("Unexpected error.");
  });

  it("returns ApiError instances unchanged", () => {
    const original = new ApiError("http", "x", { status: 409 });
    expect(toApiError(original)).toBe(original);
  });
});
