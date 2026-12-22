"use client";

import { useCallback, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { applyChunkResponse, chunk, CHUNK_SIZE, isDefiniteRejection, type BatchRowResult, type ParsedRow } from "@/lib/batch";
import { toApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import { predictBatch } from "@/services/predictions";

export type BatchPhase = "idle" | "running" | "stopped" | "done";

export interface BatchRunState {
  phase: BatchPhase;
  results: BatchRowResult[];
  /** Requests answered so far in the current run, and requests planned. */
  sentChunks: number;
  plannedChunks: number;
  stopReason: string | null;
}

const IDLE: BatchRunState = { phase: "idle", results: [], sentChunks: 0, plannedChunks: 0, stopReason: null };

/**
 * Submits validated rows in sequential chunks (each ≤ the API's batch limit).
 *
 * - A rejected chunk (4xx) stored nothing; its rows are marked rejected and the run continues.
 * - An ambiguous failure (network, timeout, 5xx) may have been stored by the server, so its rows
 *   are marked "outcome unknown", the run stops, and nothing is resubmitted automatically.
 *   Only rows that were never sent can be submitted again, by an explicit user action.
 */
export function useBatchScoring() {
  const queryClient = useQueryClient();
  const [state, setState] = useState<BatchRunState>(IDLE);
  const stopRequested = useRef(false);

  const run = useCallback(
    async (results: BatchRowResult[]) => {
      // Stored records change lists, counts and monitoring summaries: refresh once per run.
      const invalidate = () =>
        Promise.all(
          [queryKeys.transactions.all, queryKeys.predictions.all, queryKeys.alerts.all, queryKeys.monitoring.all].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
      const pending: ParsedRow[] = results
        .filter((r) => r.outcome.status === "not_submitted" && r.input)
        .map((r) => ({ rowNumber: r.rowNumber, input: r.input, errors: [] }));
      const chunks = chunk(pending, CHUNK_SIZE);
      stopRequested.current = false;
      let current = results;
      let stored = false;
      setState({ phase: "running", results: current, sentChunks: 0, plannedChunks: chunks.length, stopReason: null });

      const update = (rows: BatchRowResult[]) => {
        const byRow = new Map(rows.map((r) => [r.rowNumber, r]));
        current = current.map((r) => byRow.get(r.rowNumber) ?? r);
      };

      for (let i = 0; i < chunks.length; i += 1) {
        if (stopRequested.current) {
          setState((s) => ({ ...s, phase: "stopped", results: current, stopReason: "Stopped before sending the remaining rows." }));
          if (stored) void invalidate();
          return;
        }
        const rows = chunks[i]!;
        try {
          const response = await predictBatch({ transactions: rows.map((r) => r.input!) });
          update(applyChunkResponse(rows, response));
          stored = true;
        } catch (error) {
          const message = toApiError(error).message;
          if (isDefiniteRejection(error)) {
            update(rows.map((r) => ({ rowNumber: r.rowNumber, input: r.input, outcome: { status: "rejected", message } })));
          } else {
            update(rows.map((r) => ({ rowNumber: r.rowNumber, input: r.input, outcome: { status: "unknown", message } })));
            setState((s) => ({
              ...s,
              phase: "stopped",
              sentChunks: i + 1,
              results: current,
              stopReason:
                "A request failed without a clear answer, so the server may or may not have stored those rows. Check the Transactions page before resubmitting them.",
            }));
            void invalidate();
            return;
          }
        }
        setState((s) => ({ ...s, sentChunks: i + 1, results: current }));
      }
      setState((s) => ({ ...s, phase: "done", results: current }));
      if (stored) void invalidate();
    },
    [queryClient],
  );

  /** Start a run: invalid rows are carried as "invalid" (reported, never sent). */
  const start = useCallback(
    (rows: ParsedRow[]) =>
      run(
        rows.map((r) =>
          r.input
            ? { rowNumber: r.rowNumber, input: r.input, outcome: { status: "not_submitted" } }
            : { rowNumber: r.rowNumber, input: null, outcome: { status: "invalid", errors: r.errors } },
        ),
      ),
    [run],
  );

  /** Explicitly submit rows that were never sent (never the "outcome unknown" ones). */
  const resume = useCallback(() => run(state.results), [run, state.results]);
  const stop = useCallback(() => {
    stopRequested.current = true;
  }, []);
  const reset = useCallback(() => setState(IDLE), []);

  return { state, start, resume, stop, reset };
}
