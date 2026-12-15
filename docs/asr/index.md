---
title: Automatic Speech Recognition (ASR)
ready: true
last_update:
  date: 2026-12-10
  author: Shamsuddeen Hassan Muhammad
---

# Automatic Speech Recognition (ASR)

Automatic speech recognition (ASR) converts spoken audio into equivalent text. It is the most researched speech task for African languages compared with other speech processing tasks and the gateway to other NLP tasks, because transcription is the bridge from a recording to something a machine can read.

This page provides information on: 

- what ASR data looks like;
- choosing and partitioning read and spontaneous speech;
- the recording and transcription pipeline;
- the language features that shape recording decisions;
- quality assurance, evaluation and deployment.

Before building an ASR corpus, check what already exists with [Before You Start](../before-you-start/index.md). That chapter helps you decide whether to reuse, extend or build; this page shows how to carry out the path you choose. The shared recording, consent and transcription groundwork is in the [Speech overview](../sections/speech.md), and the general pipeline is in the Foundations chapters.

:::tip[Key points]

- Write the transcription conventions (script, tone marks, code-switching, disfluencies) down before anyone transcribes.
- Keep the original recording at a high sample rate and derive 16 kHz training copies from it.
- Split train, dev and test by speaker.
- Decide the mix of read and spontaneous speech from where the model will be used, tag every clip with its speech type, and test each type separately.
- Report character error rate (CER) next to word error rate (WER), and break both down by speaker group, dialect, speech type and condition.
- Match the recording conditions to where the model will be used.

:::

![The ASR data concept: audio to faithful transcription to model, evaluated with WER and CER](images/asr-pipeline.svg)

## What the data looks like

ASR learns from audio paired with accurate transcripts. The kind of audio matters:

- **Read speech**: people read prepared sentences aloud. It is quick to collect and cheap to transcribe, because the prompt is already the transcript, and it is cleanest when recorded in a quiet room. But people read differently from how they talk, so it does not match everyday speech.
- **Spontaneous speech**: people speak in their own words, for example answering a question, describing a picture, being interviewed or talking with each other. It is realistic but harder to record and to transcribe.

The choice between them, and how to keep them apart in the data, is covered in [Read vs spontaneous speech](#read-vs-spontaneous).

African ASR now has both. A recent surge in purpose-built corpora is the main reason the task has moved fastest:

| Corpus | What it covers | Speech type |
|---|---|---|
| African Next Voices | Roughly 18,000 hours of everyday speech in 24 languages across 7 countries: Kenya, Tanzania, Ethiopia, Rwanda, Nigeria, Mali and South Africa ([Lanfrica Labs, 2026](../references.md#lanfrica-anv-2026)). The first release covered about 9,000 hours in 18 languages ([African Next Voices, 2025](../references.md#african-next-voices)) | Read and spontaneous; spontaneous is at least 71% of every language |
| AfriVoices-KE | About 3,000 hours in five Kenyan languages (Dholuo, Kikuyu, Kalenjin, Maasai and Somali) from nearly 4,800 speakers ([Wanzare et al., 2026](../references.md#afrivoices-ke-2026)) | About 22% read, 78% spontaneous (text- and image-prompted monologues) |
| NaijaVoices | 1,800 hours of Igbo, Hausa and Yorùbá ([Emezue et al., 2025](../references.md#emezue-2025)) | Read (expert-written sentences) |
| WAXAL | About 2,340 transcribed hours for ASR in 19 languages, and a separate studio corpus for TTS, released by Google with African partners ([Diack et al., 2026](../references.md#waxal-diack-2026)) | ASR: image-prompted spontaneous. TTS: read |
| AfriSpeech-200 | 200 hours of African-accented English, clinical and general, from thirteen countries ([Olatunji et al., 2023](../references.md#afrispeech-2023)) | Read |
| AfriSpeech-Dialog | 7 hours of simulated medical and non-medical conversations in African-accented English, for evaluation ([Sanni et al., 2025](../references.md#afrispeech-dialog-2025)) | Conversational |
| Kallaama | Agricultural speech in three Senegalese languages ([Gauthier et al., 2024](../references.md#kallaama-2024)) | Mostly spontaneous: radio programmes, focus groups, interviews and voice messages |
| Zambezi Voice | Labelled read speech in four Zambian languages (Bemba, Nyanja, Tonga and Lozi), plus unlabelled radio audio ([Sikasote et al., 2023b](../references.md#zambezi-2023)) | Read (labelled); radio (unlabelled) |
| Mozilla Common Voice | Crowdsourced speech, including several African languages ([Ardila et al., 2020](../references.md#ardila-2020)) | Read; spontaneous answers to prompts are released as a separate dataset ([Mozilla Foundation, 2024](../references.md#mozilla-cv-spontaneous-2024)) |
| EthioSpeech | Six Ethiopian languages: Amharic, Oromo, Tigrinya, Somali, Sidama and Afar (ELRA) | Read |
| Ethiopian Speech | Four Ethiopian languages: Amharic, Tigrinya, Oromo and Wolaytta (Abate et al., 2020) | Read |
| ALFFA | Amharic, Swahili and Wolof (OpenSLR) | Read |

Self-supervised models such as AfriHuBERT let a little labelled data go further, because they are first pretrained on raw, untranscribed audio ([Alabi et al., 2025](../references.md#afrihubert-2025)).

ASR datasets are usually distributed as a manifest: one record per utterance pointing at an audio file and its transcript, with the metadata a trainer needs. Keeping duration and sample rate in the manifest lets you filter and batch without re-reading every file. Each record is one line in the file, shown indented here for readability:

```json
{
  "audio_filepath": "clips/hau_0001.wav",
  "text": "ina kwana, yaya gida?",
  "duration": 3.2,
  "sample_rate": 16000,
  "language": "hau",
  "languages_present": ["hau", "eng"],
  "speaker_id": "spk_017",
  "speaker_profile": {
    "age_band": "25-34",
    "gender": "prefer_not_to_say",
    "language_varieties": ["hau_kano", "hau_standard"]
  },
  "speaker_profile_release_consent": "speaker-profile-v1",
  "contributors": [["spk_017", "consent-v3"]],
  "speech_type": "conversation",
  "elicitation_style": "interview",
  "source": "elicited",
  "original_file": "originals/hau_0001.wav",
  "original_sample_rate": 48000,
  "original_codec": "pcm_s16le",
  "source_recording_id": "rec_hau_0042",
  "segment_index": 7,
  "segment_start": 312.48,
  "segment_end": 315.68,
  "prompt_id": null,
  "up_votes": 2,
  "down_votes": 0,
  "validation": "valid",
  "timing": "utterance"
}
```

`speech_type`, `elicitation_style` and `source` say what kind of speech the clip holds and how it was obtained. Use a controlled list for each, not free text; the values are defined in [Tag every clip with its speech type](#tag-every-clip-with-its-speech-type).

The last group of fields records where the clip came from and how it was checked. `original_file` and `original_sample_rate` point at the archived recording the training copy was derived from, and `original_codec` says how it was stored ([Capture high, derive down](#capture-high-derive-down)). `source_recording_id`, `segment_index`, `segment_start` and `segment_end` place a clip cut from a longer recording within that recording, in seconds ([Segmenting long recordings](#segmenting-long-recordings)). `prompt_id` links a read clip to the sentence it was read from, and stays empty for spontaneous speech. The vote counts and `validation` record the outcome of [peer validation](#peer-validation-of-crowd-recordings). `timing` says whether the clip has word-level or only utterance-level timestamps ([Time alignment](#time-alignment-word-and-phoneme-timestamps)).

`contributors` lists, for everyone who contributed to the clip, their code and the consent text version they had accepted at the time. It is the field the export filter in [From consent record to release metadata](../legal-consent/index.md#from-consent-record-to-release-metadata) reads, and the other speech chapters use the same field.

Recording `speaker_id` is what lets you split train and test by speaker, which matters more than it looks: if the same voice appears in both, the reported error rate flatters the model, because it has heard that speaker before.

The `speaker_profile` fields above are optional and illustrative. Include them only where the speaker deliberately supplied them and accepted the named, versioned row-level release consent; otherwise omit the whole profile object and its consent field, rather than exporting empty values. Never copy one speaker's profile onto a multi-speaker clip. How to collect profiles (coarse fields, "prefer not to say", no preselection, separate release consent) is in [Purpose limitation and downstream use](../legal-consent/index.md#purpose-limitation-and-downstream-use).

## What "African-language speech" actually varies on

Every corpus decision carries through to the model. African-language speech varies along four axes that generic ASR pipelines often under-serve.

- **Tone and diacritics carry meaning.** Yorùbá, Igbo, Ewe, Fon, Twi and most Bantu languages are tonal. If the reference transcripts drop tone marks, the model learns to drop them too, and users get text that looks right but can be read as a different word. Set the tone convention in the annotation guidelines, check it against a linguistic reference, and apply it in evaluation normalisation.
- **Code-switching is common, not an exception.** Everyday speech often mixes a local language with English, French, Arabic or a regional lingua franca. A monolingual corpus gives a model that fails on mixed input. A mixed corpus needs consistent code-switch marking, or the model learns confused mappings from sound to spelling.
- **Dialect and variety matter more than the language name suggests.** Kiswahili differs between Tanzania, Uganda and the Kenyan coast; Nigerian English is not South African English. A model built on one variety and used on another degrades in ways that a single per-language error rate hides.
- **The recording environment sets the ceiling.** Models trained only on studio audio tend to fail on phone-microphone input. Community recordings made on contributors' own devices are noisier but closer to real-world audio. Match the training recording conditions to the deployment conditions.

## Read vs spontaneous speech: choosing and partitioning {#read-vs-spontaneous}

Read and spontaneous speech look alike on disk: both are audio files with transcripts. They are not interchangeable. Recognisers do much worse on spontaneous speech, partly because people articulate less carefully when they speak freely: in a large Japanese study, phonemes in spontaneous speech were acoustically closer together than in read speech, and the closer they were, the lower the recognition accuracy ([Nakamura et al., 2008](../references.md#nakamura-2008)). There is also a deeper difference. In read speech the text comes first and the audio is produced from it. In spontaneous speech the audio comes first and the text is a transcriber's interpretation of it, so the transcript itself can be wrong or ambiguous ([Gabler et al., 2023](../references.md#gabler-2023)). That difference changes how you collect, transcribe, check, split and evaluate each kind of speech, so decide the mix at the start and keep the two apart in the data.

### Spontaneity is a scale, not a switch

"Spontaneous" covers very different speech: a short answer to a question, a picture description, a story, a radio phone-in, two friends talking at home. These differ in how hard they are to recognise. A French study described spontaneity along four dimensions (the situation, how well the speakers know each other, the channel, and the type of communication), and found that recognisers did better on interviews than on friends talking at home ([Evain et al., 2024](../references.md#evain-2024)). Treat the speech types below as points on a scale, roughly from most to least controlled:

| Speech type | What the speaker does | Typical elicitation styles | Transcript starts from |
|---|---|---|---|
| Read | Reads a written prompt aloud | Read aloud | The prompt; check it against the audio |
| Repeated | Repeats a prompt they heard | Listen-and-repeat | The heard prompt; check for changes and accent carry-over |
| Prompted | Answers a question or describes a picture in their own words | Prompted question, image-prompted description | Nothing: a verbatim pass is needed |
| Monologue | Speaks at length on a topic | Long-form monologue, storytelling | Nothing: segment, then a verbatim pass |
| Conversation | Talks with one or more other people | Interview, conversation, phone call | Nothing: diarize, segment, then a verbatim pass with turns and overlaps |

Several recent large African projects use the prompted type as their main source of spontaneous speech, since a single contributor with a phone can produce it. WAXAL's ASR data comes from people describing images in their own language ([Diack et al., 2026](../references.md#waxal-diack-2026)), and AfriVoices-KE used both open-ended text questions and image prompts ([Wanzare et al., 2026](../references.md#afrivoices-ke-2026)). Conversation is the hardest type to record, transcribe and recognise, and the closest to many real uses.

### Decide the mix from the deployment target

There is no universal ratio. Start from where the model will be used, then budget for the transcription that mix needs.

| If the model will mainly transcribe… | Collect mostly… | Also collect… |
|---|---|---|
| Text read aloud, dictation, announcements, prepared speeches | Read speech, with phonetically balanced prompts | A small spontaneous dev and test set, to see how the model fails off-script |
| Voice notes, voice search, assistants, call-centre queries | Prompted speech on the target domains | Read speech for phonetic and vocabulary coverage |
| Interviews, meetings, radio talk shows, conversations | Monologue and conversation, including found audio where rights allow | Speaker diarization labels (see [Speaker Diarization](../speaker-diarization/index.md)) |
| Anything, but the language has no usable model yet | Read speech first, because it is quickest to turn into a first model | Spontaneous speech as early as the budget allows; never evaluate only on read speech |

Recent African projects lean towards spontaneous speech. AfriVoices-KE aimed for 75% unscripted and 25% scripted speech, and ended at about 78% and 22%, choosing the balance to combine the scale of read speech with the realism of unscripted speech ([Wanzare et al., 2026](../references.md#afrivoices-ke-2026)). An analysis of the African Next Voices releases found that spontaneous speech made up at least 71% of the data in every language ([Lanfrica Labs, 2026](../references.md#lanfrica-anv-2026)). NaijaVoices, by contrast, is entirely read speech from expert-written sentences ([Emezue et al., 2025](../references.md#emezue-2025)). Mozilla Common Voice, long a read-speech project, now collects spontaneous answers to prompts as well, because models trained on read speech do poorly in some uses ([Mozilla Foundation, 2024](../references.md#mozilla-cv-spontaneous-2024)).

**Budget for transcription, not for recording.** The big cost difference between the two is in transcription, not recording. At the Linguistic Data Consortium, a quick transcript took about 5 hours of work per hour of audio, and the most careful method, with several verification passes, up to about 50 hours ([Glenn et al., 2010](../references.md#glenn-2010)). Read speech needs only a check that the speaker said the prompt. Plan transcriber hours from the spontaneous share of the corpus, and expect to transcribe less than you record. AfriVoices-KE transcribed between 60% and 100% of its unscripted audio, depending on the language ([Wanzare et al., 2026](../references.md#afrivoices-ke-2026)). WAXAL transcribed about 2,340 of more than 14,100 hours it collected ([Diack et al., 2026](../references.md#waxal-diack-2026)). Untranscribed audio is still useful: self-supervised models such as AfriHuBERT are pretrained on untranscribed audio ([Alabi et al., 2025](../references.md#afrihubert-2025)), so release it with its speech type marked, rather than throwing it away.

### Tag every clip with its speech type

Record the speech type when the clip is collected, from the task that produced it. Do not try to infer it afterwards. Every manifest record should carry three controlled fields:

- **`speech_type`**: one of `read`, `repeated`, `prompted`, `monologue` or `conversation`, as in the table above.
- **`elicitation_style`**: the collection task, from the project's own list (for example `read_aloud`, `prompted_question`, `image_description`, `interview`), so that two kinds of prompted speech can still be told apart.
- **`source`**: `elicited` for speech recorded for the project, or `found` for existing audio such as radio, television or podcasts, which needs its own rights check (see below).

Keep the `prompt_id` for read, repeated and prompted clips too: for prompted speech it is the question or image the speaker answered. With these fields in place, report the share of each speech type in the dataset card, overall and per language.

### Keep the types apart in splits and evaluation

- **Keep speakers disjoint across all types.** A speaker who read sentences in train must not appear in test with spontaneous speech. The voice is the same, so the model has still heard them.
- **Keep prompts disjoint for every prompted type, not only read speech.** Answers to the same question or the same picture share vocabulary and phrasing. Put each question or image in only one split, as you would a read sentence (see [Evaluation](#evaluation)).
- **Give each speech type its own test set, or at least its own score.** Report CER for read and spontaneous speech separately. A model can do well on one and badly on the other: models trained on a single benchmark often transfer poorly to other kinds of speech ([Likhomanenko et al., 2021](../references.md#likhomanenko-2021)). A test set of read speech alone says little about voice notes.
- **Keep the shares stable across splits.** If 70% of train is spontaneous, dev and test should be close to 70% too, or the dev score will not predict the test score. Check the shares after splitting and record them in the dataset card.
- **Train on the mix, but keep the tags.** Combining varied datasets for training tends to give a model that holds up across conditions ([Likhomanenko et al., 2021](../references.md#likhomanenko-2021)), so there is usually no reason to train on one type alone. Keep the `speech_type` field in the release, so that users can filter, weight or evaluate by type. You can also publish the types as separate subsets, as Common Voice does with its spontaneous speech ([Mozilla Foundation, 2024](../references.md#mozilla-cv-spontaneous-2024)).

A 2026 review of the African Next Voices releases found splits made by speaker or by domain, but none of the splits it described was made by speech type ([Lanfrica Labs, 2026](../references.md#lanfrica-anv-2026)). If you release both types, state in the dataset card how each split was built and what share of each type it holds.

### What spontaneous speech adds to the work

- **Verbatim transcription conventions.** Fillers, false starts, code-switching and overlaps all appear, so the conventions in [Distinctive annotation](#distinctive-annotation-transcription-is-the-hard-part) must be written down before transcription starts.
- **Personal information spoken aloud.** People say names, phone numbers, addresses and other details that no prompt contained. Add a "personal information" condition to the transcription task, and decide in advance whether to mask the words in the transcript and the audio, or to drop the clip. See [Legal and consent](../legal-consent/index.md#purpose-limitation-and-downstream-use).
- **Rights for found audio.** Radio and television recordings belong to the broadcaster, and the people heard in them did not consent to a dataset. Clear the rights before collection and record the licence per source; see [Licence selection](../legal-consent/index.md#licence-selection).
- **Segmentation and diarization.** Monologues and conversations arrive as long files. Cut them as in [Segmenting long recordings](#segmenting-long-recordings), and take speaker turns from diarization.
- **Different validation rules.** Validators cannot check spontaneous speech against a prompt; use the spontaneous-speech rules on the [criteria card](#peer-validation-of-crowd-recordings).
- **Prompts that invite real answers.** For prompted speech, write open questions and choose varied, culturally familiar pictures, so that answers are not one word long. AfriVoices-KE capped each unscripted answer at 90 seconds and told contributors not to begin by repeating the question or saying "In this photo…" ([Wanzare et al., 2026](../references.md#afrivoices-ke-2026)).

## Recording pipeline

Read and spontaneous speech need different recording set-ups; how to choose between them is in [Read vs spontaneous speech](#read-vs-spontaneous).

**Read speech.** The transcript is the prompt the speaker read, so the work is in the prompts. Curate them for phonetic coverage: every phoneme in every position, including tone contrasts. See [TTS · Phonetic coverage](../text-to-speech/index.md#phonetic-coverage-what-enough-means-per-language-family) for the per-family constraints. The prompt set should be phonetically rich, meaning every phone of the language appears, enough times to learn from, and phonetically balanced, meaning phones appear in roughly the proportions they have in everyday use of the language.

**Spontaneous speech.** There is no prompt text to start from, so the work moves to transcription: plan for a verbatim pass, the conventions it needs, and the extra review described in [What spontaneous speech adds to the work](#what-spontaneous-speech-adds-to-the-work).

**Session structure.** For read-speech recording, sessions of 60 to 90 minutes with breaks work better than four-hour marathons; vocal fatigue produces silent quality drift. For spontaneous speech, capture in natural chunks (interview turns, broadcast segments) and cut them into utterance-level clips afterwards (see [Segmenting long recordings](#segmenting-long-recordings)). In both cases, archive the originals at a higher sample rate and derive the 16 kHz training copies from them (see [Capture high, derive down](#capture-high-derive-down)).

**Community-recording models.** For at-scale African-language corpora, the Common Voice pattern (a web/mobile client that presents prompts and captures contributions from any speaker with a microphone) is the reference. NaijaVoices, African Next Voices, and Common Voice itself all use variants of this pattern. The Common Voice technical description ([Ardila et al., 2020](../references.md#ardila-2020)) is the design reference; adapt but do not skip its contribution-model discipline (per-clip validation by other speakers before a clip enters the released set).

### Give feedback while the speaker can still re-record

Show a simple input-level or peak meter during recording, with plain-language warnings for clipping, input that is too low, and long silences. Use the same corpus-purpose thresholds as the [audio quality-control checks](./audio-quality-control.md#decide-the-corpus-purpose-first), so the recorder does not reject noise that a robust ASR corpus is meant to retain. A clean-speech project may additionally warn when the background is not quiet enough. Let the speaker correct the problem and re-record before submission; do not wait for a later validator to discover it.

After the take, a speaking-rate check can flag an unusually fast or slow recording for review. Measure rate in syllables per second where you can count syllables, or in characters per second as a simpler stand-in. Avoid words per second: in agglutinative languages one written word can carry several morphemes, so a word count says little about how fast someone spoke. Compare a recording with others of the same prompt or language, and treat an outlier as a prompt for human listening, not an automatic rejection. On a low-end device, a basic level meter and a re-record button are the minimum useful feedback.

### Choose an elicitation style

Use one collection task per style and attach its prompt ID to every recording. The style determines both the speech you obtain and the transcription work that follows:

| Style | Output | Transcription cost | Suitability |
|---|---|---|---|
| Read aloud | A prepared sentence read verbatim | Low: the prompt is the starting transcript | Phonetic coverage, benchmarks, early corpora |
| Prompted question | A short answer to a question | Medium: a verbatim pass is needed | Everyday vocabulary and short spontaneous answers |
| Long-form monologue | A sustained narrative or explanation | High: segmentation and verbatim transcription | Prosody, discourse, and natural domain speech |
| Listen-and-repeat | A repeated sentence or phrase | Low to medium: check against the heard prompt | Speakers who can hear a prompt but cannot read it; check for accent carryover |
| Translation-to-speech | A spoken rendering of a source sentence | High: both sides need checking | Interpreting and speech-translation pairs |
| Image-prompted description | A description of a picture or scene | Medium to high: unconstrained wording | Literacy-sensitive collection and grounded descriptions |
| Interview or conversation | A dialogue between two or more people | Highest: diarization, segmentation, and verbatim transcription with turns and overlaps | Conversational uses such as calls, meetings and radio talk |

For spontaneous recordings, validators check audibility, the intended language or languages, one main speaker, and that the start and end are not cut off. The transcript comes from a separate verbatim pass, not from the validator's summary. Offer listen-and-repeat or picture prompts where literacy varies, and record the elicitation style and speech type of every clip so that read, repeated, and spontaneous speech are not silently mixed (see [Tag every clip with its speech type](#tag-every-clip-with-its-speech-type)). Listen-and-repeat can carry the prompt reader's accent into the recording, so monitor it as a separate condition. The [agri-advisory speech layer](../agri-advisory/speech-layer.md) combines two styles on one item: a cued question, where a speaker sees a photo and a field question and asks it in their own words, and a read-aloud answer.

### Sourcing prompt sentences from the community

Read-speech projects usually run out of usable prompt text before they run out of willing speakers. Translated sentences are a poor substitute, because they carry the word order and vocabulary of the source language. The Common Voice paper describes a Sentence Collector: any language community could submit sentences, automatic checks screened them for length, foreign alphabets and numbers, and each sentence needed approval from two of three reviewers before it entered the recording pool ([Ardila et al., 2020](../references.md#ardila-2020)). The same pattern works for any project:

- **Submission with a source and licence.** Each sentence comes with a statement of where it came from: the contributor wrote it, or it comes from a source whose licence is compatible with the planned release. Record this per sentence, not per batch.
- **Peer review before use.** Other native speakers approve each sentence before anyone records it. Reviewers check spelling, orthography and diacritics against the project's conventions, whether the sentence sounds like something a person would say, offensive content, personal data such as real names and phone numbers, and whether it can be read aloud comfortably in one go.
- **A per-language length limit.** Set a maximum in words or in characters, whichever suits the script and the morphology. A word count means little for a language that writes long agglutinated words, or one that does not separate words with spaces. Tie the limit to recording length: Common Voice, for example, caps recorded clips at 15 seconds ([Mozilla Common Voice, 2024](../references.md#mozilla-cv-clip-length-2024)).
- **Provenance on every recording.** Give each accepted sentence an ID and carry that ID, with its source and licence, into every recording made from it. The prompt ID is also what lets you keep each sentence in only one split (see [Evaluation](#evaluation)), and it belongs in the lineage record described in [Data provenance and traceability](../2_data-collection/8_data-provenance-traceability.md#data-lineage).
- **A licence that matches the release.** Common Voice accepts only public-domain sentences, because it releases its datasets under CC0 ([Mozilla Common Voice, n.d.](../references.md#mozilla-cv-playbook-text)). That rule follows from its release licence and is not a recommendation for yours: see [Licence selection](../legal-consent/index.md#licence-selection). A project releasing under an attribution or non-commercial licence should state the licence for contributed sentences up front and have contributors agree to it when they submit.

The result is a prompt set written in the language rather than translated into it. Check the accepted pool for phonetic coverage as described in [TTS · Phonetic coverage](../text-to-speech/index.md#phonetic-coverage-what-enough-means-per-language-family).

### Capture high, derive down

The quality of the original recording is the ceiling for every copy made from it, so keep the original and work on copies:

- **Capture and archive the original at a higher sample rate**, in a lossless format (WAV or another PCM container) where the capture path allows it. 48 kHz is a sensible choice, not a rule. Common Voice collects at 48 kHz, although it collects and releases MP3 rather than a lossless format, because MP3 is the most widely supported audio format on the web ([Ardila et al., 2020](../references.md#ardila-2020)).
- **Derive the training copies at export.** Convert to 16 kHz mono for ASR training when you build a release. The original stays untouched, so a later TTS or speaker project can derive a different copy from the same recording.
- **Process copies, never the original.** Loudness normalisation, silence trimming and resampling run on derived copies and never overwrite the archived file. Record each step in the transformation log ([Data provenance and traceability](../2_data-collection/8_data-provenance-traceability.md#a-transformation-log-that-travels-with-the-data)).
- **Record the codec when you cannot avoid a lossy one.** Browser and phone capture often produces Opus in WebM, AAC in M4A, or MP3. Store the codec, and the bitrate for a lossy one, with the original (in the manifest, as `original_codec` above, or in the provenance record), so later users know what the audio went through.
- **Convert MP3 to PCM WAV before time-aligned annotation.** MP3 encoders and decoders add delay and padding samples at the start and end of a file. The LAME encoder writes the leading padding into a header tag that a decoder can use to trim it ([Taylor, 2000](../references.md#lame-tech-faq)). Decode once, with a decoder that reads the encoder tag and removes the leading delay, check that the decoded length matches the expected duration, and annotate the WAV. Otherwise timestamps from one tool may not line up with the audio played in another.

The quality-control page covers the checks to run on originals and copies: [Audio quality control](./audio-quality-control.md).

### Segmenting long recordings

Interviews, radio programmes and field sessions arrive as files of an hour or more, and transcription wants clips of a few seconds. Cut them before annotation:

- **Let silence detection suggest the cuts, and let a person decide.** Set a loudness threshold and a minimum pause length. Place each suggested cut in the middle of a pause, not at its edge, so the clip keeps a little room tone at both ends. A person then listens and confirms, moves or removes each cut. Never cut inside a word.
- **Bound the clip length.** Set a minimum and a maximum segment length for the project. Merge very short fragments with a neighbour; split long turns at the next pause.
- **Cut losslessly from the archived original**, then derive training copies from the clips as above.
- **Store provenance on every clip:** the source recording ID and file name, the clip's index, and its start and end in seconds within the original. Keep the original until the clips have been checked against it. These fields let anyone trace a clip back to its source ([Data provenance and traceability](../2_data-collection/8_data-provenance-traceability.md#data-lineage)).
- **Check the segment boundaries.** Where the workflow is segment-then-transcribe, check that segments do not overlap, that no stretch of speech falls between two segments, and that the start and end times survive export unchanged.
- **Plan for heavy files.** Measure each file's duration and size before assigning it, and flag the heavy ones. Annotators working on phones or on metered data should get short clips, or a precomputed waveform with streamed audio, rather than a two-hour file to download.

When a long recording has several speakers, take the turn boundaries from diarization rather than cutting by silence alone (see [Speaker Diarization](../speaker-diarization/index.md)). For video, frame-accurate cutting depends on how the file is encoded: see [Sign language · Recording](../sign-language-video/sign-language.md#recording). [Long video](../sign-language-video/long-video.md) is the video counterpart of this section: chunking with provenance, shot boundaries, frame sampling and audio-video sync.

## Distinctive annotation: transcription is the hard part

For ASR the annotation is transcription, and its conventions decide the dataset's quality. Settle them before you start: how to write tone and diacritics, which orthography to follow when a language has more than one, how to mark code-switching into a colonial language, and how to handle disfluencies, false starts, and overlapping speech. These are not edge cases for African languages, they are the norm, and inconsistent transcription quietly teaches the model the wrong spelling of half its vocabulary. Transcribers must be native speakers, and a second-pass review of a sample is worth its cost.

Cut long recordings into clips first ([Segmenting long recordings](#segmenting-long-recordings)); for word or phoneme timestamps inside a clip, see [Time alignment](#time-alignment-word-and-phoneme-timestamps).

The transcription task plays the audio and gives the transcriber a text box, plus tick-boxes for the conditions the conventions need to handle consistently. Capturing these conditions as structured labels, rather than leaving them implicit in the text, lets you measure how much of your data is spontaneous, code-switched or noisy.

**Task specification: Transcription with conditions**

| Setting | Value |
|---|---|
| Annotator sees | One audio clip, loaded from the manifest's `audio_filepath`, so the same file feeds collection, transcription and training |
| Annotator gives | (1) A verbatim transcript, following the guidelines; (2) the languages present; (3) any conditions heard |
| Choice | Transcript: free text, required. Languages present: one or more, required, from the project's controlled ISO 639-3 list (for example `hau`, `eng`), plus `other_language_needs_review`. Conditions: one or more, optional: code-switching, overlapping speech, background noise, disfluency or false start, unclear (needs review) |
| Notes | The text box must accept the target script and its diacritics |

### Use drafts without losing the reference

Segment a long recording first, then optionally pre-fill each segment with a draft from a usable recogniser. A draft can save typing, but it can anchor the transcriber to the recogniser's wording in the same way that post-editing machine translation can anchor a translator. Keep a from-scratch audit sample, and record whether each transcript was written from scratch or post-edited, together with the draft or model version where applicable. The primary guidance is in [Model-assisted annotation](../3_annotation-design/model-assisted-annotation.md#by-modality); the related translation workflow is in [Machine translation](../machine-translation/index.md#annotate-translations).

The transcription interface should provide keyboard-controlled playback, adjustable speed, a waveform where useful, and a text field that preserves the target script and diacritics. It should save drafts and export the audio identifier, transcript, annotator and any quality flags together.

**Transcription conventions to fix in writing before annotation begins:**

- **Orthography and script.** Which convention applies (Latin vs. Ajami for Hausa, Ge'ez vs. Latin transliteration for Amharic). Mixing scripts within a single corpus teaches the model a bimodal spelling distribution that later inference cannot reproduce.
- **Diacritic and tone marking.** Preserve fully, normalise to Unicode NFC, or strip, with the reasoning documented and enforced in evaluation. See the [non-Latin scripts in real UIs](../deployment/non-latin-scripts.md) chapter for the deployment-side implications.
- **Canonical spelling list.** Maintain a living list of proper names, place names, loanwords and code-switched terms, visible during transcription and extended during adjudication. Inconsistent spellings inflate WER and CER and fragment the vocabulary; the same reviewed list can feed a TTS pronunciation lexicon.
- **Languages present and code-switching notation.** Record every language heard in `languages_present`, chosen from a controlled list of ISO 639-3 codes limited to the languages expected in the project's country or region. Store codes such as `pcm` (Nigerian Pidgin), not free-text language names ([SIL International, n.d.](../references.md#iso-639-3)). ISO 639-3 gives a language and all its dialects one code, so if the project distinguishes varieties, record them in a separate field with a documented, project-defined list (as `language_varieties` does in the manifest above). Provide a controlled `other_language_needs_review` route for a missing language or variety, and resolve it during adjudication rather than inventing a new code. Mark the span-level switch using the project's inline-tag, separate-field or no-marking convention, and apply it consistently; the text equivalent is in [Sequence labelling](../sequence-labelling/index.md#language-identification-of-code-switched-text).
- **Disfluencies and false starts.** Verbatim transcription including fillers (`um`, `eh`, restarts) produces models that transcribe those tokens, which is useful for some downstream tasks and noise for others. Decide up front and document.
- **Numbers, dates, abbreviations.** Written as spoken, in the target language. Same discipline as the [TTS chapter's normalisation section](../text-to-speech/index.md#text-preparation-and-normalisation).
- **Speaker-turn overlaps.** Two speakers talking over each other: transcribe both with a turn marker, or split into per-speaker clips, or discard. Document the rule.

## Time alignment: word and phoneme timestamps

A transcript says what was said; an alignment says when. Word and phoneme timestamps are needed for TTS training, pronunciation and prosody studies, subtitle-style corpora, and for checking that a long transcript matches its audio. Placing every boundary by hand is slow, so align automatically first and have people correct the result.

**Start with an automatic aligner.** Three families of tools are in common use:

- **CTC segmentation** uses a speech model trained with connectionist temporal classification (CTC) to find where each part of a transcript sits in the audio. Its authors used it to extract aligned utterances from unsegmented recordings, as part of a German ASR training set of over 1,700 hours ([Kürzinger et al., 2020](../references.md#kurzinger-2020)).
- **Multilingual CTC alignment models.** The MMS project aligned recordings in more than 1,100 languages with a CTC alignment model and a forced-alignment implementation that runs on long audio files on GPUs ([Pratap et al., 2023](../references.md#pratap-2023)). For a language with no aligner of its own, a multilingual model is the usual starting point.
- **Lexicon-based forced aligners** such as the Montreal Forced Aligner train acoustic models on your data and produce word and phone boundaries ([McAuliffe et al., 2017](../references.md#mcauliffe-2017)). They need a pronunciation lexicon, so they suit languages where one exists or can be built.

**Correct only what is wrong.** Native speakers review the aligned output and fix the boundaries that are misplaced, rather than re-placing every boundary. On noisy or overlapping audio, where exact boundaries are hard to hear, have annotators mark the span of speech and assign the words to it instead of fixing each word edge.

**Declare the tier hierarchy.** Decide which tiers exist and how they nest, for example utterance, then word, then phoneme; or utterance with a translation tier beneath it. A child segment must lie inside its parent's interval. Run a check that lists every child segment outside its parent's start and end time, and fix these before release. The tier model, with its tier types, is described in detail on the [sign language](../sign-language-video/sign-language.md#tiers-and-tier-types) page; spoken-language alignment uses the same ideas.

**Export to a standard format.** ELAN's `.eaf` format ([Wittenburg et al., 2006](../references.md#wittenburg-2006)) and Praat's TextGrid format ([Boersma, n.d.](../references.md#praat-textgrid)) both store multiple time-aligned tiers and are read by most speech and phonetics tools.

**Record what timing each item has.** Aligners do not yet work well for many African languages, and an aligner that works on read speech may fail on spontaneous speech. Store per item whether its timing is word-level or only utterance-level (the `timing` field in the manifest above), so users of the corpus know what they can rely on. The [agri-advisory speech layer](../agri-advisory/speech-layer.md#quality-control) is a worked example that records this per clip.

## Quality assurance during collection

Quality problems caught during transcription cost minutes. The same problems caught at model training cost weeks. Build a per-batch review workflow before the corpus starts.

### Decide the corpus purpose first

Decide whether the corpus is for robust ASR or clean TTS before setting any threshold: for robust ASR, keep real-world noise, log low signal-to-noise ratio and minor clipping as warnings, and hard-reject only corrupt clips. The comparison table, the capture settings to turn off, and the single threshold table shared by the automated checks, the recording instructions and the validators' criteria card (see [Peer validation](#peer-validation-of-crowd-recordings)) are on [Audio quality control](./audio-quality-control.md#decide-the-corpus-purpose-first).

### Batch review checks

- **Per-clip second-pass review.** A second transcriber, independent of the first, listens to a random 5–10% sample of each batch and re-transcribes it. Compute the per-clip character error rate between the two transcripts, and flag anything above a project threshold (for example, CER above 0.05) for adjudication. This is the cheapest quality signal you have.
- **Per-condition sampling.** The condition labels from the transcription task are not just for the trainer's benefit. Sample the flagged clips separately (all "code-switching" flagged, all "background noise" flagged) and review them together. Systematic transcription errors surface in these focused reviews that random sampling misses.
- **Per-speaker balance.** Track cumulative recorded minutes per speaker and flag imbalances. A corpus where three speakers account for 40% of the data will produce a model that flatters those voices and fails on others.
- **Duration and audio-quality checks at ingest.** Automated per-clip duration checks, clipping detection and loudness measurement, judged against the [threshold table](./audio-quality-control.md#tier-1-signal-checks-on-every-clip) for the corpus purpose. Loudness normalisation and silence trimming run on the derived training copies, never on the archived original ([Capture high, derive down](#capture-high-derive-down)). A clip that is clipped badly enough to fail the table should be re-recorded, not "fixed" in post.
- **Weekly inter-annotator agreement (IAA).** Measure agreement on the second-pass sample each week. Falling agreement is the earliest sign that the guidelines are drifting or that annotators are tired.

:::note[Scoring agreement between two transcribers]

Two human transcripts have no true reference. CER and WER divide the edit distance by the reference length, so the score changes depending on which transcript you treat as the reference. For a symmetric score, divide the character or word edit distance by the length of the longer transcript instead. That score is never higher than CER or WER on the same pair, so state which normalisation you use and set the adjudication threshold for it, rather than reusing the CER threshold from the second-pass check.

:::

### Keep prompt and speaker diversity at assignment time

- Do not assign the same sentence to the same speaker twice, and cap how many recordings each sentence can receive. Prefer many speakers reading fewer sentences over a few speakers reading the whole prompt pool.
- Let contributors skip or return a prompt they cannot read, hear or say comfortably. A skip is not a failed recording.
- Enforce the speaker-and-prompt duplicate rule again at acceptance, not only when ordering prompts. This catches retries and concurrent assignments.
- Keep the caps in the collection report. Capped repeats reduce the number of rows lost when prompt-disjoint train, development and test splits are constructed ([Evaluation](#evaluation)).

### Peer validation of crowd recordings

When many contributors record, a small review team cannot listen to every clip. Crowd-sourced corpora therefore have contributors validate each other's recordings, after the automated checks have removed the clips no one could use. People should never spend time confirming that an empty file is empty.

**How Common Voice does it.** Listeners mark each audio-and-transcript pair as correct or incorrect. A clip is valid when it first gets two up-votes and invalid when it first gets two down-votes, and at most three people listen to any clip. Any clip or sentence can be skipped or reported as a problem. Only valid clips go into the official train, dev and test sets; clips that have not collected enough votes by release time are released separately, and the up- and down-vote totals ship with the data ([Ardila et al., 2020](../references.md#ardila-2020)).

**Judge against a written criteria card.** Validators make a yes-or-no decision, so they need to know exactly what "yes" means. Derive the card from the same specification as the recording instructions and the threshold table, and keep it visible while people judge. A card you can copy and adapt:

```text
Say YES only if all of these hold:
  - Every word is audible.
  - The speech matches the prompt exactly (read speech only).
  - There is one main speaker.
  - The recording is not cut off at the start or the end.

For a robust-ASR corpus, also:
  - Background noise and background voices are fine, as long as the speech is clear.

For a clean-TTS corpus, also:
  - The background is quiet.
  - The volume is steady through the clip.

For spontaneous speech (no prompt):
  - Drop the "matches the prompt" rule.
  - Check that the speaker is speaking the project's language.
```

**Escalate what the crowd cannot settle.** A project can add a review layer on top of the votes: clips with split votes, clips the crowd rejected, and clips someone reported go to an experienced reviewer, who can confirm or override the crowd. Record each override with who made it, when, and why. This hybrid follows the escalation pattern in [Workflow and Adjudication](../3_annotation-design/workflow-adjudication.md#escalate-items-that-do-not-agree). Clips still unresolved at release time stay out of train, dev and test.

**Make judging easy to do well.** Keep clips within a bounded duration so each can be judged in one listen, let validators replay a clip, and make the validation screen work on a phone, since many contributors will have no other device. Never show contributors their own clips, and do not count two votes from the same person on one clip ([Workflow and Adjudication](../3_annotation-design/workflow-adjudication.md#serve-items-so-the-counts-stay-honest)). Deliberate repeat items for a consistency check, as in [Speech Emotion Recognition](../speech-emotion-recognition/index.md#quality-assurance), are the exception, and their second judgement is not counted as a vote.

The [agri-advisory speech layer](../agri-advisory/speech-layer.md#quality-control) shows this protocol in a real project: two agreeing native-speaker votes validate a clip, a reviewer settles split votes, and field noise alone is never a reason to reject.

## Evaluation

ASR is scored by error rate against a reference transcript. [Word Error Rate (WER)](https://en.wikipedia.org/wiki/Word_error_rate) is standard but punishes morphologically rich languages unfairly, since one wrong morpheme can mark a whole word wrong, so report [Character Error Rate (CER)](https://en.wikipedia.org/wiki/Word_error_rate#Character_error_rate) alongside it. CER is more forgiving and more informative for the agglutinative and tonal languages common on the continent. As always, a human listen to a sample catches failures, such as a systematically mis-transcribed dialect, that an aggregate error rate hides.

**Split by speaker and, for read speech, by prompt.** An error rate means something only if the test speakers and the test sentences are new to the model. For read or prompted corpora, no speaker and no prompt sentence should appear in more than one of train, dev and test: if the same sentence is read by one speaker in train and another in test, the model can score well by remembering the sentence rather than recognising the speech. When you keep several recordings of each sentence, split by connected components of shared speakers and prompts, and record in the dataset card how many recordings were dropped. The method and code are in [Data integrity · Read speech: keep speakers and prompts apart](../8_model-building/data-integrity.md#read-speech-keep-speakers-and-prompts-apart).

Both rates are one function call each with `jiwer`, and computing them side by side makes the WER-versus-CER gap visible:

```python
# pip install jiwer
import jiwer

references = ["ina kwana yaya gida"]
hypotheses = ["ina kwana yaya gidda"]   # one doubled letter

print(f"WER: {jiwer.wer(references, hypotheses):.3f}")  # 0.250: one word of four marked wrong
print(f"CER: {jiwer.cer(references, hypotheses):.3f}")  # 0.053: one extra character in 19
```

One spelling slip turns into a quarter of the words being "wrong" under WER but only about a twentieth of the characters under CER, which is exactly why CER is the fairer headline number for morphologically rich and tonal languages. Normalize the reference and hypothesis the same way before scoring, and make that normalization match your transcription conventions: if the guidelines keep diacritics, the scorer must keep them too, or it will reward the model for dropping the tone marks the dataset worked to capture.

**Beyond aggregate error rate.** Aggregate CER hides where a model fails. Report per-speaker, per-speech-type (read vs. spontaneous; see [Keep the types apart](#keep-the-types-apart-in-splits-and-evaluation)), per-domain, per-code-switching-condition, and per-dialect CER separately, and flag any subgroup with a materially higher error rate. A model whose overall CER is 12% but whose women-speakers CER is 22% is a model that will silently under-serve half its users.

**Diacritic-preservation check.** For tone languages, run a separate evaluation with tone marks stripped from both reference and hypothesis, and compare to the diacritic-preserving CER. A large gap means the model is systematically dropping tone marks and the aggregate CER is optimistic.

**Human review as a final gate.** Automatic metrics catch consistency; human listeners catch content failures: a systematically mis-transcribed loanword, a dialect the model treats as a different language, a background noise that flips a specific phoneme. Budget a per-release listening pass on 200 random utterances by native speakers before publishing metrics. When listeners compare two systems' transcripts or rate them on a scale, design that judgement like any other human evaluation, with random order and hidden system names (see [Human Evaluation Designs](../3_annotation-design/human-evaluation-designs.md)).

## Deployment realities

For a language covered by [Meta MMS](https://huggingface.co/facebook/mms-1b-all), the ready-made model is usually the fastest path to a usable system. Fine-tune its language-specific adapter on your best in-domain speech, and measure on an in-domain evaluation set of 200 to 500 utterances verified by native speakers. For languages that Whisper already handles well in your domain, Whisper large-v3-turbo is a common choice for its size class.

**On-device deployment.** For phones and offline apps, the on-device runtime matters. [whisper.cpp](https://github.com/ggerganov/whisper.cpp) runs Whisper-family models on CPU, ARM and Apple Silicon, with support for quantised (reduced-precision) models. On low-end and mid-range Android phones, aim for a small quantised model and test it on the actual device. See the [edge devices](../deployment/edge-devices.md) chapter for the phone-tier map and runtime choices.

**WhatsApp voice notes** are a common way to reach users. Many people find it easier to send a voice note than to type complex diacritics or Ajami or Ge'ez script, so ASR on voice notes can serve them better than a keyboard. See the [SMS, USSD, and WhatsApp](../deployment/sms-ussd-whatsapp.md) chapter for the deployment integration details.

**Streaming vs. batch.** Real-time transcription (streaming) is a different engineering problem from batch transcription. Whisper and MMS are batch-first; streaming ASR needs either a streaming-native architecture (Conformer, RNN-T) or a chunked-and-stitched approximation with the accuracy tradeoff that implies. Decide streaming vs. batch at project scoping, not after model training.

## What breaks: common failure modes

- **Diacritic-flat transcripts, tone-flat model.** Transcribers dropped diacritics inconsistently and the model learned to omit them. Fix: audit tone marks in a batch review before continuing collection.
- **Speaker or prompt leakage across splits.** Same speaker, or for read speech the same prompt sentence, in train and test; error rate flatters. Fix: split by `speaker_id` and `prompt_id`, not by clip, and assert that neither crosses a split (see [Evaluation](#evaluation)).
- **Corpus-domain vs. deployment-domain gap.** Model trained on read speech, deployed on spontaneous WhatsApp voice notes; the error rate rises sharply. Fix: match training recording condition to deployment condition, or budget a domain-adaptation fine-tune.
- **Systematic dialect blindness.** Aggregate CER looks acceptable; a per-dialect breakdown shows one variety far above the average error. Fix: per-dialect evaluation is not optional; if your target deployment covers multiple varieties, the corpus needs to too.
- **Read-only test set.** The corpus mixes read and spontaneous speech, but the test set is mostly read sentences; the reported CER looks good and voice-note users get far worse. Fix: give each speech type its own test score (see [Read vs spontaneous speech](#read-vs-spontaneous)).
- **Speech type lost.** Read and spontaneous clips were merged without a `speech_type` field, so nobody can later tell which is which, balance the splits, or report per-type error. Fix: record the speech type from the collection task, at collection time.
- **Code-switching collapse.** Monolingual corpus, model fails immediately on real user code-switched input. Fix: include a proportion of code-switched examples in training, marked consistently.
- **Post-quantisation degradation on-device.** Fine-tuned in float16, deployed at INT8: accuracy drops sharply. Fix: measure at deployment precision from the start; see [compute-poor training](../compute-poor/index.md) for the quantisation discipline.
- **Gender or age imbalance in speaker mix.** Corpus skews to one demographic; model under-serves the others in deployment. Fix: recruit for balance at collection time, and track coarse speaker demographics where speakers chose to provide them.
