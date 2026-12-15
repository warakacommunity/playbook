---
ready: true
title: Speech Emotion Recognition
last_update:
  date: 2026-11-26
  author: Shamsuddeen Hassan Muhammad
---

# Speech Emotion Recognition

Speech emotion recognition (SER) reads emotion from how something is said rather than what is said, from pitch, energy, and rhythm. It is one of the most subjective and culturally variable tasks in the playbook, and dedicated African speech-emotion data is still scarce, which makes how you design the annotation more important than the size of the dataset.

This page is the practical guide to building SER data and models where the community's own understanding of emotional expression is load-bearing on the corpus. For the shared recording and consent groundwork see the [Speech overview](../sections/speech.md); for text-side emotion detection see the [emotion analysis](../11_text-classification/emotion-analysis.md) chapter under text classification.

:::tip[Key points]

- An SER corpus records how listeners from a community hear emotion, so recruit annotators from that community.
- Build the emotion taxonomy with the community; Western category sets can miss emotions that matter locally.
- Keep every annotator's label: disagreement is signal, not noise.
- Use speaker-independent splits and report balanced accuracy or macro F1, per emotion and per subgroup.
- Tag every clip as acted or natural, and record the speaker profile with consent, so each can be scored separately.
- Protect annotators from distress, and never deploy SER as automatic escalation without human review.

:::

![Speech emotion labelled as categories or along continuous dimensions, with disagreement kept as signal](images/ser-approaches.svg)

## What SER is really doing, and why it is culturally load-bearing

Unlike ASR or diarization, SER is not extracting an objective property of the audio; it is asking human listeners a question about their subjective interpretation of vocal cues. That means the corpus does not represent "the true emotion in the audio"; it represents "how listeners from this community hear this audio." That framing has three consequences that shape every downstream decision.

- **The right corpus for the deployment target is a corpus labelled by listeners from that community.** A model trained on Yorùbá emotion labelled by American undergraduates will silently misclassify Yorùbá speakers in deployment, because the labels do not reflect how Yorùbá speakers themselves hear their own vocal cues. Recruit annotators from the specific community whose language and culture the deployment target serves.
- **Emotion categories are cultural constructs.** The six-class Ekman set (anger, joy, sadness, fear, disgust, surprise) is a Western psychological-tradition taxonomy, widely used because it exists, but it under-serves the range of emotional expression many African-language communities distinguish. Respect, shame, obligation, and modes of anger that are distinct in some communities collapse into single Western categories. Build the taxonomy with the community, not from a paper.
- **Disagreement is not noise.** In a task that measures subjective interpretation, two listeners hearing the same clip as "anger" and "disgust" respectively is a fact about how the audio sounds, not an annotation error. The corpus should preserve the disagreement rather than force a single label.

## What the data looks like

SER data is audio clips labelled with an emotion. The label is either a category, such as anger, joy or sadness, or a position on continuous dimensions, such as how positive and how aroused the speaker sounds.

African speech-emotion corpora are scarce, so most work starts from scratch or borrows from text-emotion efforts. The BRIGHTER dataset behind SemEval-2025's emotion task covers emotion in text across more than a dozen African languages. It is a useful reference for taxonomy and culture, even though it is text rather than speech ([Muhammad et al., 2025b](../references.md#brighter-2025)).

The deeper difficulty is that emotional expression is cultural. The vocal cues that read as anger or as respect vary across communities, and an emotion taxonomy built for English speakers may not fit how a given African language and culture expresses feeling. Decide the taxonomy with the community, not for it.

Dedicated African speech-emotion corpora do exist, but they are few and small. The Amharic Speech Emotion Dataset (ASED), for example, has 2,474 short clips from 65 native speakers across four dialects, labelled with five classes (neutral, fear, happy, sad, angry). Eight judges, two per dialect, confirmed the labels with high agreement ([Retta et al., 2022](../references.md#retta-2022)). A corpus like ASED is a useful starting point and benchmark for a related language, but it reflects one language, one taxonomy and one collection set-up, so check that its classes and recording conditions match your deployment before reusing it.

Conversation is a second design. The Akan Cinematic Emotions corpus (AkaCE) labels 6,162 utterances from 385 dialogues in 21 Akan films with seven emotions (sadness, fear, anger, surprise, disgust, happy and neutral). Each utterance keeps its audio, video and transcript, and the corpus adds word-level prosodic prominence labels, which matter in a tone language ([Sasu et al., 2025](../references.md#sasu-2025)). Two lessons carry over to new corpora. A label can depend on the earlier turns and on who is speaking to whom, so keep the dialogue ID, the turn order and the speaker ID with every clip. Film dialogue is performed, so treat it as acted speech when you split and evaluate (see [Data collection](#data-collection)).

Because disagreement is meaningful here, the data format should keep every annotator's label rather than collapsing to one. Storing the full set, with a majority only as a convenience field, lets later work train against the distribution:

```json
{
  "audio_filepath": "clips/yor_emo_014.wav",
  "language": "yor",
  "duration": 2.7,
  "speaker_id": "spk_031",
  "speaker_profile": {
    "age_band": "35-44",
    "gender": "female",
    "language_varieties": ["yor_oyo"]
  },
  "speaker_profile_release_consent": "speaker-profile-v1",
  "contributors": [["spk_031", "consent-v2"]],
  "speech_type": "conversation",
  "elicitation_style": "naturalistic",
  "source": "found",
  "labels": [
    {"annotator": "ann_01", "emotion": "Anger"},
    {"annotator": "ann_02", "emotion": "Disgust"},
    {"annotator": "ann_03", "emotion": "Anger"}
  ],
  "majority": "Anger"
}
```

The two-out-of-three split here is not noise to be cleaned away: it records that the clip genuinely sounds angry to most listeners and disgusted to one, which is exactly the kind of variation the next section treats as signal.

The speaker fields are what make the per-gender, per-age and per-dialect results in [Evaluation](#evaluation) possible. Collect them only with consent, and allow `prefer_not_to_say`. Follow the same rules as the [ASR manifest](../asr/index.md#what-the-data-looks-like): include `speaker_profile` only with its named release consent, and list every contributor's code and consent text version in `contributors`. `speech_type`, `elicitation_style` and `source` use the same controlled lists as the [ASR manifest](../asr/index.md#tag-every-clip-with-its-speech-type). For SER, `elicitation_style` must also say whether the emotion was acted or natural (for example `acted_prompt` or `naturalistic`), because the two behave differently.

**Continuous-dimension SER** is the main alternative to categorical labels. Instead of picking one of five emotions, listeners rate each clip on a numeric scale (for example 1–5) for valence (negative to positive) and arousal (calm to activated), sometimes adding dominance (submissive to in control). The dimensional approach avoids the taxonomy-fitting problem, at the cost of being harder to explain to non-expert users and harder to act on downstream. Where the deployment target needs a discrete category (a customer-service triage tool), stick with categorical; where the target is finer-grained analysis (health monitoring, research on emotional response), dimensional is often more honest.

## Data collection

Recording SER data has to satisfy two conflicting demands. The audio must be authentic enough to carry recognisable emotional signal, but constrained enough to be evaluable. A corpus of found-in-the-wild emotional audio is impossible to annotate systematically. Two collection methods dominate.

- **Acted emotion recording.** Speakers are asked to produce a set of prompts each with a specific target emotion ("read this sentence as if you were angry"). Simple to organise, easy to annotate, but produces stylised performances that generalise poorly to spontaneous speech. Reference for prototype work; not sufficient for production.
- **Naturalistic emotion sampling.** Extract emotional segments from existing recordings (radio talk shows, community meetings, focus groups, health-worker debriefs) and annotate. More expensive per hour of usable data (much of a source recording is emotionally neutral or ambiguous), but produces audio that reflects real user input.

The pragmatic hybrid is to build an initial corpus from acted recordings for coverage of rare emotions, then expand with naturalistic sampling from real deployment-adjacent audio. Match the naturalistic collection to the deployment surface: SER for call-centre customer-service triage needs call-centre-audio training, not radio-talk-show training.

**Keep acted and natural speech apart in the data.** Acted emotion is usually stronger and clearer than natural emotion, so a model scored on acted clips looks better than it will be on real users. Tag every clip as acted or natural at collection time (see the record above). Report results for each separately, and do not let the test set be mostly acted when the deployment hears natural speech. The same logic is set out for read and spontaneous speech in [ASR · Read vs spontaneous speech](../asr/index.md#read-vs-spontaneous).

**Consent for emotional audio needs extra care.** A speaker who consented to have their voice recorded may not have consented to having their emotional state characterised and labelled by strangers. Extend the consent conversation to cover the specific emotion-labelling use case, including that annotators from outside the speaker's community may be labelling their voice.

## Annotation: disagreement is part of the signal

Because emotion is subjective, SER is the clearest case for the perspectivist approach from [Annotation Design](../3_annotation-design/workflow-adjudication.md). Several annotators from the relevant community should label each clip, and when they disagree, that disagreement often reflects genuine variation in how people hear emotion rather than error ([Plank, 2022](../references.md#plank-2022)). Recruit annotators across the dialects and backgrounds of the speaker community, record their context where consented, and consider preserving the spread of labels rather than collapsing it to a single emotion.

The task is deliberately simple: one emotion per listener. Several annotators each give one label per clip, so the spread of opinion is kept across their submissions rather than inside one.

**Task specification: speech emotion (one label per listener)**

| Setting | Value |
|---|---|
| Annotator sees | The audio clip and the question "Which emotion best fits how this is said?" |
| Annotator gives | One emotion: Anger, Joy, Sadness, Fear, Neutral, or Other, not listed |
| Choice | Exactly one; required |
| Shortcuts | 1 = Anger, 2 = Joy, 3 = Sadness, 4 = Fear, 5 = Neutral, 9 = Other, not listed |
| Notes | Several annotators label each clip independently; keep every label. |

The `Other, not listed` choice is a safety valve while the taxonomy is still being settled with the community. A cluster of clips landing there is a sign that the label set is missing an emotion that matters in this language.

**Annotator wellbeing during SER labelling.** Repeated listening to emotionally intense audio (distress, grief, fear, anger) is distress-adjacent labour, a harm well documented for content moderation ([Roberts, 2019](https://search.worldcat.org/oclc/1103320164)). Do not skip safeguards because SER looks less harmful than hate-speech labelling: apply those in [Protect annotators from harmful content](../3_annotation-design/annotation-task-design.md#protect-annotators-from-harmful-content).

**Five annotation conventions to fix in writing:**

- **What counts as "neutral"?** The default background category. Fix a working definition so annotators don't drift: is "neutral" the absence of strong emotion, or a specific calm register? Both are defensible; document which.
- **How to handle mixed emotions?** A clip that reads as both sad and angry: one label, both labels, "Other, not listed"? Decide the policy.
- **Speaker-vs-content emotion.** A clip where a calm speaker relates a distressing event: is the emotion the speaker's calm delivery, or the content's distress? Almost always the speaker's delivery, but document explicitly.
- **When the words and the voice disagree.** A cheerful tone on a complaint, or a calm voice telling a sad story. Label the emotion in the voice, and add a separate yes/no field for whether the words point to a different emotion. Do not let the transcript decide the label. These mismatches are where irony, teasing and humour sit, so they are worth keeping visible (see [Computational Humour](../computational-humour/index.md#why-hard)).
- **Cultural markers of respect and deference.** Many African-language cultures have distinct vocal markers for respect toward elders or authority that Western taxonomies fold into "neutral" or "fear." Include these as separate categories where the community recognises them.

## Quality assurance

Because there is no objective "right answer" in SER, quality assurance is about checking that annotators are applying the guidelines consistently and that the data supports a fair evaluation, not about forcing agreement.

- **Gold and repeat clips.** Seed each batch with a small set of clips whose labels the team has already discussed, plus a few clips the same annotator sees twice. An annotator who disagrees with themselves on repeats is tired or guessing; one who departs from the gold set on clear cases needs recalibration. Disagreement on genuinely ambiguous clips is expected and should not be penalised.
- **Agreement per class, not just overall.** Compute inter-annotator agreement (Krippendorff's alpha or Fleiss' kappa) per batch and per emotion, for example with the [Data Quality](../4_data-quality/index.md) script. Low agreement concentrated in one or two classes usually points to an unclear definition (often "neutral" or the boundary between anger and disgust) rather than poor annotators.
- **Track the "Other, not listed" rate.** A rising share of clips in the safety-valve category is a taxonomy signal to bring back to the community, not an annotation failure.
- **Audio checks at ingest.** Reject or flag clips that are clipped, mostly silent, or dominated by background noise or a second speaker, using the checks and thresholds in [Audio quality control](../asr/audio-quality-control.md). Emotion labels on audio where the target speaker is barely audible are unreliable however carefully they are assigned.
- **Split by speaker and by recording.** Put every speaker's clips, and every clip cut from the same recording, in only one of train, validation or test. SER models pick up speaker identity easily, and a model tested on voices it has already heard will report scores well above what it achieves on new users. For acted corpora, also keep the same prompt sentence out of both train and test where possible, so the model cannot match on wording.
- **Balance and coverage report.** Before release, tabulate clips per emotion, per speaker gender and age band, and per dialect. The gaps in this table are the subgroups the evaluation below needs to report separately.

## Evaluation

SER is evaluated with accuracy and [F1](https://scikit-learn.org/stable/modules/generated/sklearn.metrics.f1_score.html), but because emotion datasets are usually imbalanced, with neutral clips far outnumbering strong emotions, report unweighted ([balanced](https://scikit-learn.org/stable/modules/model_evaluation.html#balanced-accuracy-score)) accuracy alongside weighted accuracy so that good performance on the common classes cannot hide poor performance on the rare ones. Where the data preserves multiple annotators, evaluating against the distribution of human labels is more honest than forcing a single answer.

The gap between the two accuracy figures is what reveals a model coasting on the majority class:

```python
from sklearn.metrics import accuracy_score, balanced_accuracy_score, f1_score

y_true = ["Neutral", "Neutral", "Anger", "Joy", "Neutral", "Sadness"]
y_pred = ["Neutral", "Neutral", "Neutral", "Joy", "Neutral", "Neutral"]

# Weighted: rewards getting the common 'Neutral' class right.
print(f"weighted accuracy:   {accuracy_score(y_true, y_pred):.3f}")
# Unweighted: averages per-class, so failing rare emotions shows up.
print(f"balanced accuracy:   {balanced_accuracy_score(y_true, y_pred):.3f}")
print(f"macro F1:            {f1_score(y_true, y_pred, average='macro'):.3f}")
```

Here plain accuracy is 0.667, while balanced accuracy drops to 0.500 and macro F1 to about 0.44, because the model labels almost everything neutral and misses two of the three rarer emotions. Reporting the unweighted number alongside the weighted one keeps that failure visible, which matters most for the strong but rare emotions a useful SER system actually needs to catch.

**Beyond aggregate metrics.** Aggregate F1 hides where a model fails; SER is unusually susceptible because emotion recognition performance varies steeply across subgroups.

- **Per-emotion F1.** Report every class separately with class support. A model whose macro F1 is acceptable but whose "Fear" F1 is 0.15 has a class-specific problem the aggregate hides.
- **Per-speaker-demographic F1.** Split by speaker gender and age band. Emotion-recognition models tend to perform worse on the voices that are under-represented in their training data, which in many corpora means female, younger, or older speakers. Report these splits and address imbalance in the training set.
- **Per-dialect F1.** Kiswahili emotion labelled by Tanzanian annotators may not transfer to Kenyan-coastal Kiswahili speakers. Report separately if the deployment covers multiple varieties.
- **Distribution match.** When the corpus preserves per-annotator labels, evaluate the model's predicted probability distribution against the distribution of human labels (KL divergence or JSD), not just against the majority label. A model that always predicts the majority label matches accuracy but fails the perspective-preservation the corpus was built for.

## Deployment realities

- **Very high false-positive costs.** SER deployed as an automated content moderator ("this call sounds angry, escalate") produces false positives that harm the users it flags. A calm speaker discussing an angry topic gets flagged; a customer's frustrated tone gets escalated to a supervisor. Deployment must include human review of borderline cases and an appeal process; automated SER-based escalation is not a responsible default.
- **Health-adjacent deployment needs medical-grade rigor.** SER for depression screening, PTSD monitoring, or clinical mental-health triage is subject to jurisdiction-specific medical-device regulation and clinical-validation requirements. The [legal, consent, and community IP](../legal-consent/index.md) chapter is the framework starting point; jurisdiction-specific medical-data compliance layers on top.
- **Cultural drift over time.** Emotion norms shift generationally. A corpus labelled in 2020 by then-current annotators may not reflect how 2028 speakers hear the same clips. SER models degrade in this way silently, so track deployment performance against re-collected human labels on a cadence.
- **On-device SER is unusual.** Most deployment surfaces call SER server-side because the models benefit from larger context and richer feature extraction. On-device SER is possible for constrained use cases (voice-assistant tone adaptation) but rarely the deployment path.

## What breaks: common failure modes

- **Out-of-community annotators produce a corpus that fits nobody.** Model trained on the corpus performs poorly on the community's own users. Fix: recruit annotators from the specific community.
- **Ekman-taxonomy corpus that misses culturally distinct emotions.** Cluster of "Other, not listed" flags in the corpus reveals categories the community distinguishes that the taxonomy didn't include. Fix: iterate the taxonomy with the community as annotation surfaces its limits.
- **Aggregate accuracy hiding rare-emotion collapse.** A model can report, for example, 80% weighted accuracy while its balanced accuracy is 45%, because it is right on the frequent neutral class and wrong on the rare ones. Fix: balanced accuracy or macro F1 as the headline metric.
- **Gender and age imbalance in training data.** A model trained mostly on male speakers can score noticeably lower F1 on female voices, and the aggregate hides it. Fix: track and enforce demographic balance in the training set; report per-demographic F1.
- **Cultural marker collapsed into a Western category.** A distinct respectful-address register the community recognises gets labelled as "neutral" by out-of-community annotators. Fix: distinct category in the taxonomy from the start.
- **Annotator distress accumulating silently.** Repeated exposure to emotionally intense audio produces stress in annotators nobody is tracking. Fix: the same safeguards as any harmful-content annotation; see [Protect annotators from harmful content](../3_annotation-design/annotation-task-design.md#protect-annotators-from-harmful-content).
- **Acted test set, natural users.** The model scores well on acted clips and poorly on real calls. Cause: acted and natural clips were mixed without a tag, and the test set was mostly acted. Fix: tag every clip at collection time and report each type separately.
- **No speaker fields, no subgroup results.** The team wants per-gender or per-dialect F1 but the records never stored them. Fix: collect the speaker profile with consent at recording time, as in the record above.
- **Deployed as automated escalation without human review.** SER flags "angry" call, system auto-escalates; user experiences the flag as accusatory. Fix: SER-based automated action needs human-in-the-loop review, appeal process, and disaggregated false-positive tracking.
