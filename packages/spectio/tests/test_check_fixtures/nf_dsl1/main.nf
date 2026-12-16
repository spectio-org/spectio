Channel.fromPath(params.reads).into { ch_fastqc; ch_trim }

process fastqc {
    input:
    file reads from ch_fastqc

    output:
    file '*_fastqc.{zip,html}' into ch_fastqc_results

    script:
    """
    fastqc $reads
    """
}
