# Upstream integration proposal

Status: historical community proposal for the original `almaziphone/dsh-speech-to-text-ru` repository. This fork, `pawadol/dsh-speech-to-text-ru`, now implements **GigaAM-v4 e2e CTC INT8** as a direct replacement for the proposal's original GigaAM-v3 model.

## Why this belongs in the product

DSH's optional Voice input bundle needs a local Russian recognizer while retaining offline inference. This provider reuses the existing `speechToText` service and `sherpa-onnx-node` runtime, so the microphone UI, preparation states, cancellation, settings and transcript insertion contracts remain unchanged.

The current implementation has these properties:

- GigaAM-v4 e2e CTC INT8 through `nemoCtc`, Russian and English, punctuation and capitalization.
- 16 kHz input with `featureDim: 64` for GigaAM and `featureDim: 80` for the Whisper fallback.
- Revision-pinned Hugging Face assets with size and SHA-256 verification.
- Silero VAD segmentation, an authenticated loopback worker, bounded queues and idle reclamation.
- No model weights bundled in the npm package; approximately 244 MB is downloaded on first preparation.

## Proposed change set for an official bundle

1. Add a package such as `packages/experimental/speech-to-text-gigaam/`, following the neighboring SenseVoice provider structure.
2. Port the provider to the monorepo's TypeScript and configuration conventions.
3. Extend `voice-input-bundle/cordis.patch.yml` with the provider row and keep the shipped default unless the maintainer chooses otherwise.
4. Update official bundle manifests, release installation manifests and third-party notices.
5. Add voice-input documentation in the required locales.

The community package remains a functional prototype; the port should preserve the service contract and safety guards rather than change the public API.

## Compatibility and risk

- No change to the `speechToText` service contract is required.
- The native runtime is the same `sherpa-onnx-node` family already used by DSH speech providers.
- The worker guards too-short native decodes and never forwards literal `auto` to Whisper.
- Model downloads are the only network access; inference itself is local.
- Real v4 validation on Windows confirmed direct decoding and the full worker + VAD path. Broader language and long-recording evaluation remains necessary before making corpus-level quality claims.

## Current proof

The fork was created through the authenticated GitHub browser and cloned locally. Its pinned v4 assets were downloaded and hash-verified. `scripts/transcribe.mjs` and the full worker + Silero VAD pipeline both transcribed the same Russian test WAV successfully with `sherpa-onnx-node` 1.13.8.
