"""Run MotorDump.java on OpenRocket example designs and write the motor data OpenRocket used, as JSON.

    python scripts/openrocket/motordump.py <OpenRocket-24.12.jar> <java executable> <folder with the .ork examples> <output.json> [design.ork ...]

With no design names, every .ork in the folder is dumped. The output is {design: {simulation: [{designation, impulse, avg, max, burn, launchMass, burnoutMass}]}},
which tests/openrocket-staged.test.ts uses to give each catalogue motor the same total impulse OpenRocket's own data file has.
"""
import json
import os
import subprocess
import sys

jar, java, folder, out = sys.argv[1:5]
names = sys.argv[5:] or sorted(f for f in os.listdir(folder) if f.endswith('.ork'))
here = os.path.dirname(os.path.abspath(__file__))
result = {}
for name in names:
    run = subprocess.run([java, '-Djava.awt.headless=true', '-cp', jar, os.path.join(here, 'MotorDump.java'), os.path.join(folder, name)],
                         capture_output=True, text=True, encoding='utf8')
    sims = {}
    for line in run.stdout.splitlines():
        if not line.startswith('MOTOR|'):
            continue
        parts = line.split('|')
        rec = {'designation': parts[2]}
        for kv in parts[3:]:
            k, v = kv.split('=')
            rec[k] = float(v)
        sims.setdefault(parts[1], []).append(rec)
    result[name] = sims
    print(name, {k: len(v) for k, v in sims.items()}, file=sys.stderr)
with open(out, 'w', encoding='utf8') as f:
    json.dump(result, f, indent=1)
