import { isAxiosError } from "axios";
import type { ApiErrorBody, ValidationErrorItem } from "@/types/api";

export type ApiErrorKind =
  /** No response: API or proxy unreachable, DNS, CORS, offline. */
  | "network"
  /** Request exceeded the client timeout (or the proxy's upstream timeout). */
  | "timeout"
  /** The server answered with a non-2xx status. */
  | "http"
  /** The request was cancelled (e.g. a query was superseded). */
  | "cancelled"
  | "unknown";

export interface FieldError {
  field: string;
  message: string;
}

/** Normalised error thrown by every service function. Never contains secrets. */
export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;
  readonly fieldErrors: FieldError[];
  readonly requestId: string | null;

  constructor(
    kind: ApiErrorKind,
    message: string,
    options: { status?: number | null; fieldErrors?: FieldError[]; requestId?: string | null } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.kind = kind;
    this.status = options.status ?? null;
    this.fieldErrors = options.fieldErrors ?? [];
    this.requestId = options.requestId ?? null;
  }

  /** True for errors that are worth retrying automatically. */
  get isRetryable(): boolean {
    if (this.kind === "network" || this.kind === "timeout") return true;
    return this.status !== null && (this.status === 502 || this.status === 503 || this.status === 504);
  }

  get isClientError(): boolean {
    return this.status !== null && this.status >= 400 && this.status < 500;
  }
}

const STATUS_MESSAGES: Record<number, string> = {
  400: "The request was not valid.",
  401: "Not authorised: the API key is missing or invalid.",
  403: "Access to this resource is forbidden.",
  404: "The requested record was not found.",
  409: "The request conflicts with the current state of the record.",
  413: "The request is too large.",
  422: "Some values are not valid.",
  429: "Too many requests. Please wait and try again.",
  500: "The server encountered an error.",
  502: "The fraud API is unreachable.",
  503: "The service is temporarily unavailable.",
  504: "The fraud API did not respond in time.",
};

function fieldName(loc: (string | number)[]): string {
  // FastAPI locations look like ["body", "transactions", 0, "Amount"] or ["query", "limit"].
  const parts = loc.filter((part, index) => !(index === 0 && (part === "body" || part === "query" || part === "path")));
  return parts.length ? parts.join(".") : String(loc[0] ?? "request");
}

function isValidationList(detail: unknown): detail is ValidationErrorItem[] {
  return Array.isArray(detail) && detail.every((item) => item && typeof item === "object" && "msg" in item);
}

/** Turn an unknown thrown value (usually an AxiosError) into an ApiError. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;

  if (isAxiosError(error)) {
    if (error.code === "ERR_CANCELED") {
      return new ApiError("cancelled", "The request was cancelled.");
    }
    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
      return new ApiError("timeout", "The fraud API did not respond in time.");
    }
    const response = error.response;
    if (!response) {
      return new ApiError("network", "Cannot reach the fraud API. Check that it is running.");
    }

    const status = response.status;
    const requestId = (response.headers?.["x-request-id"] as string | undefined) ?? null;
    const body = response.data as Partial<ApiErrorBody> | string | undefined;
    const detail = typeof body === "object" && body !== null ? body.detail : undefined;
    const fallback = STATUS_MESSAGES[status] ?? `Request failed with status ${status}.`;

    if (isValidationList(detail)) {
      const fieldErrors = detail.map((item) => ({
        field: fieldName(item.loc),
        message: item.msg.replace(/^Value error, /, ""),
      }));
      const message = fieldErrors.length === 1 ? fieldErrors[0]!.message : STATUS_MESSAGES[422]!;
      return new ApiError("http", message, { status, fieldErrors, requestId });
    }
    // Errors from the hosting platform may be HTML or plain text; never echo arbitrary HTML/text bodies.
    const message = typeof detail === "string" && detail.trim() ? detail : fallback;
    const kind = status === 504 ? "timeout" : "http";
    return new ApiError(kind, message, { status, requestId });
  }

  if (error instanceof Error) return new ApiError("unknown", error.message || "Unexpected error.");
  return new ApiError("unknown", "Unexpected error.");
}

/** Human-readable message for UI display. */
export function errorMessage(error: unknown): string {
  return toApiError(error).message;
}
