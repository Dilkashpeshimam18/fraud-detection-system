import { ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import styles from "@/components/auth/Auth.module.css";
import { LoginForm } from "@/components/auth/LoginForm";
import { Card } from "@/components/ui/Card";
import { readSessionToken, SESSION_COOKIE } from "@/lib/server/auth/session";
import { safeReturnPath } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const returnTo = safeReturnPath((await searchParams).next);
  if (readSessionToken((await cookies()).get(SESSION_COOKIE)?.value)) redirect(returnTo);

  return (
    <main className={styles.page}>
      <Card elevated className={styles.card}>
        <div className={styles.brand}>
          <span className={styles.logo} aria-hidden="true">
            <ShieldCheck size={22} />
          </span>
          <div>
            <h1 className={styles.title}>Sign in to FraudGuard</h1>
            <p className={styles.tagline}>Fraud Detection &amp; Intelligence</p>
          </div>
        </div>
        <LoginForm returnTo={returnTo} />
      </Card>
    </main>
  );
}
