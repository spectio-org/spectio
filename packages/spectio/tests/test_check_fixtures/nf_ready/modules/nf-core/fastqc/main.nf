process FASTQC {
    conda "${moduleDir}/environment.yml"
    container "quay.io/biocontainers/fastqc:0.12.1--hdfd78af_0"
    input:
    path reads
    script:
    "fastqc ${reads}"
}
