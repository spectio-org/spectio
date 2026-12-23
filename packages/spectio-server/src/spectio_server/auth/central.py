"""The settings of central mode (P4 plan §2, "Central-mode hardening"; T5 Lot 2), read once from
the environment when the app is made (`SPECTIO_AUTH_MODE=central`); `None` in single mode, which
does not move.

- `SPECTIO_ALLOWED_HOSTS`: the host names the server answers to, comma-separated, any port.
  It replaces the loopback list of `auth.host`; unset, central mode answers loopback only.
- `SPECTIO_PUBLIC_URL`: the public origin (`https://spectio.test`), the base of every provider's
  default redirect URI.
- `SPECTIO_TRUSTED_PROXIES`: the ingress's address range (CIDRs, comma-separated). Only a request
  from there may say `X-Forwarded-Proto: https` (`auth.host.scheme`).
- `SPECTIO_BOOTSTRAP_LINK=off`: switches the admin bootstrap link off once OIDC works.
- `SPECTIO_ADMIN_EMAILS`: who is `admin` at first sign-in (`auth.provision`).
- `SPECTIO_OIDC_PROVIDERS`: a JSON list of providers (`id`, `issuer`, `client_id`, and optionally
  `label`, `redirect_uri`, `scopes`, `discovery_url`, `token_endpoint_auth_method`,
  `fetch_userinfo`, `picture_hosts`: the hosts the server fetches the provider's `picture` claim
  from, such as `["*.googleusercontent.com"]`, the default for Google and empty, no fetch, for any
  other provider); the secret of provider `dex` is `SPECTIO_OIDC_DEX_CLIENT_SECRET`, never in
  the list.
- `SPECTIO_DEPICTIO_PROVISIONING_KEY`: depictio's provisioning key (api §13.3), which opens or finds
  the account of any email there. It stays in this process: never on a runner, in a run
  directory or in a log.

A bad value refuses to start rather than falling back to something looser.
"""

import ipaddress
import json
import re
from collections.abc import Mapping
from dataclasses import dataclass, field

from spectio_server.auth import host
from spectio_server.auth.oidc import AUTH_METHODS, CALLBACK_PATH, Provider

PROVIDER_ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,31}")
Network = ipaddress.IPv4Network | ipaddress.IPv6Network


class CentralConfigError(ValueError):
    """The central-mode settings are unusable; the message says which one."""


def _list(raw: str | None) -> list[str]:
    return [part.strip() for part in (raw or "").split(",") if part.strip()]


@dataclass(frozen=True)
class Central:
    allowed_hosts: frozenset[str] = host.LOOPBACK
    public_url: str | None = None
    trusted_proxies: tuple[Network, ...] = ()
    bootstrap_link: bool = True
    admin_emails: frozenset[str] = frozenset()
    providers: Mapping[str, Provider] = field(default_factory=dict)
    depictio_key: str | None = field(default=None, repr=False)

    def trusts(self, address: str | None) -> bool:
        """Whether `address` (a request's peer) is in the ingress's range."""
        try:
            ip = ipaddress.ip_address(address or "")
        except ValueError:
            return False
        return any(ip in net for net in self.trusted_proxies)

    @classmethod
    def from_env(cls, env: Mapping[str, str]) -> "Central":
        hosts = frozenset(h.lower() for h in _list(env.get("SPECTIO_ALLOWED_HOSTS")))
        for name in hosts:
            parsed = host.parse(name)
            if parsed is None or parsed[1] is not None or not parsed[0]:
                raise CentralConfigError(f"SPECTIO_ALLOWED_HOSTS: {name!r} is not a host name")
        public = (env.get("SPECTIO_PUBLIC_URL") or "").strip().rstrip("/") or None
        if public is not None and not re.fullmatch(r"https?://[^/\s?#]+", public):
            raise CentralConfigError("SPECTIO_PUBLIC_URL must be an origin, like https://host")
        try:
            proxies = tuple(
                ipaddress.ip_network(net, strict=False)
                for net in _list(env.get("SPECTIO_TRUSTED_PROXIES"))
            )
        except ValueError as exc:
            raise CentralConfigError(f"SPECTIO_TRUSTED_PROXIES: {exc}") from exc
        flag = (env.get("SPECTIO_BOOTSTRAP_LINK") or "on").strip().lower()
        if flag not in ("on", "off"):
            raise CentralConfigError("SPECTIO_BOOTSTRAP_LINK must be on or off")
        emails = frozenset(e.lower() for e in _list(env.get("SPECTIO_ADMIN_EMAILS")))
        return cls(
            allowed_hosts=hosts or host.LOOPBACK,
            public_url=public,
            trusted_proxies=proxies,
            bootstrap_link=flag == "on",
            admin_emails=emails,
            providers=_providers(env, public),
            depictio_key=(env.get("SPECTIO_DEPICTIO_PROVISIONING_KEY") or "").strip() or None,
        )


PICTURE_HOST = re.compile(r"(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+")


def _picture_hosts(pid: str, raw: object) -> tuple[str, ...] | None:
    """`picture_hosts` of a provider: absent is None (the provider's default); else a list of host
    names, each optionally `*.` for its subdomains, never a bare `*`."""
    if raw is None:
        return None
    if not isinstance(raw, list) or not all(
        isinstance(h, str) and PICTURE_HOST.fullmatch(h) for h in raw
    ):
        raise CentralConfigError(
            f"OIDC provider {pid!r}: picture_hosts is a list of host names or `*.` patterns"
        )
    return tuple(raw)


def _providers(env: Mapping[str, str], public: str | None) -> dict[str, Provider]:
    raw = (env.get("SPECTIO_OIDC_PROVIDERS") or "").strip()
    if not raw:
        return {}
    try:
        entries = json.loads(raw)
    except ValueError as exc:
        raise CentralConfigError(f"SPECTIO_OIDC_PROVIDERS is not JSON: {exc}") from exc
    if not isinstance(entries, list) or not all(isinstance(e, dict) for e in entries):
        raise CentralConfigError("SPECTIO_OIDC_PROVIDERS must be a JSON list of objects")
    found: dict[str, Provider] = {}
    for entry in entries:
        pid = str(entry.get("id", ""))
        if not PROVIDER_ID.fullmatch(pid) or pid in found:
            raise CentralConfigError(f"OIDC provider id {pid!r} is invalid or repeated")
        for key in ("issuer", "client_id"):
            if not isinstance(entry.get(key), str) or not entry[key]:
                raise CentralConfigError(f"OIDC provider {pid!r} needs {key}")
        redirect = entry.get("redirect_uri") or (
            f"{public}{CALLBACK_PATH.format(provider=pid)}" if public else None
        )
        if not redirect:
            raise CentralConfigError(
                f"OIDC provider {pid!r} needs redirect_uri or SPECTIO_PUBLIC_URL"
            )
        method = entry.get("token_endpoint_auth_method", "client_secret_basic")
        secret = env.get(f"SPECTIO_OIDC_{pid.upper().replace('-', '_')}_CLIENT_SECRET") or None
        if method not in AUTH_METHODS or (method != "none" and secret is None):
            raise CentralConfigError(f"OIDC provider {pid!r}: no client secret, or bad method")
        found[pid] = Provider(
            id=pid,
            issuer=entry["issuer"],
            client_id=entry["client_id"],
            redirect_uri=str(redirect),
            label=str(entry.get("label", "")),
            client_secret=secret,
            scopes=tuple(entry.get("scopes", ("openid", "email", "profile"))),
            discovery_url=entry.get("discovery_url"),
            token_endpoint_auth_method=method,
            fetch_userinfo=bool(entry.get("fetch_userinfo", False)),
            picture_hosts=_picture_hosts(pid, entry.get("picture_hosts")),
        )
    return found
