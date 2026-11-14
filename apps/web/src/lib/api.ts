export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
}

export interface AuthResponse { user: PublicUser; }

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) { super(message); }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    ...init,
    credentials: 'include',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  if (!response.ok) {
    const json: unknown = await response.json().catch(() => ({}));
    const data = json as { message?: string | string[] };
    const message = Array.isArray(data.message) ? data.message.join('. ') : data.message;
    throw new ApiError(message ?? 'Something went wrong. Please try again.', response.status);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
