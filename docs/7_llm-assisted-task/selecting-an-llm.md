---
ready: true
title: Selecting and configuring an LLM
sidebar_label: Selecting an LLM
last_update:
  date: 2026-12-10
  author: Kedir Yassin Hussen
---

# Selecting and configuring an LLM

The model you pick sets your error profile, so choose it on evidence, not reputation.

:::tip[Check the model on African-language benchmarks first]

Do not trust a vendor's claim that a model supports a hundred languages. Before you commit, look up how it scores on your language:

- **AfroBench** covers 64 African languages and 15 tasks ([Ojo et al., 2025](../references.md#afrobench)).
- **IrokoBench** has human-translated inference, maths and knowledge questions for 17 African languages ([Adelani et al., 2024](../references.md#irokobench-2024)).
- **Belebele** and **FLORES-200** give broad coverage of reading comprehension and translation ([Bandarkar et al., 2024](../references.md#belebele-2024); [NLLB Team, 2022](../references.md#nllb-2022)).
- Task benchmarks such as **AfriSenti** for sentiment and **MasakhaNER** for named entities show how a model does on the task you plan to run ([Muhammad et al., 2023a](../references.md#muhammad-2023); [Adelani et al., 2021](../references.md#adelani-2021)).

:::

These benchmarks show a large gap between African languages and high-resource languages. IrokoBench also found that open models score well below proprietary ones ([Adelani et al., 2024](../references.md#irokobench-2024)). A score on a benchmark is not a score on your data, so confirm with native speakers, as described below.

## Selection criteria

| Criterion | What to check | Why it matters for African languages |
|---|---|---|
| **Language coverage** | Published evidence of real competence in your specific language and dialect, from benchmarks or a model card | Coverage is uneven. Support for Swahili does not mean support for Luganda or Wolof. |
| **Script and orthography** | Whether it handles your script (Latin with diacritics, Ge'ez, Ajami, N'Ko, Tifinagh) and tone marks | Models can silently corrupt diacritics and tone, which changes meaning. |
| **Tokenization efficiency** | How many tokens a sentence uses compared with English | Many African languages are split into more tokens, which raises cost ([Ahia et al., 2023](../references.md#ahia-2023)). |
| **Bias profile** | Defaults toward Western names, places, religions and framings | It decides how much human effort is needed to localise the output. |
| **Access and cost** | Price per token, rate limits, open weights, data-retention terms | It decides what is feasible on a small budget, and whether data leaves the community's control. |
| **Reproducibility** | Whether you can pin a version and repeat a run | Hosted models can change behaviour under the same name ([Chen et al., 2024](../references.md#chen-2024)). |

Measure the tokenization cost for your own language and model. The function below takes the tokenizer name and one sentence in each language that mean the same thing:

```python title="tokenization_tax.py"
from transformers import AutoTokenizer   # pip install transformers

def tokenization_tax(tokenizer_name: str, text_xx: str, text_en: str) -> float:
    """How many times more tokens the same idea needs in your language."""
    tok = AutoTokenizer.from_pretrained(tokenizer_name)
    n_xx = len(tok(text_xx).input_ids)
    n_en = len(tok(text_en).input_ids)
    return n_xx / n_en

if __name__ == "__main__":
    # Replace the tokenizer with the one used by the model you are considering.
    tax = tokenization_tax(
        "xlm-roberta-base",
        "Ina son wannan abincin sosai.",   # Hausa
        "I really like this food.",
    )
    print(f"tokenization tax: {tax:.2f}x English")
```

Use a longer, representative sample than one sentence before you budget, since the ratio varies from text to text.

:::danger[Fluency is not correctness]

Before you scale up, run a blind test with native speakers. Ask them to rate a sample of generated items for grammar, naturalness and meaning, without telling them a model wrote the text. Agree the sample size and the pass mark with your language lead before you see the results, and record both. If many items are rated unnatural or wrong, the model is not suitable for large-scale generation in that language, whatever it scores in English.

:::

## Prompting strategies

- **Zero-shot** costs least and can be enough for simple tasks in well-covered languages. Expect more errors in low-resource languages.
- **Few-shot** adds examples written or checked by native speakers to the prompt. In an evaluation of low-resource languages, the gap to real data was largest when the prompt had no target-language examples ([Anikina et al., 2025](../references.md#llm-datagen-2025)). Use enough examples to show every label, dialect and register you need, then test whether adding more helps.
- **Chain-of-thought** asks the model to reason step by step. Use it only where reasoning helps, for example multi-step classification. It costs more and can produce confident, wrong explanations in languages the model knows poorly.
- **Language anchoring** states the dialect, script and tone outright, for example "Nigerian Pidgin, not Ghanaian; Latin script; informal register". Without it, models default to the best-covered variety.

:::tip

Your few-shot examples are data. Version them, store them with the dataset, and have a language lead sign them off. A bad example quietly poisons everything generated from it.

:::

## Open or proprietary, and keeping runs reproducible

The choice shapes cost, control and reproducibility. Decide it on purpose.

| | Proprietary (API) models | Open-weights models |
|---|---|---|
| **Quality on African languages** | Higher on the benchmarks above | Often lower, but improving |
| **Reproducibility** | Weaker, because the model can change behind the same name. Pin a dated snapshot if one is offered. | Stronger, because you can freeze the exact weights |
| **Cost at scale** | Per-token fees add up, more so with a higher tokenization cost | Mostly compute, which can be cheaper at volume |
| **Data control** | Your prompts leave your infrastructure. Check the provider's retention terms. | Data stays on your machine |
| **Connectivity** | Needs a reliable connection | Can run offline |

For sensitive data, tight budgets or strict reproducibility, prefer an open-weights model that you run and freeze yourself. If quality in your language is the bottleneck and the text is not sensitive, a proprietary model may be worth the cost, as long as you log the exact version and check again when it changes. Before sending any community text to a hosted provider, check consent and agreements as described in [Legal, consent and community IP](../legal-consent/index.md).

**Log what you need to repeat a run:**

- the model name and the version or snapshot date, or the weights hash for an open model
- the exact prompt template and every few-shot example
- every generation setting you changed from the default, such as temperature, `top_p`, maximum tokens, stop sequences and seed where available
- for an open model, also the quantisation and the inference software and version
- the date and who ran it

Use a low temperature when the output must stay faithful to a label or a fact. Raise it only when you want variety, and then check that the extra variety is not just noise. The [Documentation](../6_documentation/documentation.md) chapter says where to store this record.
