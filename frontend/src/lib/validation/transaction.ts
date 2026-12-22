import { z } from "zod";
import type { PcaFeature, TransactionInput } from "@/types/transaction";

export const PCA_FEATURES = Array.from({ length: 28 }, (_, i) => `V${i + 1}`) as PcaFeature[];

const finite = (name: string) =>
  z.number({ error: `${name} must be a number.` }).refine(Number.isFinite, `${name} must be finite.`);

const pcaShape = PCA_FEATURES.reduce(
  (shape, name) => {
    shape[name] = finite(name);
    return shape;
  },
  {} as Record<PcaFeature, ReturnType<typeof finite>>,
);

/** Mirrors TransactionInput (extra="forbid", Time >= 0, Amount >= 0, V1..V28 floats). */
export const transactionInputSchema = z.strictObject({
  Time: finite("Time").pipe(z.number().min(0, "Time cannot be negative.")),
  Amount: finite("Amount").pipe(z.number().min(0, "Amount cannot be negative.")),
  ...pcaShape,
});

export const MAX_BATCH_SIZE = 1000;

/** Mirrors BatchTransactionInput: 1..1000 transactions. */
export const batchInputSchema = z.strictObject({
  transactions: z
    .array(transactionInputSchema)
    .min(1, "Add at least one transaction.")
    .max(MAX_BATCH_SIZE, `A batch can contain at most ${MAX_BATCH_SIZE} transactions.`),
});

// Compile-time check that the schema output matches the API type exactly.
type SchemaOutput = z.infer<typeof transactionInputSchema>;
type Assert<T extends true> = T;
export type _TransactionSchemaMatches = Assert<
  SchemaOutput extends TransactionInput ? (TransactionInput extends SchemaOutput ? true : false) : false
>;
