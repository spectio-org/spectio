<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/brand/logo_dark.svg">
    <img alt="Spectio" src="docs/assets/brand/logo_light.svg" width="420">
  </picture>
</p>

<p align="center">
  <b>Launch, monitor and resume your Nextflow and Snakemake runs, on your own cluster.</b><br>
  Open-source run manager for HPC, from the browser, the CLI or the API.
</p>

<p align="center">
  <img alt="Stage: 0.0.1 in preparation" src="https://img.shields.io/badge/stage-0.0.1%20in%20preparation-8B5CF6">
  <img alt="Engines: Nextflow and Snakemake" src="https://img.shields.io/badge/engines-Nextflow%20%C2%B7%20Snakemake-5A4FCF">
  <img alt="Runs on SLURM" src="https://img.shields.io/badge/runs%20on-SLURM-EC5F87">
</p>

- **Launch** a pipeline (nf-core, the Snakemake catalog or your own repository) with its parameters from its schema.
- **Monitor** every run live, stage by stage, including runs started in a terminal.
- **Resume** a failed run from the engine's cache, and browse its results.

## Status

0.0.1 is built and not released yet. It runs on a SLURM login node or one machine. A multi-user test instance runs on Kubernetes at EMBL. Do not install the `0.0.0` packages: they only reserve the names.

## Links

- Documentation: <https://spectio.pages.dev/>
- [Roadmap](docs/roadmap/index.md) · [Decision log](docs/decisions/log.md) · [Map of the docs](docs/map.md)
- Related: [depictio](https://github.com/depictio/depictio)

## Licence

The released packages are MIT. The licence of the repository as a whole will be set before the first release.
