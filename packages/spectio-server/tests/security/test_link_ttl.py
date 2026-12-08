"""A sign-in link's lifetime: 15 minutes by default, up to 24 hours on a dev cluster (auth §2.1)."""

import pytest

from spectio.config import ServerOpts, Settings
from spectio_server.auth.secrets import TicketStore


def test_default_is_fifteen_minutes() -> None:
    assert ServerOpts().link_ttl_s == 15 * 60


def test_env_sets_it_within_a_day(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SPECTIO_SERVER_LINK_TTL_S", "86400")
    assert Settings().server.link_ttl_s == 86400
    monkeypatch.setenv("SPECTIO_SERVER_LINK_TTL_S", "86401")
    with pytest.raises(ValueError):
        Settings()


def test_a_day_long_ticket_is_still_single_use() -> None:
    now = [0.0]
    store = TicketStore(clock=lambda: now[0])
    ticket = store.mint(ttl_s=86400)
    now[0] = 86000
    assert store.burn(ticket) is True
    assert store.burn(ticket) is False
    late = store.mint(ttl_s=86400)
    now[0] += 86401
    assert store.burn(late) is False
