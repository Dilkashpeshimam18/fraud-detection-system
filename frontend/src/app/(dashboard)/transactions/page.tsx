import type { Metadata } from "next";
import { Suspense } from "react";
import { TransactionsView } from "@/components/transactions/TransactionsView";

export const metadata: Metadata = { title: "Transactions" };

// The view reads ?id= (open detail drawer) via useSearchParams, which needs a Suspense boundary.
export default function Page() {
  return (
    <Suspense>
      <TransactionsView />
    </Suspense>
  );
}
