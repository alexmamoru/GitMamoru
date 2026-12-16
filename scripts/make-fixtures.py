#!/usr/bin/env python3
"""Builds the fixture repositories of Phase 8 (REQUIREMENTS TEST-3) for manual
checks in the nested display: one folder per scenario, recreated each run.

Usage: scripts/make-fixtures.py <empty or fixtures folder>

Git runs with the user's configuration hidden (HOME and GIT_CONFIG_GLOBAL point
inside the target folder), so nothing of the developer's setup leaks in.
"""
import os
import shutil
import subprocess
import sys

TARGET = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "fixtures")
HOME = os.path.join(TARGET, ".home")
ENV = dict(
    os.environ,
    HOME=HOME,
    XDG_CONFIG_HOME=os.path.join(HOME, ".config"),
    GIT_CONFIG_GLOBAL=os.path.join(HOME, ".gitconfig"),
    GIT_CONFIG_NOSYSTEM="1",
    GIT_AUTHOR_NAME="Fixture",
    GIT_AUTHOR_EMAIL="fixture@example.org",
    GIT_COMMITTER_NAME="Fixture",
    GIT_COMMITTER_EMAIL="fixture@example.org",
)
clock = [1790000000]


def git(cwd, *args, check=True, stdin=None):
    clock[0] += 600
    env = dict(ENV, GIT_AUTHOR_DATE=f"{clock[0]} +0000", GIT_COMMITTER_DATE=f"{clock[0]} +0000")
    return subprocess.run(["git", *args], cwd=cwd, env=env, check=check, input=stdin, capture_output=True)


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        f.write(text)


def new_repo(name):
    root = os.path.join(TARGET, name)
    shutil.rmtree(root, ignore_errors=True)
    os.makedirs(root)
    git(root, "init", "-q", "-b", "main")
    write(os.path.join(root, "README.md"), f"# {name}\n")
    git(root, "add", "-A")
    git(root, "commit", "-qm", "Initial commit")
    return root


def commit(root, path, text, message):
    write(os.path.join(root, path), text)
    git(root, "add", "-A")
    git(root, "commit", "-qm", message)


def octopus():
    root = new_repo("octopus")
    for name in ["one", "two", "three", "four"]:
        git(root, "switch", "-q", "-c", name, "main")
        commit(root, f"{name}.txt", f"{name}\n", f"Add {name}")
    git(root, "switch", "-q", "main")
    git(root, "merge", "-q", "--no-edit", "one", "two", "three", "four")


def criss_cross():
    root = new_repo("criss-cross")
    git(root, "switch", "-q", "-c", "a")
    commit(root, "a.txt", "a\n", "a1")
    git(root, "switch", "-q", "-c", "b", "main")
    commit(root, "b.txt", "b\n", "b1")
    git(root, "merge", "-q", "--no-ff", "--no-edit", "a")
    git(root, "switch", "-q", "a")
    git(root, "merge", "-q", "--no-ff", "--no-edit", "b~1")


def long_linear(count=20000):
    root = new_repo("long-linear")
    # fast-import: thousands of commits in a second.
    lines = []
    for i in range(count):
        data = f"line {i}\n"
        message = f"Commit {i}"
        lines += [
            "commit refs/heads/main",
            f"committer Fixture <fixture@example.org> {1790000000 + i * 60} +0000",
            f"data {len(message)}",
            message,
        ]
        if i == 0:
            lines.append("from refs/heads/main^0")
        lines += [f"M 644 inline file{i % 50}.txt", f"data {len(data)}", data]
    git(root, "fast-import", "--quiet", stdin=("\n".join(lines) + "\n").encode())
    git(root, "reset", "-q", "--hard", "main")


def parallel(branches=60):
    root = new_repo("parallel-branches")
    for i in range(branches):
        git(root, "switch", "-q", "-c", f"feature/{i:02d}", "main")
        commit(root, f"f{i}.txt", f"{i}\n", f"Feature {i}")
    git(root, "switch", "-q", "main")


def renames():
    root = new_repo("renames")
    commit(root, "src/old_name.php", "<?php\n" + "// line\n" * 40, "Add a file")
    git(root, "mv", "src/old_name.php", "src/new_name.php")
    git(root, "commit", "-qm", "Rename it")
    os.makedirs(os.path.join(root, "lib/moved"), exist_ok=True)
    git(root, "mv", "src/new_name.php", "lib/moved/Renamed File.php")
    git(root, "commit", "-qm", "Move it into a folder with a space")
    write(os.path.join(root, "lib/moved/Renamed File.php"), "<?php\n" + "// line\n" * 39 + "// changed\n")
    git(root, "mv", "lib/moved/Renamed File.php", "lib/final.php")
    # Left uncommitted: a rename with a change in the working tree.


def conflicts():
    root = new_repo("merge-conflict")
    commit(root, "app.php", "<?php\nfunction total() {\n  return 1;\n}\n", "Base")
    git(root, "switch", "-q", "-c", "feature")
    commit(root, "app.php", "<?php\nfunction total() {\n  return 2;\n}\n", "Feature changes total")
    git(root, "switch", "-q", "main")
    commit(root, "app.php", "<?php\nfunction total() {\n  return 3;\n}\n", "Main changes total")
    git(root, "merge", "--no-edit", "feature", check=False)

    root = new_repo("rebase-conflict")
    commit(root, "app.php", "<?php\n$a = 1;\n", "Base")
    git(root, "switch", "-q", "-c", "feature")
    commit(root, "app.php", "<?php\n$a = 2;\n", "Feature")
    commit(root, "other.php", "<?php\n", "Feature, second step")
    git(root, "switch", "-q", "main")
    commit(root, "app.php", "<?php\n$a = 3;\n", "Main")
    git(root, "switch", "-q", "feature")
    git(root, "rebase", "main", check=False)


def detached():
    root = new_repo("detached-head")
    commit(root, "a.txt", "1\n", "First")
    commit(root, "a.txt", "2\n", "Second")
    git(root, "switch", "-q", "--detach", "HEAD~1")


def shallow_and_bare():
    source = new_repo("source-for-clones")
    for i in range(30):
        commit(source, "a.txt", f"{i}\n", f"Step {i}")
    shallow = os.path.join(TARGET, "shallow-clone")
    shutil.rmtree(shallow, ignore_errors=True)
    git(TARGET, "clone", "-q", "--depth", "5", f"file://{source}", shallow)
    bare = os.path.join(TARGET, "bare.git")
    shutil.rmtree(bare, ignore_errors=True)
    git(TARGET, "clone", "-q", "--bare", source, bare)


def worktrees():
    root = new_repo("worktrees")
    commit(root, "a.txt", "a\n", "Work")
    for name in ["hotfix", "review"]:
        path = os.path.join(TARGET, f"worktrees-{name}")
        shutil.rmtree(path, ignore_errors=True)
        git(root, "worktree", "add", "-q", "-b", name, path)
    write(os.path.join(TARGET, "worktrees-hotfix", "a.txt"), "changed in a worktree\n")


def unusual_paths():
    root = new_repo("unusual-paths")
    for path in ["папка/файл.txt", "with space/name with space.txt", "émoji 🚀/x.md", "-starts-with-dash.txt"]:
        write(os.path.join(root, path), "x\n")
    with open(os.path.join(root, "binary.bin"), "wb") as f:
        f.write(bytes(range(256)) * 4096)
    git(root, "add", "-A")
    git(root, "commit", "-qm", "Unusual paths and a binary file")


def main():
    os.makedirs(HOME, exist_ok=True)
    for build in [octopus, criss_cross, long_linear, parallel, renames, conflicts, detached, shallow_and_bare,
                  worktrees, unusual_paths]:
        build()
        print(f"built {build.__name__}")
    print(f"Fixtures in {TARGET}")


main()
