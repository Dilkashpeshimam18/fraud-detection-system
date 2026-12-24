import axios, { type AxiosInstance, type AxiosRequestConfig } from "axios";
import { apiConfig } from "./config";
import { toApiError } from "./errors";
import { SESSION_ENDED_EVENT, SESSION_REQUIRED_HEADER } from "./session";

/**
 * Create the Axios instance used by every service module.
 *
 * - baseURL: NEXT_PUBLIC_API_BASE_URL (default: same-origin proxy /api/backend).
 * - No credentials or API keys are attached here: the production key is added
 *   server-side by the proxy route, so it never reaches the browser bundle.
 * - Every error is normalised to ApiError by the response interceptor.
 * - When the dashboard session has ended, SESSION_ENDED_EVENT tells the UI.
 */
export function createApiClient(config: AxiosRequestConfig = {}): AxiosInstance {
  const instance = axios.create({
    baseURL: apiConfig.baseUrl,
    timeout: apiConfig.timeoutMs,
    headers: { Accept: "application/json" },
    withCredentials: false,
    ...config,
  });

  instance.interceptors.response.use(
    (response) => response,
    (error: unknown) => {
      if (axios.isAxiosError(error) && error.response?.status === 401 && error.response.headers[SESSION_REQUIRED_HEADER]) {
        window.dispatchEvent(new Event(SESSION_ENDED_EVENT));
      }
      return Promise.reject(toApiError(error));
    },
  );

  return instance;
}

export const apiClient = createApiClient();

/** Typed GET helper returning the response body. */
export async function apiGet<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const response = await apiClient.get<T>(url, config);
  return response.data;
}

export async function apiPost<T, B = unknown>(url: string, body?: B, config?: AxiosRequestConfig): Promise<T> {
  const response = await apiClient.post<T>(url, body, config);
  return response.data;
}

export async function apiPatch<T, B = unknown>(url: string, body: B, config?: AxiosRequestConfig): Promise<T> {
  const response = await apiClient.patch<T>(url, body, config);
  return response.data;
}

export async function apiPut<T, B = unknown>(url: string, body: B, config?: AxiosRequestConfig): Promise<T> {
  const response = await apiClient.put<T>(url, body, config);
  return response.data;
}
