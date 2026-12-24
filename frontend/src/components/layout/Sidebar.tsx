"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Settings, ShieldCheck, UserRound, X } from "lucide-react";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { NAV_ITEMS, findNavItem } from "./navigation";
import styles from "./Sidebar.module.css";

export interface SidebarProps {
  username: string;
  open: boolean;
  onClose: () => void;
}

export function Sidebar({ username, open, onClose }: SidebarProps) {
  const pathname = usePathname();
  const active = findNavItem(pathname);

  return (
    <aside id="app-sidebar" className={cn(styles.sidebar, open && styles.open)} aria-label="Primary">
      <Link href="/dashboard" className={styles.brand} onClick={onClose}>
        <span className={styles.logo} aria-hidden="true">
          <ShieldCheck size={18} />
        </span>
        <span className={styles.brandText}>
          <span className={styles.brandName}>FraudGuard</span>
          <span className={styles.brandTagline}>Fraud Detection &amp; Intelligence</span>
        </span>
        <Button
          className={styles.closeButton}
          variant="ghost"
          size="sm"
          iconOnly
          aria-label="Close navigation"
          icon={<X size={16} />}
          onClick={(event) => {
            event.preventDefault();
            onClose();
          }}
        />
      </Link>

      <nav className={styles.nav} aria-label="Main navigation">
        <p className={styles.sectionLabel}>Workspace</p>
        <ul className={styles.list}>
          {NAV_ITEMS.map((item) => {
            const isActive = active?.href === item.href;
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className={cn(styles.link, isActive && styles.active)}
                  aria-current={isActive ? "page" : undefined}
                  onClick={onClose}
                >
                  <Icon size={17} className={styles.linkIcon} aria-hidden="true" />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className={styles.footer}>
        <span className={styles.disabledLink} aria-disabled="true" title="Settings are not available yet">
          <Settings size={17} className={styles.linkIcon} aria-hidden="true" />
          Settings
          <span className={styles.soon}>Soon</span>
        </span>
        <div className={styles.profile}>
          <span className={styles.avatar} aria-hidden="true">
            <UserRound size={16} />
          </span>
          <span className={styles.profileText}>
            <span className={styles.profileName} title={username}>
              {username}
            </span>
            <span className={styles.profileMeta}>Signed in</span>
          </span>
          <LogoutButton />
        </div>
      </div>
    </aside>
  );
}
