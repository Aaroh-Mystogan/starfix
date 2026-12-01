"""Summarise the real-photo benchmark: a table and a figure.

    python experiments/benchmark_report.py [experiments/results/benchmark.json] [--out experiments/results]

Writes <out>/benchmark_table.tex (a LaTeX table), <out>/figures/fig_benchmark.pdf, <out>/benchmark_stats.json,
and prints a plain-text summary. Medians carry 95% bootstrap intervals; rates carry Wilson intervals;
paired comparisons with baselines use the Wilcoxon signed-rank test on photos where both produced a fix.
"""
from __future__ import annotations

import argparse
import json
import math
import os

import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from scipy import stats

RNG = np.random.default_rng(7)


def boot(x, n=4000):
    x = np.asarray(x, float)
    if len(x) == 0:
        return (float("nan"),) * 3
    m = np.median(RNG.choice(x, (n, len(x))), axis=1)
    return float(np.median(x)), float(np.percentile(m, 2.5)), float(np.percentile(m, 97.5))


def wilson(k, n, z=1.96):
    if n == 0:
        return (float("nan"),) * 3
    p = k / n; d = 1 + z * z / n; c = (p + z * z / (2 * n)) / d; h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return p, max(0, c - h), min(1, c + h)


def fmt_med(t):
    m, l, h = t
    if math.isnan(m):
        return "--"
    f = (lambda v: f"{v:.1f}") if m < 20 else (lambda v: f"{v:.0f}")
    return f"{f(m)} [{f(l)}, {f(h)}]"


def paired(rows, a, b):
    pairs = [(r[a]["errKm"], r[b]["errKm"]) for r in rows if r.get(a) and r.get(b)]
    if len(pairs) < 2:
        return None
    x, y = np.array(pairs).T
    p = float(stats.wilcoxon(x, y).pvalue) if np.any(x != y) and len(pairs) >= 6 else None
    return {"n": len(pairs), "median_with": boot(x), "median_without": boot(y), "share_better": float(np.mean(x < y)), "wilcoxon_p": p}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("results", nargs="?", default="experiments/results/benchmark.json")
    ap.add_argument("--out", default="experiments/results")
    a = ap.parse_args()
    rows = [r for r in json.load(open(a.results)) if not r.get("error")]
    n = len(rows)
    rec = [r for r in rows if r.get("recognised")]
    fixed = [r for r in rec if r.get("full")]
    S = {"photos": n, "recognised": wilson(len(rec), n), "fixed": wilson(len(fixed), n), "by_source": {}, "baselines": {}}
    groups = [("horizon", "Horizon visible"), ("edges", "Vertical edges, no horizon"), ("all", "All fixes")]
    lines = []
    for key, label in groups:
        g = fixed if key == "all" else [r for r in fixed if r["source"] == key]
        e = [r["full"]["errKm"] for r in g]
        cov = wilson(sum(r["full"]["within2"] for r in g), len(g))
        S["by_source"][key] = {"n": len(g), "median": boot(e), "p90": float(np.percentile(e, 90)) if e else None, "within2sigma": cov}
        lines.append((label, len(g), fmt_med(boot(e)), f"{np.percentile(e, 90):.0f}" if e else "--",
                      f"{100 * cov[0]:.0f}\\%" if g else "--"))
    S["baselines"]["level_vs_joint"] = paired(fixed, "full", "level")
    S["baselines"]["consensus_vs_all_edges"] = paired(fixed, "full", "noConsensus")
    S["baselines"]["auto_vs_two_edges"] = paired(fixed, "full", "twoEdges")
    lensed = [r for r in rows if r.get("f35Exif") and "recognisedNoExifLens" in r]
    if lensed:
        S["baselines"]["exif_lens"] = {"n": len(lensed), "with": wilson(sum(r["recognised"] for r in lensed), len(lensed)),
                                       "without": wilson(sum(r["recognisedNoExifLens"] for r in lensed), len(lensed))}
    no_vert = [r for r in rec if not r.get("full")]
    S["recognised_without_vertical"] = len(no_vert)

    os.makedirs(os.path.join(a.out, "figures"), exist_ok=True)
    with open(os.path.join(a.out, "benchmark_table.tex"), "w") as fh:
        fh.write("\\begin{tabular}{lrccc}\n\\toprule\nVertical reference & $n$ & Median error (km) & P90 (km) & Inside $2\\hat\\sigma$ \\\\\n\\midrule\n")
        for i, (lab, k, med, p90, cov) in enumerate(lines):
            if i == len(lines) - 1:
                fh.write("\\midrule\n")
            fh.write(f"{lab} & {k} & {med} & {p90} & {cov} \\\\\n")
        fh.write("\\bottomrule\n\\end{tabular}\n")
    json.dump(S, open(os.path.join(a.out, "benchmark_stats.json"), "w"), indent=1)

    plt.rcParams.update({"font.family": "serif", "font.size": 10, "axes.spines.top": False, "axes.spines.right": False})
    fig, axes = plt.subplots(1, 2, figsize=(6.5, 2.9))
    ax = axes[0]
    for key, col, lab in [("horizon", "#2171b5", "Horizon"), ("edges", "#d6604d", "Vertical edges")]:
        e = np.sort([r["full"]["errKm"] for r in fixed if r["source"] == key])
        if len(e):
            ax.step(np.r_[e[0], e], np.r_[0, np.arange(1, len(e) + 1) / len(e)], where="post", color=col, lw=2, label=f"{lab} (n={len(e)})")
    ax.set_xscale("log"); ax.set_xlabel("Position error (km)"); ax.set_ylabel("Share of photographs"); ax.set_ylim(0, 1.02)
    ax.legend(frameon=False, loc="lower right", fontsize=8); ax.set_title("(a) Error on real photographs", loc="left", fontsize=10)
    ax = axes[1]
    for key, col in [("horizon", "#2171b5"), ("edges", "#d6604d")]:
        g = [r for r in fixed if r["source"] == key]
        if g:
            s = [math.hypot(r["full"]["sigN"], r["full"]["sigE"]) for r in g]; e = [r["full"]["errKm"] for r in g]
            ax.scatter(s, e, s=18, color=col, alpha=0.85, edgecolor="white", linewidth=0.4)
    lim = [0.3, 3000]
    ax.plot(lim, lim, color="#999", lw=0.8, ls=":"); ax.plot(lim, [2 * v for v in lim], color="#bbb", lw=0.8, ls="--")
    ax.set_xscale("log"); ax.set_yscale("log"); ax.set_xlim(lim); ax.set_ylim(lim)
    ax.set_xlabel("Reported uncertainty (km)"); ax.set_ylabel("Actual error (km)"); ax.set_title("(b) Honesty of the reported ±", loc="left", fontsize=10)
    fig.tight_layout(); fig.savefig(os.path.join(a.out, "figures", "fig_benchmark.pdf"), bbox_inches="tight"); plt.close(fig)

    r0, f0 = S["recognised"], S["fixed"]
    print(f"{n} photos; sky recognised in {len(rec)} ({100 * r0[0]:.0f}%, 95% CI {100 * r0[1]:.0f}-{100 * r0[2]:.0f}%); "
          f"precise fix in {len(fixed)} ({100 * f0[0]:.0f}%); recognised but no vertical found: {len(no_vert)}")
    for lab, k, med, p90, cov in lines:
        print(f"  {lab:28s} n={k:3d}  median {med} km  P90 {p90} km  inside 2 sigma {cov.replace(chr(92), '')}")
    for k, v in S["baselines"].items():
        if v:
            print(f"  {k}: {json.dumps(v, default=lambda x: round(x, 3))}")


if __name__ == "__main__":
    main()
