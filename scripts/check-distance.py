"""Optional independent optimality check, requires Python 3, NumPy and SciPy.

Read all physical pair outcomes from the independent graph oracle, not the
working solver's compressed matrix. Solve the full integer covering problem
using HiGHS without essential-row pruning or component decomposition.
"""
import itertools
import json
import sys
import time
from pathlib import Path

import numpy as np
import scipy
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import csc_matrix


def verify(payload):
    names = payload["hypotheses"]
    tests = payload["tests"]
    signatures = np.array([list(map(int, test["bits"])) for test in tests], dtype=np.uint8).T
    ij = np.array(list(itertools.combinations(range(len(names)), 2)))
    constraints = signatures[ij[:, 0]] ^ signatures[ij[:, 1]]
    assert np.all(constraints.sum(axis=1) > 0)
    # Constant columns cannot separate any pair and need no integer variable.
    changes = constraints[:, constraints.any(axis=0)]
    a = csc_matrix(changes.astype(float))
    weights = np.ones(a.shape[1])
    for distance in (1, 2, 3, 5):
        tic = time.perf_counter()
        rhs = np.full(a.shape[0], float(distance))
        solution = milp(weights, integrality=weights, bounds=Bounds(0, distance),
                        constraints=LinearConstraint(a, rhs, np.inf),
                        options={"mip_rel_gap": 0, "time_limit": 900})
        assert solution.success, solution.message
        counts = np.rint(solution.x).astype(np.int64)
        assert np.all(a @ counts >= rhs)
        total = int(counts.sum())
        assert abs(solution.mip_dual_bound - total) < 1e-6
        assert total == payload["expected"][str(distance)]
        record = {"release": payload["release"], "physicalTests": len(tests),
                  "nonConstant": int(a.shape[1]), "constraints": int(a.shape[0]),
                  "distance": distance, "upper": total, "lower": round(solution.mip_dual_bound),
                  "seconds": round(time.perf_counter() - tic, 3)}
        print(json.dumps(record), flush=True)
        yield record


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("python scripts/check-distance.py oracle-matrix.json new-result.json")
    source = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    results = [row for matrix in source for row in verify(matrix)]
    report = {"solver": "scipy.optimize.milp / HiGHS", "scipy": scipy.__version__,
              "numpy": np.__version__, "runs": results}
    with Path(sys.argv[2]).open("x", encoding="utf-8") as stream:
        json.dump(report, stream, indent=2)
        stream.write("\n")
