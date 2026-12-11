"""Monitoring time windows written as short durations: "30m", "1h", "24h", "7d"."""

import re
from datetime import UTC, datetime, timedelta

WINDOW_PATTERN = r"^\d{1,4}[mhd]$"
MIN_WINDOW = timedelta(minutes=1)
MAX_WINDOW = timedelta(days=365)

_UNITS = {"m": "minutes", "h": "hours", "d": "days"}


def parse_window(text: str) -> timedelta:
    """Parse a duration such as "24h" into a timedelta.

    Raises:
        ValueError: if the format is wrong or the duration is outside 1m-365d.
    """
    if not re.fullmatch(WINDOW_PATTERN, text or ""):
        raise ValueError("Window must look like '30m', '24h' or '7d'.")
    window = timedelta(**{_UNITS[text[-1]]: int(text[:-1])})
    if not MIN_WINDOW <= window <= MAX_WINDOW:
        raise ValueError("Window must be between 1m and 365d.")
    return window


def window_bounds(window: str, end: datetime | None = None) -> tuple[datetime, datetime]:
    """Return ``(start, end)`` for a window ending at ``end`` (default: now, UTC)."""
    end = end or datetime.now(UTC)
    return end - parse_window(window), end
