#!/usr/bin/env python3
"""Creates a large synthetic repository for performance tests of the commit graph.

Usage:
    scripts/make-large-repo.py /tmp/big-repo [commits]

The history has a main line, a five-commit side branch merged back every 50
commits, and 7 branches pointing into it. Commit dates are fixed, so the
result is the same on every run. Then measure with:

    GM_PERF_REPO=/tmp/big-repo cargo test --release -p gitmamoru-core \\
        --test graph_perf -- --ignored --nocapture
"""

import subprocess
import sys
from pathlib import Path


def stream(commits: int):
    time = 1_500_000_000
    mark = 0
    main_tip = None

    def commit(ref: str, message: str, parents: list[int]) -> int:
        nonlocal mark, time
        mark += 1
        time += 30
        who = f"Dev{mark % 40} <dev{mark % 40}@example.org> {time} +0000"
        lines = [f"commit {ref}", f"mark :{mark}", f"author {who}", f"committer {who}"]
        data = message.encode()
        lines.append(f"data {len(data)}\n{message}")
        if parents:
            lines.append(f"from :{parents[0]}")
            lines.extend(f"merge :{p}" for p in parents[1:])
        content = str(mark)
        lines.append(f"M 644 inline f{mark % 100}.txt\ndata {len(content)}\n{content}\n")
        sys.stdout.write("\n".join(lines) + "\n")
        return mark

    count = 0
    while count < commits:
        main_tip = commit("refs/heads/main", f"main commit {count}", [main_tip] if main_tip else [])
        count += 1
        if count % 50 == 0:
            tip = main_tip
            for k in range(5):
                tip = commit(f"refs/heads/side{count % 7}", f"side {count}-{k}", [tip])
                count += 1
            main_tip = commit("refs/heads/main", f"Merge side {count}", [main_tip, tip])
            count += 1


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    target = Path(sys.argv[1])
    commits = int(sys.argv[2]) if len(sys.argv) > 2 else 300_000
    if target.exists():
        sys.exit(f"{target} already exists")
    subprocess.run(["git", "init", "-q", "-b", "main", str(target)], check=True)
    importer = subprocess.Popen(["git", "fast-import", "--quiet"], cwd=target, stdin=subprocess.PIPE, text=True)
    sys.stdout = importer.stdin
    stream(commits)
    importer.stdin.close()
    sys.stdout = sys.__stdout__
    if importer.wait() != 0:
        sys.exit("git fast-import failed")
    subprocess.run(["git", "checkout", "-q", "main"], cwd=target, check=True)
    print(f"created {target}")


if __name__ == "__main__":
    main()
