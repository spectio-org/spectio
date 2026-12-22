# Multi-user scenario on minikube (P4 plan §5, §6)

The central server runs in namespace `spectio-central` of the minikube profile `spectio`, with Dex
as the OIDC provider (`deploy/k8s/overlays/minikube-central`). Three Dex users: `thomas` (instance
admin by `SPECTIO_ADMIN_EMAILS`), `alice` and `bob` (invited by thomas through `POST /admin/users`,
then signed in through the real OIDC flow). Setup, once:

```bash
bash deploy/k8s/overlays/minikube-central/certs.sh                 # throwaway CA, TLS secrets
kubectl --context spectio apply -k deploy/k8s/overlays/minikube-central
bash tests/k8s/dex_login.sh      # alice signs in through Dex; /me shows her principal
bash tests/k8s/multi_user.sh     # the cases below
bash tests/k8s/restore.sh        # backup, damage, restore (plan §6)
```

The scripts reach the cluster by port-forward (ingress controller on 8443, Dex on 5556) and map the
names with `curl --resolve`: nothing is written to `/etc/hosts`.

| Case (plan §5) | Automated in `multi_user.sh` | Expected |
|---|---|---|
| alice's run is invisible to bob | yes | `GET /runs/<id>` 404 for bob, absent from his list; the admin reads it (200) and gets 403 on its cancel |
| shared to a group, bob sees it | yes (the log through alice's runner: no) | thomas creates a group with both, alice shares: bob's `GET` 200, in his list; unshared: 404 again |
| bob cannot cancel it | yes | `POST /runs/<id>:cancel` 403; sharing it further 403 |
| a non-admin on `/admin/*` | yes | 403 on users, groups, audit, and on inviting; the admin reads the audit log, which has `run.shared` |
| the admin publishes a catalog entry, both see it | the visibility yes; launching it needs a runner: no | alice cannot publish (403); after the admin does, both list it |
| a forged runner credential is refused | yes | 401 on `/runner/poll` and `/runner/connect` |
| alice's runner offline gives 503, no stale data; the log read through alice's runner | **no, to be validated**: needs two runner processes on the workstation (lot 3's channel) | |

Runs are queued by the API and never leased (no runner is connected), which is all these cases need.
