---
ready: true
sidebar_position: 13
sidebar_label: "Low-Resource Guidance"
last_update:
  date: 2026-12-09
  author: AfriPlaybook contributors
---

# 7.11 African / low-resource specific guidance (consolidated)

The hard realities, and what to do about them:

- **Uneven coverage.** Test the specific model on the specific language
  before trusting it; don't generalise from Swahili/Hausa results to
  lower-resource languages.

- **Scripts and tone.** Verify the model preserves the script and tone
  marks; corrupted diacritics silently change meaning.

- **Tokenization tax.** Budget for higher token counts; this affects
  both cost and quality. Open-weights models you can run locally may be
  cheaper *and* keep data in-community.

- **Tiny expert pools.** Spend scarce native-speaker time on the
  highest-value work (calibration, edge cases, disagreements) via active
  learning — not on labelling what the model already gets right and a
  human can confirm in seconds.

- **Connectivity and offline-first.** Design pipelines that batch and
  sync (cf. AfriAnnotate's offline-first capture) rather than assuming
  always-on API access.

- **Code-switching is normal, not noise.** Decide explicitly whether to
  generate and label code-switched data; most models will erase it
  unless instructed.

- **Sovereignty and fair pay.** Communities decide representation;
  annotators and Language Leads are paid fairly and promptly (mobile
  money / local payout via AfriFinder).

- **Benchmark protection.** Keep flagship evaluation sets (e.g.,
  AfriSenti-, AfriHate-style benchmarks) out of any LLM prompt or
  training mix to prevent contamination.
