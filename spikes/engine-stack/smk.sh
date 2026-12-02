#!/usr/bin/env bash
# Run snakemake from the spike env (no install): ./smk.sh <snakemake args>
exec uv run --no-project --with snakemake --with snakemake-executor-plugin-slurm \
  --with snakemake-storage-plugin-s3 --with snakemake-storage-plugin-http \
  --with snakemake-storage-plugin-zenodo --with snakemake-storage-plugin-fs \
  snakemake "$@"
