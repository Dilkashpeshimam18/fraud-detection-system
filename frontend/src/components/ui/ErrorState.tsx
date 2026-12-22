import { AlertTriangle, RotateCw } from "lucide-react";
import { toApiError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { Button } from "./Button";
import styles from "./State.module.css";

export interface ErrorStateProps {
  error: unknown;
  title?: string;
  onRetry?: () => void;
  retrying?: boolean;
  compact?: boolean;
}

/** Shows a normalised API error (never raw responses) with an optional retry. */
export function ErrorState({ error, title = "Could not load data", onRetry, retrying, compact }: ErrorStateProps) {
  const apiError = toApiError(error);
  return (
    <div className={cn(styles.state, compact && styles.compact)} role="alert">
      <div className={cn(styles.icon, styles.errorIcon)} aria-hidden="true">
        <AlertTriangle size={20} />
      </div>
      <h3 className={styles.title}>{title}</h3>
      <p className={styles.description}>{apiError.message}</p>
      {(apiError.status || apiError.requestId) && (
        <p className={styles.meta}>
          {apiError.status ? `HTTP ${apiError.status}` : null}
          {apiError.status && apiError.requestId ? " · " : null}
          {apiError.requestId ? `Request ${apiError.requestId}` : null}
        </p>
      )}
      {onRetry && (
        <div className={styles.actions}>
          <Button variant="secondary" size="sm" icon={<RotateCw size={14} />} onClick={onRetry} loading={retrying}>
            Try again
          </Button>
        </div>
      )}
    </div>
  );
}
