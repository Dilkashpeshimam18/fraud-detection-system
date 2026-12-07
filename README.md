# Real-Time Credit Card Fraud Detection System

An end-to-end, production-oriented machine learning system that detects fraudulent credit card
transactions. It covers the full ML lifecycle: data ingestion, validation, feature engineering,
imbalanced-class modelling, evaluation, explainability, experiment tracking, a real-time
prediction API, prediction logging and drift monitoring.

> **Status:** 🚧 Project scaffold. Modules are stubbed and will be implemented incrementally.
> No models have been trained yet, so no performance metrics are reported.

---

## Objectives

- Build a reproducible **offline training pipeline** for highly imbalanced fraud data.
- Compare **Logistic Regression**, **Random Forest** and **XGBoost**, and experiment with
  **Isolation Forest** for unsupervised anomaly detection.
- Evaluate with metrics suited to imbalance: **Precision, Recall, F1, PR-AUC, ROC-AUC**.
- Choose a **business-aware decision threshold** rather than the default 0.5.
- Explain predictions with **SHAP**.
- Track experiments and register models with **MLflow**.
- Serve **real-time predictions** via **FastAPI**, logging every prediction to **PostgreSQL**.
- Monitor **data drift** and **prediction drift** in production.

## Tech Stack

| Area | Tools |
|------|-------|
| Language | Python 3.11+ |
| Data | Pandas, NumPy |
| Modelling | Scikit-learn, XGBoost, Imbalanced-learn |
| Explainability | SHAP |
| Experiment tracking | MLflow |
| Serving | FastAPI, Pydantic, Uvicorn |
| Storage | PostgreSQL, SQLAlchemy |
| Visualisation | Matplotlib, Seaborn |
| Testing | Pytest |
| Deployment | Docker, Docker Compose |

## Architecture

```text
        OFFLINE TRAINING                                ONLINE INFERENCE
┌──────────────────────────────┐            ┌──────────────────────────────────┐
│ data/raw (historical txns)   │            │ Client → POST /predict           │
│   ↓ ingestion + validation   │            │   ↓ Pydantic validation          │
│   ↓ preprocessing            │            │   ↓ same feature engineering     │
│   ↓ feature engineering      │            │   ↓ model.predict_proba          │
│   ↓ imbalance handling       │  MLflow    │   ↓ threshold → decision         │
│   ↓ train LR / RF / XGB / IF │ ─Registry─▶│   ↓ log to PostgreSQL            │
│   ↓ evaluate + threshold     │            │   ↓ response (+ SHAP reasons)    │
│   ↓ SHAP explainability      │            │ Monitoring: data & pred. drift   │
└──────────────────────────────┘            └──────────────────────────────────┘
```

See [docs/architecture.md](docs/architecture.md) for full details.

## Project Structure

```text
fraud-detection-system/
├── data/              # raw / processed / external datasets (git-ignored)
├── notebooks/         # EDA and experimentation (01 → 06)
├── src/
│   ├── config/        # environment-driven settings
│   ├── data/          # data ingestion & validation
│   ├── preprocessing/ # cleaning & preprocessing pipeline
│   ├── features/      # feature engineering
│   ├── models/        # training, prediction, MLflow registry
│   ├── evaluation/    # metrics, threshold optimisation, SHAP
│   ├── monitoring/    # data drift & prediction monitoring
│   ├── api/           # FastAPI app, routes, schemas
│   └── database/      # PostgreSQL connection
├── tests/             # pytest suite
├── scripts/           # pipeline entry points
├── artifacts/         # generated models, plots, reports (git-ignored)
├── mlruns/            # local MLflow tracking store (git-ignored)
├── logs/              # application logs (git-ignored)
└── docs/              # architecture documentation
```

## Setup

> Python **3.11 or 3.12** is recommended. Some ML libraries (e.g. SHAP, XGBoost) may not yet
> publish wheels for the newest Python releases.

### 1. Create and activate a virtual environment

```bash
python -m venv venv
# Windows (PowerShell)
venv\Scripts\Activate.ps1
# macOS / Linux
source venv/bin/activate
```

### 2. Install dependencies

```bash
pip install -r requirements.txt
pip install -e .
```

### 3. Configure the environment

```bash
cp .env.example .env    # then edit the placeholder values
```

### 4. Add the dataset

Place the raw transaction dataset in `data/raw/`. Datasets are never committed to Git.

### 5. Run (once implemented)

```bash
# Offline training pipeline
python -m scripts.train_pipeline

# MLflow UI
mlflow ui --backend-store-uri ./mlruns

# Prediction API
uvicorn src.api.main:app --reload

# Tests
pytest
```

### 6. Docker (once implemented)

```bash
docker compose up --build
```

Services: API → `localhost:8000`, MLflow → `localhost:5000`, PostgreSQL → `localhost:5432`.

## Results

Model results will be added here after training and evaluation are completed.

## License

MIT
