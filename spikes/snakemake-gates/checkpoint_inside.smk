onsuccess:
    print("ONSUCCESS")

# Stage 1 holds a checkpoint and a rule known only after it (`hidden`); stage 2 is `late`, `summary`.
# `side` is a leaf of stage 1 that nothing consumes; `late` reads the hidden files directly.
rule all:
    input: "results/summary.txt", "results/side.txt"

checkpoint fan:
    output: directory("results/parts")
    shell: "mkdir -p {output}; for i in 1 2 3; do echo $i > {output}/$i.txt; done"

rule hidden:
    input: "results/parts/{i}.txt"
    output: "results/hidden/{i}.txt"
    shell: "cp {input} {output}"

rule known:
    output: "results/known.txt"
    shell: "echo k > {output}"

rule side:
    input: "results/known.txt"
    output: "results/side.txt"
    shell: "cp {input} {output}"

def parts(wc):
    d = checkpoints.fan.get().output[0]
    return expand("results/hidden/{i}.txt", i=glob_wildcards(d + "/{i}.txt").i)

rule late:
    input: parts
    output: "results/late.txt"
    shell: "cat {input} > {output}"

rule summary:
    input: "results/late.txt", "results/known.txt"
    output: "results/summary.txt"
    shell: "cat {input} > {output}"
