"""DATABASE_URL handling: provider-style URLs must use the installed driver."""

import os
import subprocess
import sys

import pytest
from sqlalchemy import create_engine

from src.config.database_url import normalize_database_url
from tests.conftest import PROJECT_ROOT

REST = "user:p%40ss%2Fword@host.example.com:5432/fraud?sslmode=require"


@pytest.mark.parametrize("scheme", ["postgres", "postgresql", "postgresql+psycopg2"])
def test_postgresql_urls_use_psycopg2_and_keep_everything_else(scheme):
    url = normalize_database_url(f"{scheme}://{REST}")
    engine = create_engine(url)

    assert url == f"postgresql+psycopg2://{REST}"
    assert engine.dialect.driver == "psycopg2"
    assert engine.url.password == "p@ss/word"
    assert engine.url.query["sslmode"] == "require"


def test_surrounding_whitespace_is_removed():
    assert normalize_database_url(f" postgres://{REST}\n") == f"postgresql+psycopg2://{REST}"


@pytest.mark.parametrize("url", ["postgresql+psycopg://u:p@h/db", "sqlite:///x.db"])
def test_explicit_drivers_and_other_databases_are_unchanged(url):
    assert normalize_database_url(url) == url


@pytest.mark.parametrize("scheme", ["postgres", "postgresql"])
def test_application_engine_accepts_provider_urls(scheme):
    code = (
        "from src.database.connection import engine\n"
        "print(engine.dialect.driver, engine.url.host, engine.url.query['sslmode'])\n"
    )
    result = subprocess.run(
        [sys.executable, "-c", code],
        cwd=PROJECT_ROOT,
        env={**os.environ, "DATABASE_URL": f"{scheme}://{REST}"},
        capture_output=True,
        text=True,
    )

    assert result.stdout.split() == ["psycopg2", "host.example.com", "require"], result.stderr
