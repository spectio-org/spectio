rule align:
    input: "results/trimmed.txt"
    output: "results/aligned.txt"
    shell: "echo align > {output}"

rule call:
    input: "results/aligned.txt"
    output: "results/calls.txt"
    shell: "echo call > {output}"

