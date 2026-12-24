"use client";

import { LogOut } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { hardNavigate } from "@/lib/session";

export function LogoutButton() {
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error();
      hardNavigate("/login");
    } catch {
      setPending(false);
      toast.error("Could not sign out. You are still signed in; please try again.");
    }
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      iconOnly
      aria-label="Sign out"
      title="Sign out"
      icon={<LogOut size={15} />}
      loading={pending}
      onClick={signOut}
    />
  );
}
