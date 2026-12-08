"""`GET /registries/{source}`: the nf-core and Snakemake catalog lists Add pipeline searches
(next-wave T4, api §5.6 "Registries"). The server fetches them, from fixed URLs only, and keeps
them (`spectio_server.registries`); this route never waits for the network."""

from typing import Any

from fastapi import APIRouter, Request

from spectio_server.api import models
from spectio_server.registries import Source

router = APIRouter()


@router.get("/registries/{source}", response_model=models.RegistryList)
def registry(source: Source, request: Request) -> dict[str, Any]:
    return request.app.state.registries.get(source)  # type: ignore[no-any-return]
