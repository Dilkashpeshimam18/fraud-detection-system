"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { hardNavigate } from "@/lib/session";
import styles from "./Auth.module.css";

export function LoginForm({ returnTo }: { returnTo: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: data.get("username"), password: data.get("password") }),
      });
      if (response.ok) {
        hardNavigate(returnTo);
        return;
      }
      const body = (await response.json().catch(() => null)) as { detail?: string } | null;
      setError(body?.detail ?? "Sign-in failed. Please try again.");
      const password = form.elements.namedItem("password") as HTMLInputElement;
      password.value = "";
      password.focus();
    } catch {
      setError("Cannot reach the server. Check your connection and try again.");
    }
    setPending(false);
  }

  // method="post": if scripts have not loaded, the password must not end up in the URL.
  return (
    <form className={styles.form} method="post" action="/api/auth/login" onSubmit={onSubmit}>
      <Field label="Username">
        {({ id }) => (
          <Input id={id} name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus />
        )}
      </Field>
      <Field label="Password">
        {({ id }) => <Input id={id} name="password" type="password" autoComplete="current-password" required />}
      </Field>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" loading={pending}>
        Sign in
      </Button>
    </form>
  );
}
