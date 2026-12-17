"""Exact branch-current oracle for solveDC, using only Python's standard library.

Form tree paths and fundamental loops directly, enforce KCL and KVL with
rational arithmetic, then enumerate every corner of each load box. This
checker does not use the application's nodal matrix or its interval rule.
"""
import json
import math
import random
import subprocess
from collections import defaultdict
from fractions import Fraction as F
from itertools import product
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SEED = 7122026
rng = random.Random(SEED)


def fixture(i):
    edges, loads = [], []
    for prefix in ['A', 'B', 'G']:
        count = rng.randint(2, 6)
        nodes = [prefix+str(j) for j in range(count)]
        for j in range(1, count):
            pair = [nodes[j], rng.choice(nodes[:j])]
            rng.shuffle(pair)
            edges.append((pair[0], pair[1], rng.randrange(2, 401)))
        for _ in range(rng.randint(1, 4)):
            edges.append((rng.choice(nodes), rng.choice(nodes), rng.randrange(2, 401)))
    rng.shuffle(edges)
    def points(prefix):
        return sorted({p for a, b, _ in edges for p in (a, b) if p.startswith(prefix)})
    def choose(prefix):
        return rng.choice(points(prefix))
    ground = points('G')
    for j in range(1 + i % 5):
        net = 'AB'[j % 2]
        loads.append(dict(id='L'+str(j), source=net+'0', positive=choose(net),
                          negative=choose('G'), ref=ground[j % 2], ma=rng.randint(1, 1450)))
    probes = [dict(id='S'+str(j), **{'from': a, 'to': b})
              for j, (a, b) in enumerate(zip(ground, ground[1:]))]
    return [[{'id': 'e'+str(j), 'from': a, 'to': b, 'mohm': r}
             for j, (a, b, r) in enumerate(edges)], loads, probes]


def path(tree, u, v):
    q, paths = [u], {u: []}
    for a in q:
        if a == v:
            return paths[a]
        for b, i, sign in tree[a]:
            if b not in paths:
                paths[b] = paths[a]+[(i, sign)]
                q.append(b)
    return None


def exact(edges, loads):
    # One branch variable per physical core. The equations below retain
    # self-loops and duplicates with independent current variables.
    tree = defaultdict(list)
    nodes, equations = set(), []
    n, k = len(edges), len(loads)
    for i, e in enumerate(edges):
        a, b = e['from'], e['to']
        nodes.update([a, b])
        back = path(tree, b, a)
        if back is None:
            tree[a].append((b, i, 1))
            tree[b].append((a, i, -1))
        else:
            row = [0]*(n+k)
            for j, sign in back+[(i, 1)]:
                row[j] += sign * edges[j]['mohm']
            equations.append(row)
    # Discard exactly one dependent KCL equation per connected component.
    for node in sorted(nodes):
        if node.endswith('0'):
            continue
        row = [int(e['from'] == node)-int(e['to'] == node) for e in edges]
        row.extend(l['ma'] * (int(l['source'] == node) + int(l['negative'] == node)
                             - int(l['ref'] == node) - int(l['positive'] == node))
                   for l in loads)
        equations.append(row)
    assert len(equations) == n
    M = [list(map(F, row)) for row in equations]
    for i in range(n):
        pivot = next(j for j in range(i, n) if M[j][i])
        M[i], M[pivot] = M[pivot], M[i]
        M[i] = [x/M[i][i] for x in M[i]]
        for j in range(n):
            if i == j or not M[j][i]:
                continue
            f = M[j][i]
            M[j] = [x-f*y for x, y in zip(M[j], M[i])]
    return [row[n:] for row in M], tree


def all_corners(edges, loads, probes):
    basis, tree = exact(edges, loads)
    paths = [(path(tree, l['source'], l['positive']), path(tree, l['negative'], l['ref'])) for l in loads]
    for active in product([0, 1], repeat=len(loads)):
        current = [sum((v for v, bit in zip(row, active) if bit), F()) for row in basis]
        def mv(p):
            return sum((current[j]*edges[j]['mohm']*sign for j, sign in p), F())/1000
        loss = sum(c*c*e['mohm'] for c, e in zip(current, edges))/1_000_000
        parts = [(mv(p), mv(n)) for p, n in paths]
        offset = [mv(path(tree, p['from'], p['to'])) for p in probes]
        yield current, parts, offset, loss


def main():
    cases = [fixture(i) for i in range(240)]
    js = """import {solveDC} from './src/dc.mjs';
      import {readFileSync} from 'node:fs';
      console.log(JSON.stringify(JSON.parse(readFileSync(0,'utf8')).map(a=>solveDC(...a))));"""
    out = subprocess.run(['node', '--input-type=module', '-e', js], cwd=ROOT, check=True,
                         input=json.dumps(cases), stdout=subprocess.PIPE, text=True, encoding='utf8')
    results = json.loads(out.stdout)
    assert len(results) == len(cases)
    errors = defaultdict(float)
    corners, checks, cancellation = 0, 0, 0
    def check(unit, x, y):
        nonlocal checks
        delta = abs(x-float(y))
        assert math.isfinite(x) and delta < 1e-7, (unit, x, float(y), delta)
        errors[unit] = max(errors[unit], delta)
        checks += 1
    for inp, observed in zip(cases, results):
        assert observed['state'] == 'solved'
        table = list(all_corners(*inp))
        corners += len(table)
        current, parts, offset, loss = table[-1]
        check('mW', observed['lossMw'], loss)
        for j, r in enumerate(observed['branches']):
            seq = [x[0][j] for x in table]
            check('mA', r['ma'], current[j])
            check('mA', r['current']['min'], min(seq))
            check('mA', r['current']['max'], max(seq))
            check('mA', r['peakMa'], max(map(abs, seq)))
            if max(map(abs, seq)) > abs(current[j]):
                cancellation += 1
        for j, r in enumerate(observed['loads']):
            seq = [sum(x[1][j]) for x in table]
            check('mV', r['positiveMv'], parts[j][0])
            check('mV', r['returnMv'], parts[j][1])
            check('mV', r['drop']['min'], min(seq))
            check('mV', r['drop']['max'], max(seq))
        for j, r in enumerate(observed['probes']):
            seq = [x[2][j] for x in table]
            check('mV', r['mv'], offset[j])
            check('mV', r['offset']['min'], min(seq))
            check('mV', r['offset']['max'], max(seq))
    assert cancellation > 0
    print(json.dumps(dict(method='exact branch KCL/KVL and all load corners',
                          seed=SEED, cases=len(cases), corners=corners,
                          greaterPeakThanFullLoad=cancellation, checks=checks,
                          maximumAbsoluteError=dict(errors), matched=True), indent=2))


if __name__ == '__main__':
    main()
