"""References to records of other tools, `<source>:<type>/<id>` (api §7 `external_refs`), such as
`labid:dataset/456`. A label the caller gives, not a proof that the record exists or is theirs."""

from typing import Annotated

from pydantic import AfterValidator, Field

MAX_REFS = 1000  # per run: one per input dataset, and a few for the run itself
PATTERN = r"^[a-z][a-z0-9-]{0,31}:[a-z][a-z0-9_-]{0,31}/[A-Za-z0-9][A-Za-z0-9._-]{0,127}$"

ExternalRef = Annotated[str, Field(pattern=PATTERN)]
ExternalRefs = Annotated[
    list[ExternalRef],
    Field(max_length=MAX_REFS),
    AfterValidator(lambda refs: list(dict.fromkeys(refs))),  # each once, in the order given
]
