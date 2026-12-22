"use client";

import { Brain, Info } from "lucide-react";
import { Badge, Card, CardBody, CardHeader, DataTable, EmptyState, ErrorState, TableSkeleton, type Column } from "@/components/ui";
import layout from "@/components/ui/Layout.module.css";
import { useApiHealth } from "@/hooks/use-api-health";
import { usePredictionSummary } from "@/hooks/use-monitoring";
import { useModelInfo } from "@/hooks/use-model";
import { cn, formatNumber, formatPercent } from "@/lib/utils";
import type { ModelBreakdown } from "@/types/monitoring";
import { GroundTruthPerformance } from "./GroundTruthPerformance";
import { OfflineEvaluation } from "./OfflineEvaluation";
import styles from "./Model.module.css";

const USAGE_WINDOW = "30d";

const MODEL_COLUMNS: Column<ModelBreakdown>[] = [
  { key: "name", header: "Model", cell: (m) => <span className="mono">{m.model_name}</span> },
  { key: "version", header: "Version", cell: (m) => m.model_version },
  { key: "threshold", header: "Threshold", cell: (m) => m.threshold, align: "right", numeric: true },
  { key: "total", header: "Predictions", cell: (m) => formatNumber(m.total), align: "right", numeric: true },
  { key: "fraud", header: "Predicted fraud", cell: (m) => formatNumber(m.fraud), align: "right", numeric: true },
  { key: "pct", header: "Predicted fraud rate", cell: (m) => formatPercent(m.fraud_pct), align: "right", numeric: true },
];

/** GET /model, with an explicit state when the running API predates the endpoint. */
function LoadedModel() {
  const info = useModelInfo();
  const health = useApiHealth();
  const data = info.data;
  // undefined only while pending/errored (handled first); null means the endpoint is absent.
  return (
    <Card>
      <CardHeader
        title="Model in service"
        description="The model the API loaded at startup, from the MLflow registry alias. Read-only: promotion is not possible from the dashboard."
        actions={
          data ? (
            <Badge tone={data.model_loaded ? "success" : "danger"} dot>
              {data.model_loaded ? "Loaded" : "Not loaded"}
            </Badge>
          ) : undefined
        }
      />
      <CardBody>
        {info.isPending ? (
          <TableSkeleton columns={2} rows={5} label="Loading model metadata" />
        ) : info.isError ? (
          <ErrorState compact error={info.error} title="Model metadata unavailable" onRetry={() => void info.refetch()} retrying={info.isFetching} />
        ) : data === null ? (
          <div className={styles.stack}>
            <p className={layout.note}>
              <Info size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                The running API does not provide model metadata (GET /api/v1/model returned 404). It was added in this release; redeploy the API to see the
                registered name, version, alias and threshold here.
              </span>
            </p>
            <dl className={layout.dl}>
              <dt>Model loaded (from /health)</dt>
              <dd>{health.modelLoaded === null ? "Unknown" : health.modelLoaded ? "Yes" : "No"}</dd>
            </dl>
          </div>
        ) : !data?.model_loaded ? (
          <EmptyState compact icon={<Brain size={20} />} title="No model is loaded" description="The API is running without a model, so scoring requests fail with 503." />
        ) : (
          <div className={styles.stack}>
            <dl className={layout.dl}>
              <dt>Registered model</dt>
              <dd className="mono">{data.model_name}</dd>
              <dt>Registry version</dt>
              <dd>{data.version_resolved ? data.model_version : "Unresolved"}</dd>
              <dt>Alias</dt>
              <dd>
                <Badge tone="info">@{data.model_alias}</Badge>
              </dd>
              <dt>Decision threshold</dt>
              <dd>{data.threshold}</dd>
            </dl>
            {!data.version_resolved && (
              <p className={layout.note}>
                The registry could not be queried when the API started, so the version number behind @{data.model_alias} is unknown; predictions record the
                alias name instead.
              </p>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function Explainability() {
  return (
    <Card>
      <CardHeader title="Explainability" description="Why the model scored a transaction the way it did." actions={<Badge>Not available</Badge>} />
      <CardBody className={styles.stack}>
        <p className={layout.note}>
          <Info size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            The API has no explanation endpoint, so no feature attributions are shown. Per-transaction SHAP values would need the SHAP library in the API
            image; that is documented as a backend gap rather than approximated here.
          </span>
        </p>
        <p className={styles.footnote}>
          V1–V28 are anonymised PCA components of the original card data. They have no known business meaning, so any explanation can only name the component,
          never a real-world attribute.
        </p>
      </CardBody>
    </Card>
  );
}

export function ModelView() {
  const summary = usePredictionSummary(USAGE_WINDOW);
  return (
    <div className={layout.stack}>
      <div className={cn(layout.grid, layout.cols2)}>
        <LoadedModel />
        <Explainability />
      </div>

      <OfflineEvaluation />
      <GroundTruthPerformance />

      <Card>
        <CardHeader title="Models on stored predictions" description="Model versions recorded on predictions made in the last 30 days." />
        {summary.isPending ? (
          <TableSkeleton columns={MODEL_COLUMNS.length} rows={2} label="Loading models" />
        ) : summary.isError ? (
          <ErrorState error={summary.error} title="Could not load model usage" onRetry={() => void summary.refetch()} />
        ) : summary.data.models.length === 0 ? (
          <EmptyState compact title="No predictions in the last 30 days" description="Models appear here once they have scored transactions." />
        ) : (
          <DataTable
            caption="Models on stored predictions"
            columns={MODEL_COLUMNS}
            rows={summary.data.models}
            rowKey={(m) => `${m.model_name}:${m.model_version}:${m.threshold}`}
            stackOnMobile
          />
        )}
      </Card>
    </div>
  );
}
