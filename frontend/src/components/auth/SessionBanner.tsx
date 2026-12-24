"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { hardNavigate, loginPath, SESSION_ENDED_EVENT } from "@/lib/session";
import styles from "./Auth.module.css";

/** Shown instead of redirecting at once, so results on screen (e.g. a batch run) can still be saved. */
export function SessionBanner() {
  const [ended, setEnded] = useState(false);

  useEffect(() => {
    const onEnded = () => setEnded(true);
    window.addEventListener(SESSION_ENDED_EVENT, onEnded);
    return () => window.removeEventListener(SESSION_ENDED_EVENT, onEnded);
  }, []);

  if (!ended) return null;
  return (
    <div className={styles.banner} role="alert">
      <span>Your session has ended. Save anything you need from this page, then sign in again.</span>
      <Button size="sm" onClick={() => hardNavigate(loginPath(window.location.pathname + window.location.search))}>
        Sign in
      </Button>
    </div>
  );
}
