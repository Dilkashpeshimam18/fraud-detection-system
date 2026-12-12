import { Activity, ArrowLeftRight, Brain, FlaskConical, LayoutDashboard, ShieldAlert, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
}

/** Primary navigation; also the source of page titles and breadcrumbs. */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/dashboard", label: "Overview", description: "System health and recent scoring activity.", icon: LayoutDashboard },
  { href: "/transactions", label: "Transactions", description: "Every transaction scored by the fraud model.", icon: ArrowLeftRight },
  { href: "/alerts", label: "Fraud Alerts", description: "Review and resolve alerts raised for fraudulent predictions.", icon: ShieldAlert },
  { href: "/prediction", label: "Prediction Studio", description: "Score transactions against the champion model.", icon: FlaskConical },
  { href: "/model", label: "Model Intelligence", description: "The model in service and its evaluation results.", icon: Brain },
  { href: "/monitoring", label: "Monitoring & Drift", description: "Service health, data drift and prediction drift.", icon: Activity },
];

export function findNavItem(pathname: string): NavItem | undefined {
  return NAV_ITEMS.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));
}
