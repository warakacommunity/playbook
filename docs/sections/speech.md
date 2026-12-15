---
title: Speech
sidebar_label: Overview
ready: true
last_update:
  date: 2026-11-26
  author: Idris Abdulmumin
---

# Speech

Collecting and labelling audio for African languages. The tasks below share the same
recording, consent and quality groundwork; they differ in what is produced from the audio.

## Shared across speech data

- [Speaker recruitment, consent & voice rights](../legal-consent/index.md): one entry per contributor in a versioned consent register, and a `contributors` field on every record
- Recording setup & environment (device, microphone, background noise, [capture processing](../asr/audio-quality-control.md#decide-the-corpus-purpose-first)): decide first whether the corpus is for robust ASR or clean TTS
- [Capture-time feedback](../asr/index.md#give-feedback-while-the-speaker-can-still-re-record): show input level and actionable clipping, low-input and silence warnings while re-recording is still possible
- [Audio formats, sample rates & file standards](../asr/index.md#capture-high-derive-down): archive the original at a high rate, derive training copies (16 kHz for ASR, 22.05 or 24 kHz for TTS)
- [Audio quality control](../asr/audio-quality-control.md) (duration, clipping, loudness, SNR, silence, and what to do when a check fails)
- [Transcription conventions](../asr/index.md#distinctive-annotation-transcription-is-the-hard-part) (orthography, code-switching, disfluencies)
- [Metadata](../asr/index.md#what-the-data-looks-like) (speaker, device, environment, locale): every speech chapter uses the same core fields as the ASR manifest (`audio_filepath`, `language`, `duration`, `speaker_id`, `speech_type`, `source`, `contributors`)
- [Licensing & ethical handling of voices](../legal-consent/index.md#purpose-limitation-and-downstream-use)
- Splits: keep each speaker and each recording in only one of train, validation or test
- [Optional speaker profiles](../legal-consent/index.md#purpose-limitation-and-downstream-use): nothing preselected, coarse fields, separate consent before release

## Tasks
- **[ASR (Automatic Speech Recognition)](../asr/index.md)**: transcription, multilingual ASR, code-switching
- **[TTS (Text-to-Speech)](../text-to-speech/index.md)**: single-speaker, multi-speaker, expressive TTS
- **[Speech-to-Speech Translation (S2ST)](../speech-to-speech-translation/index.md)**: cascaded, direct and audio-language-model translation across languages
- **[Audio Understanding](../audio-understanding/index.md)**: audio classification, sound event detection
- **[Speech Emotion Recognition](../speech-emotion-recognition/index.md)**: emotion labels from the voice, with disagreement kept
- **[Speaker Diarization](../speaker-diarization/index.md)**: who spoke when, including overlap
