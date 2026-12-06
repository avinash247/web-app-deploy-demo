"use client";

import { useId, useState, type FormEvent } from "react";
import { loginWithCredentials, type AuthUser } from "@/lib/authClient";
import { getErrorMessage } from "@/lib/errorUtils";
import styles from "./Workspace.module.css";

interface SignInFormProps {
  initialError?: string | null;
  onSignedIn: (user: AuthUser) => void;
}

export function SignInForm({ initialError = null, onSignedIn }: SignInFormProps) {
  const passwordInputId = useId();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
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

  const fillDemoAccount = (demoUser: string, demoPassword: string) => {
    setUsername(demoUser);
    setPassword(demoPassword);
    setError(null);
  };

  return (
    <div className={styles.authPageWrap}>
      <section aria-label="Sign in" className={styles.authCard}>
        <h1 style={{ margin: "0 0 0.2rem", fontSize: "1.6rem", letterSpacing: "-0.02em" }}>
          Nudge
        </h1>
        <h2 style={{ margin: "0 0 0.45rem", fontSize: "1.15rem", color: "#e2e8f0" }}>
          Sign in to Nudge
        </h2>
        <p className={styles.muted} style={{ margin: "0 0 1.15rem" }}>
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
            placeholder="e.g., alice or admin"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            disabled={signingIn}
            className={styles.input}
          />
        </label>
        <div className={styles.label}>
          <label htmlFor={passwordInputId}>Password</label>
          <div className={styles.passwordWrap}>
            <input
              id={passwordInputId}
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Enter password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={signingIn}
              className={`${styles.input} ${styles.flex1}`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide secret" : "Show secret"}
              aria-pressed={showPassword}
              className={styles.secondaryButton}
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
        </div>
        <button type="submit" disabled={signingIn} className={styles.primaryButton}>
          {signingIn ? "Signing in..." : "Sign In"}
        </button>
      </form>

      <div className={styles.demoQuickFill}>
        <span className={styles.muted} style={{ fontSize: "0.78rem" }}>
          Quick-fill demo account:
        </span>
        <button
          type="button"
          onClick={() => fillDemoAccount("alice", "AlicePass123!")}
          className={styles.chip}
        >
          Member (alice)
        </button>
        <button
          type="button"
          onClick={() => fillDemoAccount("admin", "AdminPass123!")}
          className={styles.chip}
        >
          Admin (admin)
        </button>
      </div>
      </section>
    </div>
  );
}
