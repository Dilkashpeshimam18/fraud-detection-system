"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, ChevronRight, Menu } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useOpenAlertCount } from "@/hooks/use-alerts";
import { ConnectionStatus } from "./ConnectionStatus";
import { findNavItem } from "./navigation";
import styles from "./Header.module.css";

export interface HeaderProps {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
}

function OpenAlertsBell() {
  const { data: openCount, isSuccess } = useOpenAlertCount();
  // Only rendered once the real count is known; hidden when the API is unavailable.
  if (!isSuccess) return null;
  const label = openCount === 1 ? "1 open fraud alert" : `${openCount} open fraud alerts`;
  return (
    <Link href="/alerts" className={styles.bell} aria-label={label} title={label}>
      <Bell size={17} aria-hidden="true" />
      {openCount > 0 && <span className={styles.count}>{openCount > 99 ? "99+" : openCount}</span>}
    </Link>
  );
}

export function Header({ sidebarOpen, onToggleSidebar }: HeaderProps) {
  const pathname = usePathname();
  const page = findNavItem(pathname);
  const title = page?.label ?? "FraudGuard";

  return (
    <header className={styles.header}>
      <Button
        className={styles.menuButton}
        variant="ghost"
        iconOnly
        aria-label={sidebarOpen ? "Close navigation" : "Open navigation"}
        aria-expanded={sidebarOpen}
        aria-controls="app-sidebar"
        icon={<Menu size={18} />}
        onClick={onToggleSidebar}
      />
      <div className={styles.titles}>
        <nav aria-label="Breadcrumb">
          <ol className={styles.breadcrumbs}>
            <li>
              <Link href="/dashboard">FraudGuard</Link>
            </li>
            {page && (
              <>
                <li aria-hidden="true">
                  <ChevronRight size={12} />
                </li>
                <li className={styles.crumbCurrent} aria-current="page">
                  {page.label}
                </li>
              </>
            )}
          </ol>
        </nav>
        <h1 className={styles.title}>{title}</h1>
      </div>
      <div className={styles.actions}>
        <OpenAlertsBell />
        <ConnectionStatus />
      </div>
    </header>
  );
}
