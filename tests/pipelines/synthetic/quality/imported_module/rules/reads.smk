rule make_reads:
    output: "results/reads.txt"
    shell: "echo make_reads > {output}"

rule trim_reads:
    input: "results/reads.txt"
    output: "results/trimmed.txt"
    shell: "echo trim_reads > {output}"

