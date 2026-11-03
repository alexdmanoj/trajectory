"""Map Trajectory's motor catalogue onto OpenRocket's own motor database, so an exported .ork names each motor the way OpenRocket does.

    java ... MotorDb.java motordb.jsonl                     (see README.md)
    python scripts/openrocket/map-motors.py motordb.jsonl   (writes src/data/orMotors.json and prints a report)

Trajectory's catalogue calls a motor "D24"; OpenRocket calls it "D24T" (the letter is the propellant). A file that says "D24" is matched to
some other motor, so the designation has to be exact. Where the thrust curve in OpenRocket's database is the same one as ours the match is
marked exact; the same motor can have several curves (different test stands), and then the closest is used.

Output: {catalogue id: [OpenRocket designation, digest of its thrust curve, difference between the two curves (0 = same)]}
"""
import json
import os
import re
import sys

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.normpath(os.path.join(here, '..', '..'))
orm = [json.loads(line) for line in open(sys.argv[1], encoding='utf8')]
ours = json.load(open(os.path.join(root, 'src', 'data', 'motors.json'), encoding='utf8'))
ours = ours['motors'] if isinstance(ours, dict) else ours

ALIAS = {'Cesaroni': 'cesaroni', 'Loki': 'loki', 'AeroTech': 'aerotech', 'Estes': 'estes', 'Quest': 'quest', 'Apogee': 'apogee'}


def maker_ok(a, b):
    a = ALIAS.get(a, a.lower())
    b = b.lower()
    return a in b or (a.startswith('aero') and b.startswith('aero'))


def base(name):
    """"F42T/L" and "F42" are the same motor: keep the class letter and the number."""
    m = re.match(r'^([A-Z])\s*(\d+(?:\.\d+)?)', name.replace(' ', ''))
    return (m.group(1), m.group(2)) if m else (name, '')


def difference(o, m):
    max_n = m.get('maxN', o['max'])
    return abs(o['impulse'] - m['impNs']) / max(m['impNs'], 1e-6) + abs(o['max'] - max_n) / max(max_n, 1e-6) + abs(o['len'] * 1000 - m['len']) / 100


out = {}
missing = []
for m in ours:
    cands = [o for o in orm if maker_ok(m['maker'], o['maker']) and abs(o['dia'] * 1000 - m['dia']) < 0.8 and (base(o['designation']) == base(m['name']) or base(o['common']) == base(m['name']))]
    if not cands:
        missing.append(m)
        continue
    best = min(cands, key=lambda o: difference(o, m))
    out[m['id']] = [best['designation'], best['digest'], round(difference(best, m), 3)]

json.dump(out, open(os.path.join(root, 'src', 'data', 'orMotors.json'), 'w', encoding='utf8'), separators=(',', ':'))
exact = sum(1 for v in out.values() if v[2] <= 0.03)
print(f'{len(out)} of {len(ours)} motors found in OpenRocket ({exact} with the same thrust curve, {len(out) - exact} with a different curve for the same motor); {len(missing)} not in OpenRocket')
for m in missing[:20]:
    print('  not in OpenRocket:', m['maker'], m['name'], m['dia'], 'mm')
