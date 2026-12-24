# System Architecture

This document describes the two main flows of the Real-Time Credit Card Fraud Detection System:
the **offline training pipeline** and the **online inference pipeline**, plus the monitoring
loop that connects them.

---

## 1. Design Principles

- **Separation of concerns** – each package in `src/` has one responsibility.
- **Training/serving parity** – the same preprocessing and feature code is used offline and
  online to prevent training-serving skew.
- **Reproducibility** – configuration from environment variables, fixed random seeds and every
  experiment logged to MLflow.
- **Imbalance-aware evaluation** – fraud is rare, so accuracy is not used as a primary metric.
- **Observability** – every prediction is logged so model behaviour can be audited and monitored.

---

## 2. Offline Training Pipeline

Entry point: `scripts/train_pipeline.py`

```text
data/raw
   │
   ▼
[1] Ingestion & validation        src/data/ingestion.py
   │   load historical transactions, check schema, types, ranges, duplicates
   ▼
[2] Preprocessing                 src/preprocessing/pipeline.py
   │   clean data, handle missing values, scale, train/validation/test split
   ▼
[3] Feature engineering           src/features/engineering.py
   │   time features, amount transforms, behavioural/velocity features
   ▼
[4] Class imbalance handling      src/preprocessing/pipeline.py (imbalanced-learn)
   │   resampling (e.g. SMOTE / undersampling) or class weights — training split only
   ▼
[5] Model training                src/models/train.py
   │   Logistic Regression (baseline), Random Forest, XGBoost
   │   Isolation Forest (unsupervised anomaly-detection experiment)
   ▼
[6] Evaluation                    src/evaluation/metrics.py
   │   Precision, Recall, F1, PR-AUC, ROC-AUC, confusion matrix, PR/ROC curves
   ▼
[7] Threshold optimisation        src/evaluation/threshold_optimization.py
   │   select decision threshold balancing missed fraud vs. false alarms
   ▼
[8] Explainability                src/evaluation/explainability.py
   │   SHAP global importance + local explanations
   ▼
[9] Tracking & registration       src/models/model_registry.py
       log params, metrics, plots and model to MLflow; register the best model
```

**Key rules**

- Resampling is applied **only to the training split** to avoid leaking synthetic samples into
  evaluation.
- The test split is held out until final model selection.
- The fitted preprocessing/feature pipeline is saved together with the model so inference
  reproduces it exactly.

**Outputs**: registered model in MLflow, artifacts in `artifacts/` (plots, reports, reference
data statistics used by drift monitoring).

---

## 3. Online Inference Pipeline

Entry point: `src/api/main.py` (FastAPI, served by Uvicorn)

```text
Client
  │  POST /predict  (JSON transaction)
  ▼
[1] Request validation            src/api/schemas.py (Pydantic)
  ▼
[2] Feature transformation        src/features/engineering.py (same code as training)
  ▼
[3] Scoring                       src/models/predict.py
  │   model loaded once at startup from the MLflow registry
  │   fraud probability → apply optimised threshold → is_fraud decision
  ▼
[4] Explanation (optional)        src/evaluation/explainability.py
  │   top SHAP feature contributions for the transaction
  ▼
[5] Prediction logging            src/database/connection.py → PostgreSQL
  │   transaction id, features, probability, decision, model version, latency, timestamp
  ▼
Response (JSON)
```

**Planned endpoints** (`src/api/routes.py`)

| Method | Path | Purpose |
|--------|------|---------|
| GET  | `/health` | Liveness / model-loaded check |
| POST | `/predict` | Score a single transaction |
| POST | `/predict/batch` | Score multiple transactions |

---

## 4. Monitoring Loop

```text
PostgreSQL prediction logs ──▶ src/monitoring/data_drift.py
                          └──▶ src/monitoring/prediction_monitoring.py
                                    │
                                    ▼
                         drift reports / alerts ──▶ trigger retraining (offline pipeline)
```

- **Data drift** – compare live feature distributions against the training reference
  (e.g. Population Stability Index, Kolmogorov–Smirnov test).
- **Prediction / model drift** – track fraud-probability distribution, flag rate and latency
  over time; once confirmed fraud labels arrive, track precision and recall.

---

## 5. Infrastructure

| Component | Role | Run with |
|-----------|------|----------|
| FastAPI service | Real-time scoring | `uvicorn src.api.main:app` locally; Render in production |
| PostgreSQL | Prediction logging | local PostgreSQL 16+; Render Postgres in production |
| MLflow | Experiment tracking & model registry | local `mlflow.db` + `mlruns/`; not needed in production (bundled model) |

Configuration is supplied through environment variables (`.env`, template in `.env.example`)
and loaded by `src/config/settings.py`.
