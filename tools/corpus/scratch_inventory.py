#!/usr/bin/env python3
"""Count the files of a scratch folder, by folder and by run. It reads names only: it opens,
changes and deletes nothing.

The cluster mails anyone with more than 15 million files on /scratch
(https://wiki.embl.de/cluster/Env, "Scratch space"). Run it in a SLURM job, not on a login node:

    sbatch -c 4 --mem 8G -t 4:00:00 -o /scratch/$USER/scratch-inventory.txt \\
        --wrap "python3 scratch_inventory.py /scratch/$USER"

Python 3.6 or later, no dependency.
"""

import os
import queue
import re
import sys
import threading
import time
from collections import Counter

THREADS = 16
RUN = re.compile(r"run_[0-9A-Z]{26}$")


def group(parts):
    """What a folder counts for: `<run>/<launch or work>` in a run, else its first three names."""
    for i, name in enumerate(parts):
        if RUN.match(name):
            return "/".join(parts[: i + 2])
    return "/".join(parts[:3])


def count(root):
    """Entries by group (folders are inodes too), and the folders that could not be read."""
    todo, found, unread, lock = queue.Queue(), Counter(), [], threading.Lock()
    todo.put(())

    def work():
        while True:
            parts = todo.get()
            n = Counter()
            try:
                with os.scandir(os.path.join(root, *parts)) as entries:
                    for entry in entries:
                        inside = (*parts, entry.name)
                        if entry.is_dir(follow_symlinks=False):
                            n[group(inside)] += 1
                            todo.put(inside)
                        else:
                            n[group(parts) or "(top)"] += 1
            except OSError as exc:
                with lock:
                    unread.append(f"{'/'.join(parts)}: {exc.strerror}")
            with lock:
                found.update(n)
            todo.task_done()

    for _ in range(THREADS):
        threading.Thread(target=work, daemon=True).start()
    todo.join()
    return found, unread


def table(title, rows, top=40):
    print(f"\n## {title}")
    for name, n in rows.most_common(top):
        print(f"{n:12d}  {name}")
    if len(rows) > top:
        rest = sum(rows.values()) - sum(n for _, n in rows.most_common(top))
        print(f"{rest:12d}  ({len(rows) - top} others)")


def main(root):
    began = time.time()
    found, unread = count(root)
    first, parts, runs = Counter(), Counter(), Counter()
    for name, n in found.items():
        names = name.split("/")
        first[names[0]] += n
        at = next((i for i, x in enumerate(names) if RUN.match(x)), None)
        if at is not None:
            parts["/".join([*names[:at], "<run>", *names[at + 1 :]])] += n
            runs[name] += n
    print(f"{sum(found.values())} entries under {root}, in {time.time() - began:.0f} s")
    table("By first folder", first)
    table("By folder, three levels", Counter({k: n for k, n in found.items() if k not in runs}))
    table("Runs, by part", parts)
    print("\n## Every run, by part (entries, last change of the folder)")
    for name, n in runs.most_common():
        try:
            changed = os.lstat(os.path.join(root, name)).st_mtime
            day = time.strftime("%Y-%m-%d", time.localtime(changed))
        except OSError:
            day = "?"
        print(f"{n:12d}  {day}  {name}")
    if unread:
        print(f"\n## Not read: {len(unread)}")
        print("\n".join(unread[:20]))


if __name__ == "__main__":
    main(sys.argv[1])
