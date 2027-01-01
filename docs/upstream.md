# Upstream integration notes

Status: implementation notes for the local `pawadol/dsh-speech-to-text-ru` package. The package exposes three q8 GigaAM engines and an external TinyASR INT4 provider while preserving the existing `speechToText` service contract.

## Why this belongs in the product

DSH's optional Voice input bundle needs a local recognizer while retaining offline inference. The GigaAM providers reuse the existing `speechToText` service and `sherpa-onnx-node` runtime; TinyASR uses the same registry contract through its own native CLI. The microphone UI, cancellation, settings and transcript insertion contracts remain unchanged.

The current implementation has these properties:

- GigaAM-v4 e2e CTC through `nemoCtc`, Russian and English, punctuation and capitalization.
- GigaAM-v4 e2e RNN-T through a separate NeMo transducer `encoder/decoder/joiner` pipeline, Russian and English.
- GigaAM-Multilingual-v2 e2e RNN-T through the same transducer pipeline, with 21 language codes and automatic mode.
- TinyASR INT4 through a local `tinyasr-cli`, with RU/EN/UK and automatic language hints.
- Only the q8 asset set is exposed: an INT8 CTC model or an INT8 RNN-T encoder with the matching decoder/joiner files.
- 16 kHz input with `featureDim: 64` for every GigaAM engine; TinyASR uses its own TZF feature pipeline.
- Revision-pinned Hugging Face assets with size and SHA-256 verification.
- Silero VAD segmentation, an authenticated loopback worker, bounded queues and idle reclamation.
- No GigaAM model weights are bundled in the npm package; each GigaAM provider downloads its own pinned asset set on demand. TinyASR binary, TZF model and VAD are external local files and are not bundled.

The official `ai-sage` `rnnt` branches contain PyTorch/Safetensors checkpoints. The package therefore uses pinned sherpa-compatible ONNX conversions rather than the incompatible `encoder + advance + SentencePiece` layout from other ONNX packages.

## Proposed change set for an official bundle

1. Add a package such as `packages/experimental/speech-to-text-gigaam/`, following the neighboring SenseVoice provider structure.
2. Port the provider to the monorepo's TypeScript and configuration conventions.
3. Extend `voice-input-bundle/cordis.patch.yml` with the provider row and keep the shipped default unless the maintainer chooses otherwise.
4. Update official bundle manifests, release installation manifests and third-party notices.
5. Add voice-input documentation in the required locales.

The community package remains a functional prototype; the port should preserve the service contract and safety guards rather than change the public API.

## Compatibility and risk

- No change to the `speechToText` service contract is required.
- The GigaAM native runtime is the same `sherpa-onnx-node` family already used by DSH speech providers; TinyASR is a separate GPL-3.0-or-later runtime.
- CTC and RNN-T native configurations are covered by dependency-free smoke tests.
- The worker guards too-short native decodes and validates language hints per engine before inference.
- Model downloads are the only network access; inference itself is local.
- A historical Windows CTC functional test confirmed direct decoding and the full worker + VAD path. Model-specific RNN-T results and broader language/long-recording evaluation should be recorded separately before making corpus-level quality claims.

## Current proof

The pinned CTC assets were downloaded and hash-verified, and `scripts/transcribe.mjs` plus the full worker + Silero VAD pipeline successfully transcribed a Russian test WAV with `sherpa-onnx-node` 1.13.8. The q8 manifest additionally pins the separate RNN-T encoder, decoder, joiner and token files for both RNN-T engines; see `runtime/assets.json` and `docs/model-assets.json` for exact revisions and checksums.

The TinyASR adapter was also run against the local Windows `tinyasr-cli.exe` with a synthetic one-second WAV. It exited 0 and returned `audioSeconds: 1` and `inferenceSeconds: 0.331`; no real-speech accuracy claim is made.
