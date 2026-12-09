---
ready: true
sidebar_position: 9
sidebar_label: "Bias & Fairness"
last_update:
  date: 2026-12-09
  author: AfriPlaybook contributors
---

# 7.7 Bias, fairness, and cultural representation

Synthetic data does not remove bias — it can **amplify and homogenise**
it, because every item passes through one model's worldview.

Risks to watch for, especially in African NLP:

- **Bias amplification.** Generating more of a class can entrench
  whatever stereotype the model associates with it (e.g., which groups
  get associated with which sentiments or slurs).

- **Cultural misrepresentation.** Western default names, foods, places,
  religions, holidays, and social framings appear where local ones
  should. Generated "African" content is often a stereotype of African
  content.

- **Dialect and register flattening.** Models collapse rich variation
  (Nigerian vs. Ghanaian Pidgin; urban vs. rural registers; Sheng and
  other code-switched varieties) into one "standard" form, erasing the
  diversity that motivates the work.

- **Tone and orthography errors** that systematically disadvantage
  certain languages.

Mitigations:

- Curate **local entity, name, and topic lists**; inject them into
  prompts and templates.

- Audit generated data for demographic and cultural skew with native
  speakers, not just metrics.

- Preserve dialect on purpose: generate per-variety, label the variety,
  and let Language Leads validate each.

- Filter harmful content with native-speaker review — automated filters
  miss culturally specific slurs and miss-flag reclaimed terms
  (coordinate with the hate-speech guidance in **Chapter 11**).

- Document known biases in the dataset's datasheet (§7.9).
