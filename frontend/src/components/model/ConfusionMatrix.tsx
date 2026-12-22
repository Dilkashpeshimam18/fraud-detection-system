import { formatNumber } from "@/lib/utils";
import type { ConfusionMatrix as Matrix } from "@/types/monitoring";
import styles from "./Model.module.css";

/** 2×2 confusion matrix: rows are actual outcomes, columns are model decisions. */
export function ConfusionMatrix({ matrix, caption }: { matrix: Matrix; caption: string }) {
  return (
    <table className={styles.matrix}>
      <caption className="visually-hidden">{caption}</caption>
      <thead>
        <tr>
          <td />
          <th scope="col">Predicted legitimate</th>
          <th scope="col">Predicted fraud</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">Actual legitimate</th>
          <td data-kind="correct">
            <span className={styles.matrixValue}>{formatNumber(matrix.true_negatives)}</span>
            <span className={styles.matrixLabel}>True negatives</span>
          </td>
          <td data-kind="error">
            <span className={styles.matrixValue}>{formatNumber(matrix.false_positives)}</span>
            <span className={styles.matrixLabel}>False positives</span>
          </td>
        </tr>
        <tr>
          <th scope="row">Actual fraud</th>
          <td data-kind="error">
            <span className={styles.matrixValue}>{formatNumber(matrix.false_negatives)}</span>
            <span className={styles.matrixLabel}>False negatives</span>
          </td>
          <td data-kind="correct">
            <span className={styles.matrixValue}>{formatNumber(matrix.true_positives)}</span>
            <span className={styles.matrixLabel}>True positives</span>
          </td>
        </tr>
      </tbody>
    </table>
  );
}
