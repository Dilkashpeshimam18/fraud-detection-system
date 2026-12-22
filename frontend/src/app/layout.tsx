import type { Metadata, Viewport } from "next";
import { AppProviders } from "@/providers/AppProviders";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "FraudGuard", template: "%s · FraudGuard" },
  description: "FraudGuard — Fraud Detection & Intelligence Platform",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#0B1120",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
