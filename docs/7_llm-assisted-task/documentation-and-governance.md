---
ready: true
sidebar_position: 11
sidebar_label: "Documentation & Governance"
last_update:
  date: 2026-12-09
  author: AfriPlaybook contributors
---

# 7.9 Documentation, disclosure, and governance

Documentation is what makes synthetic data *trustworthy* rather than
merely *available*.

- **Datasheet for the dataset** ([Gebru et al.](https://arxiv.org/abs/1803.09010)) — with a **synthetic-data supplement**   
stating: which portion is synthetic vs. human; the generating model(s) and versions; prompt templates and exemplars; sampling parameters; validation results (including task-based); known biases and limitations; and the real/synthetic ratio.

- **Model / prompt cards** — document the generator and prompts the way
  you would document a model (Mitchell et al.).

- **Provenance per item** — carried through to release (see the per-item
  schema in §7.5.3).

- **Disclosure on release** — label synthetic and machine-assisted
  content clearly. This aligns with the transparency direction of the
  **EU AI Act** and the accountability emphasis of the **OECD AI
  Principles**.

:::tip[Listing 7.17 — Generating a disclosure statement]
Produces the release-time label of synthetic content and the real-to-synthetic ratio.

```python
def disclosure(n_synth, n_total, model, ratio):
    return (f"{n_synth}/{n_total} items are LLM-generated ({model}); "
            f"real:synthetic ratio {ratio}; synthetic content labelled per item.")
print(disclosure(420, 1000, "gemma-2-2b-it", "1.4:1"))
```
:::

**Governance alignment.** Structure your governance section against
recognised frameworks so the dataset is auditable and portable across
institutions:

- **NIST AI RMF 1.0** — lifecycle risk, data quality, and traceability.

- **OECD AI Principles** — transparency, robustness, accountability.

- **ISO/IEC 23894** — AI risk-management process structure.

- **EU AI Act** — synthetic-content disclosure and high-risk
  obligations.

Coordinate release mechanics, licensing, and ownership with **Chapter 6
(Documentation, Data Release, and Governance)** and lifecycle/versioning
with **Chapter 9**.
