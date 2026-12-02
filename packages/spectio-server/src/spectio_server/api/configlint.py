"""Format and lint an engine's config text (api §5.14; the contract's "Format and lint").

`POST /config:format` answers the re-formatted text and its diagnostics, `POST /config:lint`
the diagnostics alone: the Nextflow checks (`nextflow lint -o json`, then `nextflow -C <file>
config` for its unrecognized options) and the Snakemake fact sheet's (`spectio.configlint`:
an unknown profile key is an error, an unknown resource name a warning). The text is at most
64 KiB, as an engine layer's (413 above that); a machine without `nextflow` answers 503
`nextflow-missing`. The routes are mounted with the config layers' (`check_runner`).
"""

from typing import Any

from fastapi import APIRouter, Depends

from spectio import configlayers, configlint
from spectio_server import authz
from spectio_server.api import models
from spectio_server.api.problems import Problem

router = APIRouter(dependencies=[Depends(authz.check_runner)])


def _check(text: str) -> None:
    """413 above 64 KiB: the cap one engine layer's text has (api §5.14)."""
    if len(text.encode()) > configlayers.MAX_TEXT:
        detail = "A config text is at most 64 KiB."
        raise Problem(413, "request-too-large", "Request too large", detail)


def _diagnostics(found: list[configlint.Diagnostic]) -> list[dict[str, Any]]:
    return [d.model_dump() for d in found]


@router.post("/config:lint", response_model=models.ConfigLint)
def lint_config(body: models.ConfigText) -> dict[str, Any]:
    """The text's diagnostics: `nextflow lint`'s errors, nextflow's unrecognized options, a
    Snakemake profile's unknown keys (errors) and unknown resource names (warnings)."""
    _check(body.text)
    try:
        found = configlint.lint(body.engine, body.text)
    except configlint.NextflowMissing as exc:
        raise Problem(503, "nextflow-missing", "Nextflow missing", str(exc)) from None
    except TimeoutError as exc:
        raise Problem(504, "nextflow-timeout", "Nextflow too slow", str(exc)) from None
    return {"diagnostics": _diagnostics(found)}


@router.post("/config:format", response_model=models.ConfigFormat)
def format_config(body: models.ConfigText) -> dict[str, Any]:
    """The text as the engine's formatter writes it — or the text unchanged with the errors
    that stopped it — and the diagnostics."""
    _check(body.text)
    try:
        text, found = configlint.format(body.engine, body.text)
    except configlint.NextflowMissing as exc:
        raise Problem(503, "nextflow-missing", "Nextflow missing", str(exc)) from None
    except TimeoutError as exc:
        raise Problem(504, "nextflow-timeout", "Nextflow too slow", str(exc)) from None
    return {"text": text, "diagnostics": _diagnostics(found)}
