rule align:
    """Docstring at column 0:
rule not_a_rule:
    shell: "true"
    """
    output:
        "report.txt",
    params:
        extra="""
--quiet
""",
    conda:
        "../workflow/envs/align.yaml"
    shell:
        "echo {params.extra} > {output}"


checkpoint fetch:
    output:
        "x",
    wrapper:
        "v5.0.0/bio/fastqc"
