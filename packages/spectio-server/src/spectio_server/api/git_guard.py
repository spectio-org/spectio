"""The Git fetch guard of central mode (T5; security spec §, "Git fetch guard"): a Git location
must not lead the server to an address inside the cluster or the site (SSRF).

- A host is resolved once; every address it resolves to must be global (not private, loopback,
  link-local, CGNAT, unspecified, reserved or multicast), else the fetch is refused.
- The addresses checked are the ones git connects to: `http.curloptResolve` pins them, so a DNS
  answer that changes between the check and the connection is not used.
- Redirects are refused (`http.followRedirects=false`): a redirect would name a host that was
  never checked.
- `ssh://` reaches only an allow-listed host (ssh resolves on its own, so it cannot be pinned).
- `SPECTIO_GIT_ALLOW`, comma-separated host names or CIDRs, lets an internal Git server through.

Single mode has no guard (`GUARD` is None): the account that runs the server may reach what it
can reach anyway. `app.create_app` sets `GUARD` on every start.
"""

import ipaddress
import socket
from collections.abc import Mapping
from dataclasses import dataclass
from urllib.parse import urlsplit

Network = ipaddress.IPv4Network | ipaddress.IPv6Network
Address = ipaddress.IPv4Address | ipaddress.IPv6Address

GUARD: "Guard | None" = None
DEFAULT_PORTS = {"https": 443, "ssh": 22}
REFUSED = "the repository's host is not reachable from this server (an internal address)"


class Blocked(ValueError):
    """The location leads to an address the guard refuses; the message never names it."""


NAT64 = ipaddress.ip_network("64:ff9b::/96")  # global by the registry, but it reaches IPv4 inside


def forbidden(ip: Address) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    if ip in NAT64:
        return True
    return not ip.is_global or ip.is_multicast or ip.is_reserved or ip.is_unspecified


@dataclass(frozen=True)
class Guard:
    hosts: frozenset[str] = frozenset()
    nets: tuple[Network, ...] = ()

    @classmethod
    def from_env(cls, env: Mapping[str, str]) -> "Guard":
        hosts, nets = set(), []
        for item in (p.strip().lower() for p in (env.get("SPECTIO_GIT_ALLOW") or "").split(",")):
            if not item:
                continue
            try:
                nets.append(ipaddress.ip_network(item, strict=False))
            except ValueError:
                hosts.add(item)
        return cls(frozenset(hosts), tuple(nets))

    def allowed(self, ip: Address) -> bool:
        return not forbidden(ip) or any(ip in net for net in self.nets)

    def pins(self, url: str) -> list[str]:
        """The git `-c` options that fetch `url` safely, or Blocked."""
        parts = urlsplit(url)
        host = (parts.hostname or "").lower()
        scheme = parts.scheme
        if host in self.hosts:
            return ["-c", "http.followRedirects=false"]
        if scheme != "https":  # ssh, and anything else, only to an allow-listed host
            raise Blocked(f"{scheme}:// reaches only the hosts the admin allows")
        port = parts.port or DEFAULT_PORTS[scheme]
        try:
            infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        except (OSError, UnicodeError):
            raise Blocked("the repository's host does not resolve") from None
        ips = list(dict.fromkeys(ipaddress.ip_address(str(i[4][0]).split("%")[0]) for i in infos))
        if not ips or not all(self.allowed(ip) for ip in ips):
            raise Blocked(REFUSED)
        pinned = ",".join(f"[{ip}]" if ip.version == 6 else str(ip) for ip in ips)
        return [
            "-c",
            "http.followRedirects=false",
            "-c",
            f"http.curloptResolve={host}:{port}:{pinned}",
        ]
