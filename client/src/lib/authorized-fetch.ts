import { API_URL } from "./api";
import { useAuthStore } from "../store/auth-store";

export async function authorizedFetch(path: string, init: RequestInit = {}) {
  const { token, refreshSession, logout } = useAuthStore.getState();
  const headers = new Headers(init.headers);

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });

  if (response.status !== 401 || init.signal?.aborted) {
    return response;
  }

  const refreshed = await refreshSession();

  if (!refreshed) {
    await logout();
    return response;
  }

  const nextToken = useAuthStore.getState().token;
  const retryHeaders = new Headers(init.headers);

  if (nextToken) {
    retryHeaders.set("Authorization", `Bearer ${nextToken}`);
  }

  return fetch(`${API_URL}${path}`, {
    ...init,
    headers: retryHeaders,
    credentials: "include",
  });
}
