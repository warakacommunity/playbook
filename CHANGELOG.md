# Changelog

All notable changes to the AfriPlaybook are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). For a playbook, the major version changes when chapters are reorganised or advice is reversed, the minor version when chapters, templates, or languages are added, and the patch version for corrections.

## [Unreleased]

### Added

- Dataset Lifecycle expanded into a full chapter on sustainability, discoverability, and reuse: a landing page, Hosting and Preservation, Identifiers, Versions, and Catalogues, and Maintenance and Stewardship, with five new references.

- ASR chapter: a new section, Read vs spontaneous speech: choosing and partitioning, covering a five-point speech-type scale, choosing the mix from the deployment target, transcription budgeting, `speech_type`, `elicitation_style` and `source` fields, split and evaluation rules per speech type, and the extra work spontaneous speech brings. Two new failure modes (read-only test set, speech type lost), an interview/conversation elicitation style, a Speech type column and two rows (AfriVoices-KE, AfriSpeech-Dialog) in the corpus table, and nine new references.

- Speech Emotion Recognition chapter: the Akan AkaCE conversation corpus as a second African resource, speaker-profile and speech-type fields in the example record, a rule to keep acted and natural speech apart in splits and evaluation, a convention for when the words and the voice disagree, a new key point, two new failure modes, and one new reference.

- Speech-to-Speech Translation chapter: NaijaS2ST and BENYO-S2ST-Corpus-1 in the resources table, a short section on audio language models as a third option, translation direction as a third axis, a `source_accent` field, quality checks for augmented copies and accent coverage, a new key point, two new failure modes, and two new references.

- Text-to-Speech chapter: WAXAL's TTS corpus and AfroTTS as resources, a new section on speaking style and expressive data with `speech_type`, `style` and `emotion` tags, a rule to choose listeners who match the users, watermarking of released synthetic speech, a new key point, three new failure modes, and two new references.

- Image-Text chapter: two new sections on Building Image-Text Data. When the text is spoken covers spoken captions, image-prompted descriptions and image-grounded conversations (YFACC, BIG-C, WAXAL) with an example record. When the meaning needs both image and text covers memes and text-on-image posts, with separate text, image and combined labels, typed overlay text and grouping by template. Three new references.

### Changed

- Image-Text records aligned with the rest of the playbook: `image_file`, separate `language` and `script`, `source_text` for the original text of a translated pair, and the shared `contributors` field in place of `consent_ref`.

- Speech chapters made consistent: a shared `contributors` field (contributor code and consent text version, as read by the Legal and Consent export filter) in the ASR, SER, S2ST, Audio Understanding and Diarization records, `speaker_profile_release_consent` added to the SER record, S2ST fields renamed and explained (`source_speech_type`, `source_provenance`, durations), Audio Understanding `source` set to the controlled list with free text in `source_detail`, links to Audio quality control, Data Quality and Legal and Consent where missing, "split by speaker and by recording" used throughout, the TTS sample-rate line linked to Capture high, derive down, and the Speech overview linked to every chapter and shared topic, with STS renamed S2ST.

- The old Maintenance page is now Maintenance and Stewardship, and the release checklist names a steward.
- ASR chapter: rewrote the read and spontaneous speech definitions, trimmed the Recording pipeline introduction that repeated them, clarified "phonetically rich" and "phonetically balanced", removed a repeated sample-rate passage, and added speech type to the key points and the per-subgroup evaluation.

### Fixed

- References: the WAXAL (Diack et al., 2026) entry now matches version 4 of the paper (27 languages, a TTS corpus of about 247 hours with several voice actors per language).
- ASR chapter: the African Next Voices figure (18,000 hours, 24 languages, 7 countries) now cites its source, and WAXAL now cites its paper and its transcribed-hour count rather than a news article.

## [1.0.0] - 2026-09-28

First stable release of the playbook at <https://afriplaybook.waraka.org>.

### Added

- Foundations chapters: how to read and contribute, core principles, Before You Start, Project Management, Data Governance, Data Collection, Annotation Design, Data Quality, and Community.
- Task chapters for text classification, text generation, machine translation, speech recognition, text to speech, speaker diarization, speech emotion recognition, speech to speech translation, audio understanding, image data, image and text, OCR and document AI, sign language and video, and LLM-assisted data.
- Lifecycle chapters: documentation, evaluation and model building, dataset lifecycle, deployment, cross-language transfer, long-tail languages, legal and consent, and compute-poor training.
- Seven copy-ready templates: dataset search log, project charter, consent form, annotation guidelines, dataset card, model card, and evaluation script.
- Case studies, a glossary, a references list, and a tools index.
- Online editor that opens a pull request from the browser, with GitHub sign-in.
- Full-text search, a PDF of the whole playbook rebuilt on every deploy, and a citation page with CITATION.cff.
- Site interface in English, Hausa, Amharic, Swahili, French, and Portuguese.
- Machine-translated drafts of the Foundations chapters, templates, and glossary in Hausa, Swahili, and Amharic, marked for native review, with the script that produces them.
- Build-time resolution of chapter links per locale, so partly translated languages build.
- Machine-translation notice on chapters awaiting native review.
- All Contributors table and badge in the README.

### Changed

- Navigation regrouped into Contribute, Resources, and Community menus.
- Site moved to the afriplaybook.waraka.org subdomain.

### Removed

- Leftover MasakhaneHub branding from the interface translations.

[Unreleased]: https://github.com/warakacommunity/playbook/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/warakacommunity/playbook/releases/tag/v1.0.0
