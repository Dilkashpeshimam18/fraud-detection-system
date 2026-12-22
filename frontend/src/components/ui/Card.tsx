import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";
import styles from "./Card.module.css";

export interface CardProps extends HTMLAttributes<HTMLElement> {
  elevated?: boolean;
  padded?: boolean;
  as?: "section" | "article" | "div";
}

export function Card({ elevated, padded, as: Tag = "section", className, ...rest }: CardProps) {
  return <Tag className={cn(styles.card, elevated && styles.elevated, padded && styles.padded, className)} {...rest} />;
}

export function CardHeader({
  title,
  description,
  actions,
  titleAs: Title = "h2",
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  titleAs?: "h2" | "h3";
}) {
  return (
    <header className={styles.header}>
      <div className={styles.titles}>
        <Title className={styles.title}>{title}</Title>
        {description && <p className={styles.description}>{description}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}

export function CardBody({ flush, className, ...rest }: HTMLAttributes<HTMLDivElement> & { flush?: boolean }) {
  return <div className={cn(styles.body, flush && styles.flush, className)} {...rest} />;
}

export function CardFooter({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn(styles.footer, className)} {...rest} />;
}
