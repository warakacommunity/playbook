---
ready: true
sidebar_position: 12
sidebar_label: "Risk Management"
last_update:
  date: 2026-12-09
  author: AfriPlaybook contributors
---

# 7.10 Risk management

| Failure mode                       | What it looks like                                                                                                                     | Mitigation                                                                                                                                                                           |
|------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| **Hallucination**                  | Confident, fluent, false content — worst in low-resource languages                                                                     | Native-speaker review; grounding in real source text; low temperature for factual tasks                                                                                              |
| **Label inconsistency**            | The same input gets different labels across runs                                                                                       | Fixed seed/version; clear schema; controlled generation; agreement checks                                                                                                            |
| **Model collapse / mode collapse** | Recursive training on synthetic output degrades quality each generation; tails (rare dialects, classes) vanish; output gets repetitive | Never recurse on pure synthetic data; re-inject real data each round; keep loops to ~1–3; stop on diversity/performance drop ([§7.4.2](./synthetic-data.md)) |
| **Bias amplification**             | Stereotypes entrenched in generated classes                                                                                            | Demographic/cultural audits; local entity lists; per-dialect generation                                                                                                              |
| **Contamination**                  | Synthetic items leak into the test set or evaluation circularity                                                                       | Strict train/test separation; never evaluate with the generating model (Ch.8)                                                                                                        |
| **Privacy leakage**                | Memorised PII/copyright in "synthetic" data                                                                                            | PII stripping; verbatim-leakage scans; DP where stakes are high                                                                                                                      |
| **Displacement**                   | Synthetic data quietly replaces community data collection                                                                              | Treat synthetic as augmentation; keep human collection central                                                                                                                       |

Run a **risk-assessment checklist** (below) before any large generation
run and again before release.

:::tip[Listing 7.18 — Bootstrapping stop rule]
Halts a self-instruct loop after a round cap or when diversity drops, guarding against model collapse.

```python
def keep_going(distinct_history, drop=0.05, max_rounds=3):
    h = distinct_history
    return len(h) < max_rounds and not (len(h) > 1 and h[-1] < h[-2]*(1-drop))
print("run another round?", keep_going(distinct_per_round))
```
:::