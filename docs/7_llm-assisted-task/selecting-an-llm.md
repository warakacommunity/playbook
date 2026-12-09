---
ready: true
sidebar_position: 5
sidebar_label: "Selecting an LLM"
last_update:
  date: 2026-12-09
  author: AfriPlaybook contributors
---

# 7.3 Selecting and configuring an LLM for African languages

The model you pick determines your error profile. Choose it on evidence,
not reputation. The following diagram summarizes how select the model to LLM syntethic data creation and assisted annotations ![criteria for model selection ](./images/model_selection_criteria.png)
:::tip[Check the model against African-language benchmarks first]
Don't trust a vendor's "supports 100+ languages" claim. Before
committing, look up how the model actually scores on *your* language
on a community leaderboard:

- **AfroBench** — large-scale LLM leaderboard across 64 African
  languages and many tasks; the maintained leaderboard is the quickest
  reality check. ([leaderboard](https://mcgill-nlp.github.io/AfroBench/)
  · [repo](https://github.com/McGill-NLP/AfroBench))

- **IrokoBench** — human-translated reasoning/NLI/QA benchmark for 16–17
  African languages ([paper,
  arXiv:2406.03368](https://arxiv.org/abs/2406.03368)).

- **AfriBench eval suite** (The African Research Collective) — runnable
  evaluation built on EleutherAI's `lm``-evaluation-harness`
  ([repo](https://github.com/The-African-Research-Collective/afrobench-eval-suite)).

- Task-specific anchors: **AfriSenti** (sentiment, 14 langs),
  **MasakhaNER** (NER, 10–20 langs), **FLORES-200** and **Belebele**
  (broad multilingual coverage).
:::

> A consistent finding across these: there is a **sharp performance
> cliff** on low-resource African languages, and **proprietary models
> currently tend to outscore open models** on them — a trade-off
> discussed in [§7.3.3](#733-reproducibility-open-vs-proprietary-and-configuration-hygiene).

## 7.3.1 Selection criteria

| Criterion                   | What to check                                                                                                                           | Why it matters in low-resource settings                                                                                       |
|-----------------------------|-----------------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------|
| **Language coverage**       | Does published evidence (model card, benchmarks like AfriSenti, MasakhaNER, FLORES/NLLB) show real competence in the specific language. | Coverage is wildly uneven. "Supports Swahili" rarely means "supports Tigrinya, Luganda, or Wolof."                            |
| **Script and orthography**  | Does it handle African script (Ge'ez, Ajami, N'Ko, Tifinagh, Latin-with-diacritics) and tone marks correctly?                           | Many models silently corrupt diacritics and tone, changing meaning.                                                           |
| **Tokenization efficiency** | How many tokens does a typical sentence in the specific language consume vs. English?                                                   | African languages are often heavily fragmented, inflating cost and degrading quality. Budget and quality both suffer.         |
| **Bias profile**            | Known cultural/geographic biases; defaults toward Western entities, names, framing and contexts.                                        | Determines how much human effort is needed to fix or adjust outputs to match local cultural, linguistic, or regional context. |
| **Access and cost**         | API price per token, rate limits, offline/open-weights availability, data-retention terms.                                              | Determines feasibility under a small budget and whether data leaves the community's control.                                  |
| **Reproducibility**         | whether results can be made repeatable by fixing randomness, using the same model version, and saving all prompts.                      | Closed models can change underneath you, silently breaking your pipeline.                                                     |

:::tip[Listing 7.2 — Measuring the tokenization tax]
Compares tokens used for a sentence in the target language vs. its English equivalent.

```python
from transformers import AutoTokenizer
tok = AutoTokenizer.from_pretrained("google/gemma-2-2b-it")
xx = len(tok("Ina son wannan abincin sosai.").input_ids)
en = len(tok("I really like this food.").input_ids)
print(f"tokenization tax = {xx/en:.2f}x English")
```
:::
:::danger[Fluency illusion]
It is recommended to run a small blind native-speaker test before
scaling up. Assign 2–3 native speakers to rate 30–50 generated samples
for grammatical correctness, naturalness of expression, and semantic
adequacy, without informing them that the text is model-generated. If
they identify a substantial portion as unnatural or incorrect, the
model is not suitable for large-scale generation in that language,
regardless of its performance in English.
:::

## 7.3.2 Prompting strategies

- **Zero-shot** — cheapest; acceptable for simple, well-covered
  tasks/languages. Expect higher error rates in low-resource languages.

- **Few-shot** — include 3–8 **human-written, native-speaker-verified**
  examples in the prompt. This is the single highest-leverage technique
  for low-resource generation: it anchors orthography, dialect,
  register, and label conventions.

- **Chain-of-thought** — only where reasoning genuinely helps (e.g.,
  multi-step classification). It increases cost and can produce
  confident, wrong rationales in weak languages.

- **Language anchoring** — explicitly specify the dialect/region,
  script, and tone convention ("Nigerian Pidgin, not Ghanaian; Latin
  script; informal register"). Models default to the highest-resource
  variety otherwise.

:::tip
Your few-shot exemplars are *data*. Version them, store them with the
dataset, and have a Language Lead sign off on them. Bad exemplars
silently poison everything generated downstream.
:::

## 7.3.3 Reproducibility, open vs. proprietary, and configuration hygiene

**Open-source vs. proprietary models — a real trade-off.** Decide this
deliberately, because it shapes cost, control, and reproducibility:

|                                | Proprietary (API) models                                                                   | Open-weights models                                                                       |
|--------------------------------|--------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------|
| **African-language quality**   | higher performance on AfroBench, IrokoBench benchmarks                                     | Often lower, but improving and sometimes competitive with strong multilingual open models |
| **Reproducibility**            | Weak — the model can change silently behind the same name; pin a dated snapshot if offered | Strong — you can freeze the exact weights forever                                         |
| **Cost at scale**              | Per-token fees add up fast (worse with the tokenization tax)                               | One-time/compute cost; can be cheaper at volume                                           |
| **Data control / sovereignty** | Your prompts leave the community; check data-retention terms                               | Data stays on your machine — important for sensitive corpora                              |
| **Connectivity**               | Needs reliable internet                                                                    | Can run offline / on-prem                                                                 |

For sensitive data, sovereignty, reproducibility, or tight budgets,
prefer **open-weights models you can run and freeze locally**. Where raw
quality on your language is the bottleneck and the data is not
sensitive, a proprietary model may be worth the cost — but log a fixed
snapshot and re-verify when it changes.

**Configuration hygiene — log everything needed to reproduce a run:**

- Model name **and version/snapshot date** (closed models drift; open
  weights pin to a commit/hash).

- The exact prompt template and all few-shot exemplars.

- **All generation hyperparameters:** `temperature`, `top_p`/`top_k`,
  `max_tokens`, `frequency`/`presence` penalties, `stop` sequences, and
  `seed` where available. Record them per run, not "the defaults."

- For open models also log: quantisation, decoding settings, and
  inference framework + version.

- Date, operator, and software version.

Use **lower temperature** (e.g., 0.0–0.4) for label-faithful or factual
generation, and **higher temperature** only when you deliberately want
lexical diversity — then validate that the added diversity didn't become
noise.
