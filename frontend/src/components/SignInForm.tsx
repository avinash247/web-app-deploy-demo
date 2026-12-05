"use client";

import { useState, type FormEvent } from "react";
import { loginWithCredentials, type AuthUser } from "@/lib/authClient";
import { getErrorMessage } from "@/lib/errorUtils";
import styles from "./Workspace.module.css";

interface SignInFormProps {
  initialError?: string | null;
  onSignedIn: (user: AuthUser) => void;
}

export function SignInForm({ initialError = null, onSignedIn }: SignInFormProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(initialError);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setError("Please enter both username and password.");
      return;
    }

    setSigningIn(true);
    setError(null);
    try {
      const signedIn = await loginWithCredentials(trimmedUser, password);
      setPassword("");
      onSignedIn(signedIn);
    } catch (err) {
      setError(getErrorMessage(err, "Failed to sign in"));
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <section aria-label="Sign in" className={styles.card}>
      <h2 style={{ margin: "0 0 0.5rem", fontSize: "1.25rem" }}>Sign in to Task Board</h2>
      <p className={styles.muted} style={{ margin: "0 0 1rem" }}>
        Protected by HttpOnly cookie authentication and role-based gRPC authorization.
      </p>

      {error && (
        <div role="alert" className={styles.alert}>
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className={styles.formGrid} style={{ marginBottom: 0 }}>
        <label className={styles.label}>
          Username
          <input
            type="text"
            aria-label="Username"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            disabled={signingIn}
            className={styles.input}
          />
        </label>
        <label className={styles.label}>
          Password
          <input
            type="password"
            aria-label="Password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={signingIn}
            className={styles.input}
          />
        </label>
        <button type="submit" disabled={signingIn} className={styles.primaryButton}>
          {signingIn ? "Signing in..." : "Sign In"}
        </button>
      </form>

      <p className={styles.muted} style={{ fontSize: "0.8125rem", margin: "1rem 0 0" }}>
        Demo accounts: <code>alice</code> / <code>AlicePass123!</code> (Member) or{" "}
        <code>admin</code> / <code>AdminPass123!</code> (Admin)
      </p>
    </section>
  );
}
