"""Compare a simple model with a synthetic light curve."""

import csv
import json
import math
import sys
from pathlib import Path

period = float(sys.argv[1])
if not math.isfinite(period) or period <= 0:
    raise ValueError("Use a positive period in hours.")

with Path("data/flux.csv").open() as stream:
    rows = list(csv.DictReader(stream))
errors = [
    float(row["flux"]) - (10 + math.sin(math.tau * float(row["hour"]) / period))
    for row in rows
]
print(
    json.dumps(
        {
            "period_h": period,
            "rmse": round(math.sqrt(sum(e * e for e in errors) / len(errors)), 8),
        }
    )
)
