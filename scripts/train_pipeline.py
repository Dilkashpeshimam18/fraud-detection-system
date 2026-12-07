"""End-to-end offline training pipeline entry point.

Planned flow: ingest -> preprocess -> engineer features -> train ->
evaluate -> explain -> log to MLflow -> register best model.
Run with: python -m scripts.train_pipeline
"""
