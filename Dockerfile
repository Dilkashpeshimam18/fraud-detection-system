# ---------------------------------------------------------------
# Fraud Detection API - Docker image (skeleton)
# ---------------------------------------------------------------
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# System dependencies (libgomp is required by XGBoost)
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# Install Python dependencies first to leverage layer caching
COPY requirements.txt .
RUN pip install --upgrade pip && pip install -r requirements.txt

# Copy application source
COPY src/ ./src/
COPY pyproject.toml .

# Run as a non-root user
RUN useradd --create-home appuser
USER appuser

EXPOSE 8000

# NOTE: src/api/main.py must define `app` before this container can start.
CMD ["uvicorn", "src.api.main:app", "--host", "0.0.0.0", "--port", "8000"]
