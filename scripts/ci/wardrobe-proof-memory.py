"""Read host procfs outside the proof container; stdout contains numeric samples only."""

import os
from pathlib import Path
import sys
import time

INTERVAL_SECONDS = 0.02
MAX_SAMPLES = 6500
FIELDS = ("VmRSS", "VmHWM", "RssAnon", "RssFile")


def executable_is(process, path):
    return os.path.samestat((process / "exe").stat(), (process / "root" / path).stat())


def start_time(process):
    return (process / "stat").read_text().rsplit(") ", 1)[1].split()[19]


def cgroup(process):
    return next(
        line[3:] for line in (process / "cgroup").read_text().splitlines()
        if line.startswith("0::/")
    )


def sample_worker(init_pid, stop, proc=Path("/proc"), cgroups=Path("/sys/fs/cgroup")):
    init = proc / str(init_pid)
    if not executable_is(init, "usr/bin/tini"):
        raise ValueError("unexpected init")
    group = cgroup(init)
    group_current = cgroups / group.lstrip("/") / "memory.current"
    children = init / "task" / str(init_pid) / "children"
    start_deadline = time.monotonic() + 2
    while not stop.exists() and time.monotonic() < start_deadline:
        child_ids = children.read_text().split()
        if len(child_ids) == 1:
            worker = proc / str(int(child_ids[0]))
            if executable_is(worker, "usr/local/bin/node"):
                break
        time.sleep(INTERVAL_SECONDS)
    else:
        raise ValueError("missing Node child")
    identity = start_time(worker)
    if cgroup(worker) != group:
        raise ValueError("unexpected Node cgroup")

    for index in range(MAX_SAMPLES):
        if stop.exists():
            return index > 0
        now = time.time_ns() // 1_000_000
        status = dict(
            (name, int(value.split()[0]) * 1024)
            for line in (worker / "status").read_text().splitlines()
            for name, _, value in [line.partition(":")]
            if name in FIELDS
        )
        current = int(group_current.read_text())
        if start_time(worker) != identity or not executable_is(worker, "usr/local/bin/node"):
            raise ValueError("Node identity changed")
        print(now, *(status[name] for name in FIELDS), current, sep="\t", flush=True)
        time.sleep(INTERVAL_SECONDS)
    return False


if __name__ == "__main__":
    try:
        sys.exit(0 if sample_worker(int(sys.argv[1]), Path(sys.argv[2])) else 1)
    except (OSError, ValueError, IndexError, KeyError, StopIteration) as error:
        # Exception messages can contain host paths.
        print(f"Memory observer incomplete ({type(error).__name__}).", file=sys.stderr)
        sys.exit(1)
