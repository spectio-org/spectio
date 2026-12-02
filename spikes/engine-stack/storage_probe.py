"""Show that storage plugin settings arrive from a profile key and from an env var."""
import os, sys
from snakemake import cli
os.environ["SNAKEMAKE_STORAGE_S3_ACCESS_KEY"] = "AKIA-from-env"
p = cli.get_argument_parser(profiles=[sys.argv[1]])
a = p.parse_args([])
print("endpoint_url", a.storage_s3_endpoint_url, "| retries", a.storage_s3_retries,
      "| zenodo sandbox", a.storage_zenodo_sandbox, "| access_key (env)", a.storage_s3_access_key)
