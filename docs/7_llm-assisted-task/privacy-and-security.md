---
ready: true
sidebar_position: 10
sidebar_label: "Privacy & Security"
last_update:
  date: 2026-12-09
  author: AfriPlaybook contributors
---

# 7.8 Privacy and security

LLM-assisted pipelines create privacy exposure on both ends.

- **Inputs.** Sending real user text (which may contain PII or sensitive
  content) to a third-party API may breach consent and data-protection
  expectations. Strip or pseudonymise PII first; prefer
  open-weights/local models when handling sensitive corpora; check the
  provider's data-retention terms (does your data train their next
  model?).
:::tip[Listing 7.15 — PII redaction before API calls]
Strips emails and phone numbers from text before it leaves the community's control.

```python
import re
PII = re.compile(r"\b[\w.]+@[\w.]+\b|\b\+?\d[\d\s-]{7,}\d\b")
def redact(t): return PII.sub("[REDACTED]", t)
print(redact("Call me at +234 803 555 1234 or a@b.com"))
```
:::
- **Outputs / memorization.** LLMs can **regurgitate memorised training
  data**, including personal or copyrighted text, into your "synthetic"
  set. Run de-duplication against known sources and scan for verbatim
  leakage.

:::tip[Listing 7.16 — Verbatim-leakage scan]
Detects whether a generated item copies an n-gram span from a known source (memorization check).

```python
def leaks(text, sources, n=8):
    g = {" ".join(text.split()[i:i+n]) for i in range(len(text.split())-n+1)}
    return any(x and x in s for s in sources for x in g)
print("verbatim leak:", leaks(synth_item, source_corpus))
```
:::

- **Re-identification.** Synthetic data is not automatically anonymous;
  quasi-identifiers can re-identify individuals.

Techniques and references:

- **Differential privacy** (Abadi et al., 2016) for privacy-preserving
  generation/training where stakes are high.

- **Membership-inference risk** (Shokri et al., 2017) — a lens for
  testing whether your released data leaks who was in the source.

- Define a **sensitive-data handling policy** before generation, not
  after a leak.
