process BWA_INDEX {
    memory { 7.B * fasta.size() }
    conda "${moduleDir}/environment.yml"
    container "quay.io/biocontainers/bwa:0.7.18--he4a0461_0"
    input:
    path fasta
    script:
    "bwa index ${fasta}"
}
