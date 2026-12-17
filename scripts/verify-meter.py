"""Check two-wire resistance predictions using an exact 2n-node network.

Python standard library only. Excite each station in turn with 1 A between
the conductors. Keep each termination and both wires as separate branches.
Solve all probe columns simultaneously by rational Gaussian elimination.
"""
import json
import math
import random
import subprocess
from fractions import Fraction as F
from itertools import product
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SEED = 14851


def nodal(loops, counts, resistors):
    n = len(counts)
    if not any(counts):
        return [None] * n
    last = 2*n-1  # only this one reference node is removed
    m = [[F()] * (last+n) for _ in range(last)]

    def edge(a, b, r):
        g = 1/r
        for i, j in [(a, b), (b, a)]:
            if i != last:
                m[i][i] += g
                if j != last:
                    m[i][j] -= g

    for i, r in enumerate(loops):
        # Deliberately use unequal wire resistances.
        edge(2*i, 2*i+2, r*F(2, 5))
        edge(2*i+1, 2*i+3, r*F(3, 5))
    it = iter(resistors)
    for j, k in enumerate(counts):
        for _ in range(k):
            edge(2*j, 2*j+1, next(it))
        m[2*j][last+j] += 1
        if 2*j+1 < last:
            m[2*j+1][last+j] -= 1
    for j in range(last):
        scale = m[j][j]
        assert scale > 0
        m[j] = [v/scale for v in m[j]]
        for i in range(last):
            if i != j and m[i][j]:
                scale = m[i][j]
                m[i] = [a-scale*b for a, b in zip(m[i], m[j])]
    m.append([F()] * (last+n))
    return [m[2*j][last+j]-m[2*j+1][last+j] for j in range(n)]


def main():
    rng = random.Random(SEED)
    trials = []
    for t in range(220):
        n = 2+t % 11
        loops = [F(rng.randrange(1, 5001), 1000) for _ in range(n-1)]
        counts = [0]*n
        for _ in range(t % 4):
            counts[rng.randrange(n)] += 1
        ohm = F(rng.randrange(1000, 1500), 10)
        shunts = [float(ohm/q) if q else None for q in counts]
        trials.append(([list(map(float, loops)), shunts], nodal(loops, counts, [ohm]*sum(counts))))
    js = """import {lineOhms,terminationSurvey} from './src/rs485-meter.mjs';
      import {inspectBus} from './src/rs485.mjs';
      import {readFileSync} from 'node:fs';
      const get=k=>JSON.parse(readFileSync('examples/stations/'+k+'.json','utf8'));
      const nets={CTRL:get('netlists/master'),LINE:get('netlists/relay'),END:get('netlists/end')};
      const r=inspectBus(get('trunk'),nets);
      const cases=JSON.parse(readFileSync(0,'utf8'));
      console.log(JSON.stringify({results:cases.map(c=>lineOhms(...c)), m:terminationSurvey(r,get('meter'))}));"""
    out = subprocess.run(['node', '--input-type=module', '-e', js], check=True, cwd=ROOT,
                         input=json.dumps([v[0] for v in trials]), text=True, encoding='utf8', stdout=subprocess.PIPE)
    data = json.loads(out.stdout)
    errors, opens = [], 0

    def compare(obs, expected):
        nonlocal opens
        if expected is None:
            assert obs is None
            opens += 1
            return
        errors.append(abs(obs-float(expected)))
        assert math.isfinite(obs) and errors[-1] < 1e-8, (obs, expected)

    for (_, expected), result in zip(trials, data['results'], strict=True):
        for x, y in zip(result, expected, strict=True):
            compare(x, y)

    # Independently enumerate both extremes of every separate resistor and
    # loop. Compare per-tap minima and maxima after applying meter limits.
    m = data['m']
    loops = [F('3.2'), F('5.7')]
    corners = 0
    for p in m['patterns']:
        counts = p['counts']
        rows = []
        for signs in product([-1, 1], repeat=len(loops)+sum(counts)):
            rs = [v*(1+s*F(5, 100)) for v, s in zip(loops, signs)]
            terms = [120*(1+s*F(1, 100)) for s in signs[len(loops):]]
            rows.append(nodal(rs, counts, terms))
            corners += 1
        nominal = nodal(loops, counts, [F(120)]*sum(counts))
        for j, interval in enumerate(p['ranges']):
            seq = [r[j] for r in rows]
            compare(interval['nominal'], nominal[j])
            compare(interval['lo'], None if seq[0] is None else min(seq)*F(998, 1000)-F(1, 10))
            compare(interval['hi'], None if seq[0] is None else max(seq)*F(1002, 1000)+F(1, 10))
    print(json.dumps(dict(seed=SEED, networks=len(trials), models=len(m['patterns']), corners=corners,
                          finiteChecks=len(errors), openChecks=opens, maxErrorOhm=max(errors), matched=True), indent=2))


if __name__ == '__main__':
    main()
