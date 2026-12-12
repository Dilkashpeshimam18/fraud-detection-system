import styles from "./Button.module.css";

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <span role="status" aria-label={label} style={{ display: "inline-flex" }}>
      <span className={styles.spinner} aria-hidden="true" />
    </span>
  );
}
