# dsh-speech-to-text-ru

**Local Russian and English speech recognition for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) voice input.**

This fork updates the original `almaziphone/dsh-speech-to-text-ru` provider to **GigaAM-v4 e2e CTC INT8**. It uses the existing `sherpa-onnx` NeMo CTC path, with 64 mel bins, punctuation, capitalization and number formatting. Whisper Small remains available as a multilingual fallback. Audio is processed locally and never leaves the machine.

## Highlights

| | |
|---|---|
| Model | GigaAM-v4 **e2e CTC INT8**, Russian and English |
| Runtime | `sherpa-onnx-node` 1.13.8, CPU, NeMo CTC |
| Download | 242.1 MB model + 843 B tokens + 1.8 MB Silero VAD — about **244 MB** |
| Integrity | Hugging Face revision, byte size and SHA-256 are pinned and verified |
| Languages | `ru`, `en`, `auto`; the CTC model has no separate language-conditioning option |
| Privacy | Offline inference; no API keys or telemetry |
| Platforms | Where DSH and the native `sherpa-onnx` package support the platform |

## Requirements

- **DeepSeek Harness 0.4.0-rc.1**; the manifest declares `engines.dsh: ^0.4.0-rc.1`.
- Node.js 20 or newer for standalone development.
- The pinned `sherpa-onnx-node` dependency or the copy shipped with DSH.
- Network access for the first model download; later use is offline.

## Install

1. Enable the built-in **Voice input** bundle first so the `speechToText` service exists.
2. In **Plugins → Add plugin**, select this checkout, or install from the CLI:

   ```bash
   dsh plugin --profile <profile> add /absolute/path/to/dsh-speech-to-text-ru
   ```

   A GitHub install uses `github:pawadol/dsh-speech-to-text-ru`.
3. Open **Settings → Voice input** and select **GigaAM-v4 · RU (int8)** if it is not already selected.

The provider row is inserted by `cordis.patch.yml`; it must be composed after the voice-input bundle.

## Distribution

| Source | Command |
|---|---|
| Local checkout | `dsh plugin --profile desktop add /path/to/checkout` |
| GitHub fork | `dsh plugin --profile desktop add github:pawadol/dsh-speech-to-text-ru` |
| Release tarball | `dsh plugin --profile desktop add ./dsh-speech-to-text-ru-0.2.0.tgz` |
| npm registry | `dsh plugin --profile desktop add dsh-speech-to-text-ru` after publication |

Model weights are **not** bundled: the pinned GigaAM-v4 INT8 weights, tokens and Silero VAD — about **244 MB** together — are downloaded once at first preparation and verified against their SHA-256 hashes.

Maintainers can publish with:

```bash
npm publish --access public
gh release create v0.2.0 --generate-notes dsh-speech-to-text-ru-0.2.0.tgz
```

## First use

The default cache is `~/.dsh/speech-to-text/gigaam-ru/`:

```text
models/gigaam-v4/model.int8.onnx    242 080 937 B
models/gigaam-v4/tokens.txt             843 B
models/silero/silero_vad.onnx     1 807 522 B
```

Use **Download and prepare** in Voice input settings, or start a recording. Existing caches are checked without downloading.

For offline deployment, copy a verified cache or set `modelDirectory` and `vadModelPath` to absolute paths. `modelOrigin` can restrict downloads to one Hugging Face-compatible mirror.

## Configuration

Override the `speech-to-text-gigaam` row in the profile patch:

```yaml
- id: speech-to-text-gigaam
  config:
    threads: 2
    precision: int8
    engine: gigaam-ctc
    idleTimeoutMs: 300000
    # modelDirectory: /absolute/path/to/models/gigaam-v4
    # vadModelPath: /absolute/path/to/silero_vad.onnx
    # modelOrigin: https://hf-mirror.com
```

| Key | Default | Meaning |
|---|---|---|
| `providerId` | `gigaam-ru` | Provider identifier |
| `engine` | `gigaam-ctc` | `gigaam-ctc` or `whisper` |
| `precision` | `int8` | Only pinned INT8 assets are currently available |
| `threads` | `2` | Native CPU threads |
| `dataRoot` | `~/.dsh/speech-to-text/gigaam-ru` | Model cache root |
| `segmentSeconds` | `30` | Maximum Silero VAD segment duration |
| `idleTimeoutMs` | `300000` | Stop the worker after inactivity; `0` keeps it resident |
| `maxPending`, `inferenceTimeoutMs`, `prepareTimeoutMs` | `4`, `120000`, `3600000` | Queue and deadline bounds |

The service default is set on the `speech-to-text` row with `defaultProvider: gigaam-ru` and `language: ru`.

## Engines and languages

- **`gigaam-ctc`** — GigaAM-v4 e2e CTC INT8 through `nemoCtc`, with `featureDim: 64`. It supports Russian and English and emits punctuation and capitalization. Language hints are accepted for selector compatibility but are not forwarded because this export has no language-conditioning option.
- **`whisper`** — Whisper Small INT8 multilingual fallback with `featureDim: 80`. Use `ru`, `en` or `auto`; the provider maps `auto` to the empty string because the literal `auto` is rejected by native sherpa-onnx.

## Validation

On Windows x64 with Node 26.14.0 and `sherpa-onnx-node` 1.13.8, the pinned model was downloaded and its SHA-256 verified. A Russian 11.29-second sample produced:

```text
Ничьих, не требуя похвал, Счастлив уж я надеждый сладкой, Что дева с трепетом любви
Посмотрит, может быть, украдкой, На песни грешные мои. У лукоморья дуб зелёный
```

Direct decode took 0.768 s; the full worker + Silero VAD path took 0.852 s. This is a functional smoke test, not a corpus WER benchmark. See [docs/asr-validation.md](docs/asr-validation.md) and [docs/model-assets.json](docs/model-assets.json).

## Development

```bash
npm install
node --test test/smoke.test.mjs
npm pack
node scripts/transcribe.mjs --wav samples/16k.wav --model-dir ~/.dsh/speech-to-text/gigaam-ru/models --json
```

The smoke tests do not download models or load the native addon. Real inference requires the pinned assets.

## Credits and licenses

- Original provider: [almaziphone/dsh-speech-to-text-ru](https://github.com/almaziphone/dsh-speech-to-text-ru), MIT.
- GigaAM-v4: SaluteDevices / Sber, MIT; original weights are from [ai-sage/GigaAM-v4](https://huggingface.co/ai-sage/GigaAM-v4).
- INT8 ONNX export: [ai-babai/gigaam-v4-onnx](https://huggingface.co/ai-babai/gigaam-v4-onnx), pinned revision `d39e2a200f596315acef7003d246b65a73e9a327`.
- `sherpa-onnx`: Apache-2.0; Silero VAD: MIT; Whisper fallback assets: their upstream licenses.
- This fork: MIT, see [LICENSE](LICENSE).

Русская документация: [README.ru.md](README.ru.md).
