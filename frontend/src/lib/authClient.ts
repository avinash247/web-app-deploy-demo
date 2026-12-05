import { getGrpcBaseUrl } from "./grpcClient";

export interface AuthUser {
  username: string;
  role: "Member" | "Admin" | string;
}

function getAuthPrefix(): string {
  if (process.env.NEXT_PUBLIC_GRPC_URL) {
    return `${process.env.NEXT_PUBLIC_GRPC_URL.replace(/\/$/, "")}/auth`;
  }
  return `${getGrpcBaseUrl().replace(/\/$/, "")}/api/auth`;
}

interface SessionResponse {
  authenticated: boolean;
  user: AuthUser | null;
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const res = await fetch(`${getAuthPrefix()}/session`, {
    method: "GET",
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(`Session check failed (${res.status})`);
  }
  const data = (await res.json()) as SessionResponse;
  return data.authenticated ? data.user : null;
}

export async function loginWithCredentials(username: string, password: string): Promise<AuthUser> {
  const res = await fetch(`${getAuthPrefix()}/login`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });

  if (res.status === 401) {
    throw new Error("Invalid username or password.");
  }
  if (!res.ok) {
    throw new Error(`Sign in failed (${res.status})`);
  }
  return (await res.json()) as AuthUser;
}

export async function logoutSession(): Promise<void> {
  const res = await fetch(`${getAuthPrefix()}/logout`, {
    method: "POST",
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(`Sign out failed (${res.status})`);
  }
}
