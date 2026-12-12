"use client";

import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { Checkbox, ConfirmDialog, Field, Select } from "@/components/ui";
import { useUpdateAlert } from "@/hooks/use-alerts";
import { toApiError } from "@/lib/errors";
import { humanize } from "@/lib/utils";
import { alertUpdateSchema, allowedNextStatuses } from "@/lib/validation/alert";
import type { AlertRecord, AlertStatus, AlertUpdate } from "@/types/alert";

interface FormValues {
  status: AlertStatus;
  is_reviewed: boolean;
}

/** Only the changed fields are sent; the backend rejects an empty PATCH. */
export function buildAlertUpdate(alert: Pick<AlertRecord, "status" | "is_reviewed">, values: FormValues): AlertUpdate {
  const update: AlertUpdate = {};
  if (values.status !== alert.status) update.status = values.status;
  // Resolving forces is_reviewed=true server-side; send it explicitly for clarity.
  const reviewed = values.status === "RESOLVED" ? true : values.is_reviewed;
  if (reviewed !== alert.is_reviewed) update.is_reviewed = reviewed;
  return update;
}

export function AlertUpdateDialog({ alert, onClose }: { alert: AlertRecord | null; onClose: () => void }) {
  // Keyed by id so the form state starts fresh for every alert.
  return alert ? <AlertUpdateForm key={alert.id} alert={alert} onClose={onClose} /> : null;
}

function AlertUpdateForm({ alert, onClose }: { alert: AlertRecord; onClose: () => void }) {
  const mutation = useUpdateAlert();
  const { control, handleSubmit, setError, formState } = useForm<FormValues>({
    defaultValues: { status: alert.status, is_reviewed: alert.is_reviewed },
  });
  const status = useWatch({ control, name: "status" });
  const isReviewed = useWatch({ control, name: "is_reviewed" });
  const options: AlertStatus[] = [alert.status, ...allowedNextStatuses(alert.status)];
  const update = buildAlertUpdate(alert, { status, is_reviewed: isReviewed });
  const unchanged = Object.keys(update).length === 0;

  const submit = handleSubmit(() => {
    const parsed = alertUpdateSchema(alert).safeParse(update);
    if (!parsed.success) {
      setError("status", { message: parsed.error.issues[0]?.message ?? "Invalid change." });
      return;
    }
    mutation.mutate(
      { id: alert.id, update: parsed.data },
      {
        onSuccess: (saved) => {
          toast.success(`Alert #${saved.id} updated`, { description: `Status: ${humanize(saved.status)}` });
          onClose();
        },
        onError: (error) => {
          const apiError = toApiError(error);
          toast.error("Could not update the alert", { description: apiError.message });
          if (apiError.status === 409) setError("status", { message: apiError.message });
        },
      },
    );
  });

  return (
    <ConfirmDialog
      open
      title={`Update alert #${alert.id}`}
      description={
        status === "RESOLVED" && alert.status !== "RESOLVED"
          ? "Resolving is final: a resolved alert cannot be reopened or changed."
          : "Change the review status of this fraud alert."
      }
      tone={status === "RESOLVED" && alert.status !== "RESOLVED" ? "danger" : "default"}
      confirmLabel="Save changes"
      loading={mutation.isPending}
      confirmDisabled={unchanged}
      onConfirm={() => void submit()}
      onCancel={onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}
      >
        <Controller
          control={control}
          name="status"
          render={({ field }) => (
            <Field label="Status" error={formState.errors.status?.message} hint="Only transitions allowed by the alert lifecycle are listed.">
              {({ id, describedBy, invalid }) => (
                <Select id={id} aria-describedby={describedBy} invalid={invalid} {...field}>
                  {options.map((option) => (
                    <option key={option} value={option}>
                      {humanize(option)}
                      {option === alert.status ? " (current)" : ""}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
        />
        <Controller
          control={control}
          name="is_reviewed"
          render={({ field }) => (
            <Checkbox
              label={status === "RESOLVED" ? "Reviewed (required when resolved)" : "Mark as reviewed"}
              checked={status === "RESOLVED" ? true : field.value}
              disabled={status === "RESOLVED"}
              onChange={(event) => field.onChange(event.target.checked)}
              onBlur={field.onBlur}
              name={field.name}
              ref={field.ref}
            />
          )}
        />
      </form>
    </ConfirmDialog>
  );
}
