"""Sample summed RSS of an isolated Chromium process family on Linux."""
import json
from pathlib import Path
import signal
import sys
import time

root_pid = int(sys.argv[1])
output = Path(sys.argv[2])
running = True


def stop(_signal, _frame):
    global running
    running = False


signal.signal(signal.SIGTERM, stop)
started = time.monotonic()
samples = []
while running and Path(f'/proc/{root_pid}').exists():
    pending = [root_pid]
    resident = processes = 0
    while pending:
        pid = pending.pop()
        try:
            pending.extend(map(int, Path(f'/proc/{pid}/task/{pid}/children').read_text().split()))
            status = dict(line.split(':', 1) for line in Path(f'/proc/{pid}/status').read_text().splitlines())
            resident += int(status.get('VmRSS', '0').split()[0]) * 1024
            processes += 1
        except (FileNotFoundError, ProcessLookupError):
            pass
    samples.append({'elapsed_ms': round((time.monotonic() - started) * 1000, 2),
                    'resident_bytes': resident, 'processes': processes})
    time.sleep(0.02)
output.write_text(json.dumps({'sampled_peak_resident_bytes': max((s['resident_bytes'] for s in samples), default=0),
                             'sample_interval_ms': 20, 'samples': samples,
                             'note': 'Summed /proc VmRSS for the live Chromium process family; shared pages count per process. Sampling may miss shorter peaks.'}, indent=2) + '\n')
