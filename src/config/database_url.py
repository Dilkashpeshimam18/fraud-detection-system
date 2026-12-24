"""Normalise PostgreSQL connection strings to the installed driver."""

_DRIVER_SCHEME = "postgresql+psycopg2://"


def normalize_database_url(url: str) -> str:
    """Point driverless PostgreSQL URLs at psycopg2; return other URLs unchanged.

    Hosting providers such as Render supply ``postgresql://`` or ``postgres://``.
    SQLAlchemy 2.1 maps the first to psycopg 3 (not installed) and rejects the
    second. Only the scheme changes: credentials and options such as
    ``?sslmode=require`` are kept exactly as given.
    """
    url = url.strip()
    scheme, separator, rest = url.partition("://")
    if separator and scheme.lower() in {"postgres", "postgresql"}:
        return _DRIVER_SCHEME + rest
    return url
