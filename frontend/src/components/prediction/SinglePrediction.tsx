"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ClipboardPaste, FlaskConical, RotateCcw, Send } from "lucide-react";
import { toast } from "sonner";
import { Button, Card, CardBody, CardHeader, ConfirmDialog, EmptyState, ErrorState, Field, Input } from "@/components/ui";
import { usePredict } from "@/hooks/use-predictions";
import { toApiError } from "@/lib/errors";
import { parsePastedRow } from "@/lib/prediction";
import { PCA_FEATURES, transactionInputSchema } from "@/lib/validation/transaction";
import type { PredictionResponse } from "@/types/prediction";
import type { PcaFeature, TransactionInput } from "@/types/transaction";
import { PredictionResult } from "./PredictionResult";
import styles from "./Prediction.module.css";

const GROUPS: { legend: string; features: PcaFeature[] }[] = [
  { legend: "PCA components V1–V14", features: PCA_FEATURES.slice(0, 14) },
  { legend: "PCA components V15–V28", features: PCA_FEATURES.slice(14) },
];

type FieldName = keyof TransactionInput;

/** Single-transaction scoring. Submitting stores the transaction, its prediction and (if fraud) an alert. */
export function SinglePrediction() {
  const form = useForm<TransactionInput>({ resolver: zodResolver(transactionInputSchema), mode: "onTouched" });
  const { register, handleSubmit, formState, reset, setValue, setError } = form;
  const mutation = usePredict();
  const [pending, setPending] = useState<TransactionInput | null>(null);
  const [result, setResult] = useState<PredictionResponse | null>(null);
  const [paste, setPaste] = useState("");
  const [pasteError, setPasteError] = useState<string | undefined>();

  const onValid = handleSubmit((values) => setPending(values));

  const confirm = () => {
    if (!pending) return;
    mutation.mutate(pending, {
      onSuccess: (response) => {
        setResult(response);
        setPending(null);
        toast.success(`Transaction #${response.transaction_id} scored`, {
          description: response.decision === "FRAUD" ? "Predicted fraud — an alert was raised." : "Predicted legitimate.",
        });
      },
      onError: (error) => {
        setPending(null);
        const apiError = toApiError(error);
        for (const fieldError of apiError.fieldErrors) {
          if (fieldError.field in transactionInputSchema.shape) setError(fieldError.field as FieldName, { message: fieldError.message });
        }
        toast.error("Scoring failed", { description: apiError.message });
      },
    });
  };

  const applyPaste = () => {
    const parsed = parsePastedRow(paste);
    if (parsed.error !== null) {
      setPasteError(parsed.error);
      return;
    }
    setPasteError(undefined);
    for (const [name, value] of Object.entries(parsed.values)) {
      setValue(name as FieldName, value, { shouldValidate: true, shouldDirty: true });
    }
  };

  const numberField = (name: FieldName, label: string, hint?: string) => (
    <Field key={name} label={label} hint={hint} error={formState.errors[name]?.message}>
      {({ id, describedBy, invalid }) => (
        <Input
          id={id}
          aria-describedby={describedBy}
          invalid={invalid}
          type="number"
          step="any"
          inputMode="decimal"
          monospace
          inputSize="sm"
          {...register(name, { valueAsNumber: true })}
        />
      )}
    </Field>
  );

  return (
    <div className={styles.layout}>
      <Card>
        <CardHeader title="Transaction input" description="All 30 fields are required, matching the API's TransactionInput schema." />
        <CardBody>
          <form className={styles.form} onSubmit={(event) => void onValid(event)} noValidate aria-label="Transaction to score">
            <div className={styles.paste}>
              <Field label="Paste a row (optional)" hint="30 numbers in the source dataset's column order: Time, V1–V28, Amount." error={pasteError}>
                {({ id, describedBy, invalid }) => (
                  <textarea
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid || undefined}
                    className={styles.textarea}
                    value={paste}
                    onChange={(event) => setPaste(event.target.value)}
                  />
                )}
              </Field>
              <div>
                <Button variant="secondary" size="sm" icon={<ClipboardPaste size={14} />} onClick={applyPaste} disabled={!paste.trim()}>
                  Fill fields from row
                </Button>
              </div>
            </div>

            <fieldset className={styles.fieldset}>
              <legend className={styles.legend}>Transaction</legend>
              <div className={styles.grid2}>
                {numberField("Time", "Time (seconds)", "Seconds since the first transaction of the dataset; ≥ 0.")}
                {numberField("Amount", "Amount", "Transaction amount (no currency in the source data); ≥ 0.")}
              </div>
            </fieldset>
            {GROUPS.map((group) => (
              <fieldset key={group.legend} className={styles.fieldset}>
                <legend className={styles.legend}>{group.legend}</legend>
                <p className={styles.fieldsetHint}>Anonymised PCA components from the source dataset. They have no business meaning.</p>
                <div className={styles.grid4}>{group.features.map((feature) => numberField(feature, feature))}</div>
              </fieldset>
            ))}

            <div className={styles.actions}>
              <Button
                variant="secondary"
                icon={<RotateCcw size={14} />}
                onClick={() => {
                  reset();
                  setPaste("");
                  setPasteError(undefined);
                }}
                disabled={mutation.isPending}
              >
                Reset
              </Button>
              <Button type="submit" icon={<Send size={14} />} loading={mutation.isPending}>
                Score transaction
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>

      <Card aria-live="polite">
        <CardHeader title="Result" description="Model output for the last transaction scored here." />
        <CardBody>
          {mutation.isError && !result ? (
            <ErrorState compact error={mutation.error} title="The transaction was not scored" />
          ) : result ? (
            <PredictionResult result={result} />
          ) : (
            <EmptyState
              compact
              icon={<FlaskConical size={20} />}
              title="No prediction yet"
              description="Fill in the transaction and submit it. The result shows the decision, probability and threshold."
            />
          )}
        </CardBody>
      </Card>

      <ConfirmDialog
        open={pending !== null}
        title="Score and store this transaction?"
        description="The API stores every scored transaction and its prediction, and raises a fraud alert if the model predicts fraud. This cannot be undone from the dashboard."
        confirmLabel="Score transaction"
        loading={mutation.isPending}
        onConfirm={confirm}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}
