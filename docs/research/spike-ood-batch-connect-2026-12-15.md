# Spike: Open OnDemand serves a personal Spectio (G2-SPIKE-OOD)

*2026-12-15. Throwaway; code in `spikes/ood-batch-connect/`, outside the product tree. Branch: the driver's `lot/G2-SPIKE-OOD` (not `spike/ood-batch-connect`). Question: [interop §4 and §8 (S2)](interop-2026-12-15.md). Nothing was tested on a real site.*

## 1. Verdict

- **I5 (manifest link): GO.** A two-line `manifest.yml` adds a menu item that opens a URL in a new window. No code.
- **I6 (Batch Connect `basic` app running `spectio serve`, reached through `/rnode/<host>/<port>/`): GO, with four conditions** (§5). The proxy path works end to end. What breaks is a UI that uses absolute paths, and a head that lives in the job.
  1. The UI must use relative links only (for `/rnode`), or learn a base path (for `/node`). Absolute `/api/...`, `/events` and `/static/...` all return 404 behind the proxy.
  2. The page must be opened with a trailing slash, or Spectio must redirect to it. Without it every relative request 404s.
  3. In this mode a run head must be its own scheduler job. A detached local head survives the server, but not the end of the job that hosted it on a SLURM site (§4).
  4. Spectio keeps its own sign-in. The proxy forwards the user's name, but the port is reachable by other users on the node (§3).

## 2. What was built and run

| Piece | Source | What |
|---|---|---|
| OOD | image `openondemand/open-ondemand-demo:latest` ([OSC/ood-demo](https://github.com/OSC/ood-demo), `README.md`, `Dockerfile`) | OOD 4.2.3 (`rpm -q ondemand` in the container), Rocky 9, Apache + dex, user `jesse`. This is the official demo container. Its `ood_portal.yml` already sets `rnode_uri: '/rnode'`, `node_uri: '/node'`, `host_regex: 'ood\.demo'`. |
| Stand-in server | `spectio_standin.py` | About 100 lines of standard library, **not Spectio**. A page with probes for absolute and relative asset, API, SSE and redirect paths; a button that starts a detached "run head" (own session, heartbeat file); re-adoption of live heads at start; optional `--base-path`. |
| I5 app | `link/manifest.yml` | `url:` + `new_window: true`. |
| I6 app | `app/` (`manifest.yml`, `form.yml`, `submit.yml.erb`, `view.html.erb`, `template/{before.sh.erb,script.sh.erb,after.sh}`) | `template: "basic"`; a form field picks `rnode` or `node`; `script.sh.erb` ends with `exec python3 spectio_standin.py --port ${port}`. |
| Header probe | `echo_headers.py` | Answers with the request headers it received. |

How it was run, and what differs from the documented way:

- **Apple Silicon.** The image is `amd64` and ran emulated (qemu) on an arm64 Mac. Slow, but everything below worked.
- **No `--privileged`.** The README starts the container with `--privileged` because it boots systemd. Auto mode refused that flag. The container was run unprivileged instead, with `sleep infinity` as entrypoint, and the three services were started by hand: `update_ood_portal --rpm -f --insecure`, `ondemand-dex serve /etc/ood/dex/config.yaml`, `httpd -DFOREGROUND` (plus `/usr/libexec/httpd-ssl-gencerts`, which the unit chain normally covers). The PUN (per-user NGINX) started on demand without systemd.
- **The job adapter is not a scheduler.** The demo's `clusters.d/localhost.yml` uses `adapter: localhost`: jobs are plain processes of the user. No SLURM was involved, so §4 is partly simulated.

## 3. What was observed

Screenshots: [`rnode.png`](../assets/media/spike-ood/rnode.png) (the page through `/rnode/ood.demo/14450/`) and [`node.png`](../assets/media/spike-ood/node.png) (through `/node/ood.demo/34673/`, started with `--base-path`).

**Menu and launch.**

- Both apps appear in the dashboard menu: "Spectio (team server)" with `target=_blank` and the `url`, and "Spectio (personal)" under Interactive Apps. Launching the form starts the job. The connect link of `view.html.erb` is built from `host` and `port`.
- First failure, a mistake of ours: the app's `template/script.sh.erb` was not executable after `docker cp`, so the job ended with `script.sh: Permission denied`. The Jupyter demo app has all three template files `rwxr-xr-x`. The same applies to a real app.

**Behind the proxy** (probes run by the page itself; "relative" = no leading slash):

| Probe | `/rnode/<h>/<p>/` (prefix stripped) | `/node/<h>/<p>/` (prefix kept, `--base-path`) |
|---|---|---|
| Absolute asset `/static/app.css` | **missing** (404 from Apache) | loaded when the app prefixes the base path |
| `fetch('/api/runs')` (no base path) | **404** | **404** |
| `fetch('api/runs')` | 200 | 200 |
| `fetch('<base>/api/runs')` | 404 | 200 |
| `Location: /runs` (absolute redirect) | followed, ended at `/rnode/ood.demo/14450/runs` | followed (the app sent its own prefix) |
| `Location: runs` (relative) | followed | followed |
| SSE `EventSource('/events')` | **error** | **error** |
| SSE `EventSource('events')` | event received (`tick 0`) | event received |

- A request to a server that did not prefix its own absolute `Location` was still redirected correctly under `/rnode`: the proxy rewrote it (`ProxyPassReverse` behaviour, observed, not read in the source).
- **No trailing slash:** `GET /rnode/ood.demo/14450` served the page (no redirect to the slash), then every relative probe, including `api/runs` and `events`, returned 404, because `api/runs` resolved against `/rnode/ood.demo/`.
- **`host_regex`:** `/rnode/evil.example/14450/…` answered 404, `ood.demo` answered 200, with the demo's `host_regex`. The default in the docs allows every host ([ood-portal.yml reference](https://osc.github.io/ood-documentation/latest/reference/files/ood-portal-yml.html): `host_regex: "[^/]+"`, "Allow proxying to all hosts in the world").
- **Path semantics match the docs.** `node_uri` forwards the full path, `rnode_uri` strips the prefix, and for `rnode_uri` "the developer needs to confirm that all assets and links supplied by the web server are relative and not absolute" (same reference, `node_uri`/`rnode_uri` entries).
- **WebSocket** was not tested; Spectio uses SSE, which worked.

**What the proxied app receives** (from `echo_headers.py` through `/rnode/ood.demo/6161/some/path`, cookie value redacted): `X-Forwarded-User: jesse`, `OIDC_CLAIM_name`, `OIDC_CLAIM_at_hash`, `OIDC_CLAIM_c_hash`, `OIDC_access_token_type`, `X-Forwarded-For/-Host/-Proto/-Server`, and the browser's `Cookie` header, which carries the `mod_auth_openidc` session cookie. `Host` was `localhost:8080`, not `host:port`. This corrects [interop §4](interop-2026-12-15.md) ("a proxied app receives no OOD token"): it receives an identity header and the session cookie, and no `Authorization` header.

- **The header is not proof of identity.** The app listens on a TCP port of a shared node. Anyone who can reach that port skips Apache and can send `X-Forwarded-User` themselves. This is a reasoning from the architecture ([architecture](https://osc.github.io/ood-documentation/latest/architecture.html): Apache proxies to apps on compute nodes over TCP); it was not exploited here.
- Spectio must not log the `Cookie` header of a request that came through OOD.

## 4. What happens when the session ends

On the demo adapter, deleting the session in the dashboard removed its output directory, **but did not stop the server**: the Python server stayed alive, re-parented to PID 1. So the demo cannot show the job-end kill. What was tested by hand, on the same container:

1. `SIGTERM` to the server (what a scheduler sends first). The stand-in exits. Its run head, started with `start_new_session=True`, kept running: the heartbeat file was 0 s old three seconds later.
2. A new server started on another port (what the next Batch Connect session does). It printed `adopted=['run-4eeae4', 'run-a54333']`, and the API listed both as `running` with fresh heartbeats.

That is the local launcher of [schedulers §3.1.1](../specs/schedulers-and-monitoring.md) (detach in a new session, re-adopt on start), and it works in this setting. It is **not** the case on a SLURM site, and that was **not tested**:

- Slurm's `ProcTrackType` default on systems with cgroups is `proctrack/cgroup`, which "uses linux cgroups to constrain and track processes"; the same page says that to reliably track all processes, "proctrack/cgroup is highly recommended" because processes can escape other trackers by changing their process group ([slurm.conf](https://slurm.schedmd.com/slurm.conf.html), `ProcTrackType`). A head started by `setsid` inside the Batch Connect job therefore stays in the job's cgroup, and is killed when the job ends **[to be validated on a SLURM site]**. [Schedulers §3.1.1](../specs/schedulers-and-monitoring.md) reaches the same conclusion for systemd (`KillMode=control-group`) and answers it with `systemd-run --user --scope`; whether that is available inside a compute-node job is **[to be validated]**.
- So in OOD mode the head of a run should be a scheduler job of its own (on HPC the design already makes the head a `sbatch` head job, [schedulers §3.1](../specs/schedulers-and-monitoring.md); only 0.0.1 runs it in tmux on the login node, and a compute-node session has no login-node tmux to use). The Batch Connect job then carries only the web server and the monitoring loops. Its end loses the UI and monitoring until the next session, not the run.

## 5. Conditions for I6, and what to change

| # | Condition | Where it lands |
|---|---|---|
| 1 | Relative links only for `/rnode`, or a base-path setting (config or `X-Forwarded-Prefix`-like) for `/node`. The SPA must not use `/api/...`, `/events` or `/static/...`. Today `web/` has no such setting (interop §4). | UI spec and API spec; a build lot |
| 2 | Redirect `/…/<port>` to `/…/<port>/`, or set `<base href>` from the request. | Same |
| 3 | A run head started from a Batch Connect session is a scheduler job, not a local detached process. | Schedulers §3.1 (head job on HPC; the 0.0.1 tmux launcher does not fit a compute-node session) |
| 4 | Sign-in stays Spectio's own (`single` mode, or OIDC against the site IdP). Do not trust `X-Forwarded-User`. Never log `Cookie`. | Authentication spec |
| 5 | Site side: restrict `host_regex` to the compute nodes' domain. The default allows every host. | A short admin note |

- Schedulers spec §6 said "a dashboard link or a Passenger app". [Interop §4](interop-2026-12-15.md) puts Passenger at no-go (I6b). The spec now says "a Batch Connect app", with the conditions above (applied by G2-OOD-SPEC, [schedulers §6.2](../specs/schedulers-and-monitoring.md)). This spike did not edit it (spikes do not edit specs).
- This spike did not test: a real SLURM adapter, `node_uri` with the default `host_regex`, WebSocket, TLS, a PUN restart during a session.

## 6. Reproduce

`docker run -d --name ood-spike -p 8080:8080 -h ood.demo --entrypoint sleep openondemand/open-ondemand-demo:latest infinity`, then in it the three service commands of §2, `docker cp spikes/ood-batch-connect/app` to `/var/www/ood/apps/sys/spectio` (all template files executable) and `link` to `/var/www/ood/apps/sys/spectio-team`. Log in at `http://localhost:8080/` as `jesse@localhost` (the demo's published test account, [ood-demo README](https://github.com/OSC/ood-demo)). Time: about 90 minutes, most of it the emulated boot and the two session launches.
