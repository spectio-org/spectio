"""Extract the script of corpus-compat-row's template for one engine, run it in a workspace. Usage: ccr-test.py SKILL.md WS PIPE PIN nf|smk"""
import subprocess, sys
skill, ws, pipe, pin, engine = sys.argv[1:6]
body = open(skill).read().split("```bash\n")[1].split("\n   EOF\n")[0]
lines = [l[3:] for l in body.split("\n")][1:]  # drop the heredoc opener
keep, mode = [], None
for l in lines:
    if l.startswith("# --- Nextflow"): mode = "nf"; continue
    if l.startswith("# --- Snakemake"): mode = "smk"; continue
    if l.startswith("# --- end"): mode = None; continue
    if mode in (None, engine): keep.append(l)
code = "\n".join(keep).replace("<pipeline>", pipe).replace("<pin>", pin)
r = subprocess.run(["python3", "-"], input=code, text=True, cwd=ws, capture_output=True)
print(r.stdout.strip(), r.stderr[-400:])
