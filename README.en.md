# dsh-speech-to-text-ru

**Local Russian and English speech recognition for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) voice input.**

This fork updates the original `almaziphone/dsh-speech-to-text-ru` provider to **GigaAM-v4 e2e CTC**. It uses the `sherpa-onnx` NeMo CTC path with 64 mel bins, punctuation, capitalization and number formatting. Four weight variants are available: **INT8, INT4, FP16 storage and FP32**. Audio is processed locally and never leaves the machine.

## Highlights

| | |
|---|---|
| Model | GigaAM-v4 **e2e CTC**, Russian and English |
| Variants | `int8` (default), `int4`, `fp16`, `fp32` |
| Runtime | `sherpa-onnx-node` 1.13.8, CPU, NeMo CTC |
| Default download | 242.1 MB model + 843 B tokens + 1.8 MB Silero VAD — about **244 MB** |
| Integrity | Hugging Face revision, byte size and SHA-256 are pinned and verified |
| Languages | `ru`, `en`, `auto`; the CTC model has no separate language-conditioning option |
| Privacy | Offline inference; no API keys or telemetry |
| Platforms | Where DSH and the native `sherpa-onnx` package support the platform |

## Requirements

- **DeepSeek Harness 0.4.0-rc.1**; the manifest declares `engines.dsh: ^0.4.0-rc.1`.
- Node.js 20 or newer for independent development.
- The pinned `sherpa-onnx-node` dependency or the runtime bundled with DSH.
- Network access for the first model download; recognition then works offline.

## Installation

1. Enable the shipped **Voice input** bundle first so the `speechToText` service exists.
2. In **Plugins → Add plugin**, choose this checkout or install through the CLI:

   ```bash
   dsh plugin --profile <profile> add /absolute/path/to/dsh-speech-to-text-ru
   ```

   Use `github:pawadol/dsh-speech-to-text-ru` for a GitHub installation.
3. Open **Settings → Voice input** and select **GigaAM-v4 · RU (int8)** if it is not already selected.

The provider row is added through `cordis.patch.yml` and must be applied after the voice-input bundle. The automatic fallback order remains `autoOrder: [deepseek-asr, sensevoice-local]`.

## Distribution

| Source | Command |
|---|---|
| Local checkout | `dsh plugin --profile desktop add /path/to/checkout` |
| GitHub fork | `dsh plugin --profile desktop add github:pawadol/dsh-speech-to-text-ru` |
| Release archive | `dsh plugin --profile desktop add ./dsh-speech-to-text-ru-1.1.0.tgz` |
| npm | `dsh plugin --profile desktop add dsh-speech-to-text-ru` after publication |

Model weights are **not included** in the package. The pinned GigaAM-v4 CTC weights, tokens and Silero VAD are downloaded once during preparation and verified with SHA-256. The default download is about **244 MB**; FP32 requires about **954 MB**.

Publication:

```bash
npm publish --access public
gh release create v1.1.0 --generate-notes dsh-speech-to-text-ru-1.1.0.tgz
```

## Model variants

All files come from one pinned revision, `b383b237364db47ff2e0682cde51be5396c97b7b`, of [ai-babai/gigaam-v4-onnx](https://huggingface.co/ai-babai/gigaam-v4-onnx). The tokenizer is shared by every variant.

| `precision` | File | Bytes | SHA-256 |
|---|---|---:|---|
| `int8` | `model.int8.onnx` | 242,080,937 | `0f61ec8ca69517cb68e24531c5000053b80ab84cf7071cc294571edfae493462` |
| `int4` | `model.int4.onnx` | 151,972,923 | `35670961667f8cd01a02a07245384225d993e86591688b37d2c2a722c92db220` |
| `fp16` | `model.fp16.onnx` | 487,691,905 | `4471c8b3b0c4001e3b566d3383a5e8c15bd4695ae1d7477296815a7aaeebb420` |
| `fp32` | `model.onnx` | 951,667,986 | `54813114c35d0ad889629b972b2dfd1837b41ddaf845fb69b5e75eba9f0d90e8` |

FP16 is a storage variant: upstream casts selected tensors to FP32 for CPU inference. Selecting `precision` does not change the audio format, languages or native frontend.

## First run

The default cache is `~/.dsh/speech-to-text/gigaam-ru/`:

```text
models/gigaam-v4/model.int8.onnx    242 080 937 B   # for int8
models/gigaam-v4/tokens.txt             843 B
models/silero/silero_vad.onnx     1 807 522 B
```

For another `precision`, the corresponding filename from the table is used instead of `model.int8.onnx`. Click **Download and prepare** in voice-input settings or start a recording. An existing cache is checked without downloading.

For offline installation, copy a verified cache or specify absolute `modelDirectory` and `vadModelPath`. `modelOrigin` can restrict downloads to one explicit mirror.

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

| Key | Default | Values |
|---|---|---|
| `providerId` | `gigaam-ru` | Provider identifier |
| `engine` | `gigaam-ctc` | The only supported engine |
| `precision` | `int8` | `int8`, `int4`, `fp16` or `fp32` |
| `threads` | `2` | CPU threads |
| `dataRoot` | `~/.dsh/speech-to-text/gigaam-ru` | Model cache root |
| `segmentSeconds` | `30` | Maximum Silero VAD segment duration |
| `idleTimeoutMs` | `300000` | Stop the worker after idle; `0` keeps it running |
| `maxPending`, `inferenceTimeoutMs`, `prepareTimeoutMs` | `4`, `120000`, `3600000` | Queue and timeouts |

The service default is set by the `speech-to-text` row: `defaultProvider: gigaam-ru`, `language: ru`.

## Engine and languages

- **`gigaam-ctc`** — GigaAM-v4 e2e CTC through `nemoCtc` and `featureDim: 64`. Russian and English are supported, with punctuation and capitalization. Language hints are retained for selector compatibility but are not forwarded to the model because this export has no language conditioning.
- `precision` selects weights, not a separate engine. Every variant uses the same offline CTC pipeline and shared `tokens.txt`.

## Validation

On Windows x64 with Node 26.14.0 and `sherpa-onnx-node` 1.13.8, the INT8 model was downloaded and its SHA-256 verified. A Russian recording of 11.29 seconds produced:

```text
Ничьих, не требуя похвал, Счастлив уж я надеждый сладкой, Что дева с трепетом любви
Посмотрит, может быть, украдкой, На песни грешные мои. У лукоморья дуб зелёный
```

Direct decoding took 0.768 seconds; the complete worker + Silero VAD pipeline took 0.852 seconds. This is a functional INT8 smoke test, not a corpus WER benchmark. The manifest pins sizes and SHA-256 for the other variants; native inference for those variants must be checked separately on the target platform. See [docs/asr-validation.md](docs/asr-validation.md) and [docs/model-assets.json](docs/model-assets.json).

## Development

```bash
npm install
node --test test/smoke.test.mjs
npm pack
node scripts/transcribe.mjs --wav samples/16k.wav --model-dir ~/.dsh/speech-to-text/gigaam-ru/models --precision int8 --json
```

Smoke tests do not download models or load the native addon. Real inference requires the pinned assets.

## Acknowledgements and licenses

- Original provider: [almaziphone/dsh-speech-to-text-ru](https://github.com/almaziphone/dsh-speech-to-text-ru), MIT.
- GigaAM-v4: SaluteDevices / Sber, MIT; original weights are [ai-sage/GigaAM-v4](https://huggingface.co/ai-sage/GigaAM-v4).
- ONNX export: [ai-babai/gigaam-v4-onnx](https://huggingface.co/ai-babai/gigaam-v4-onnx), revision `b383b237364db47ff2e0682cde51be5396c97b7b`.
- `sherpa-onnx`: Apache-2.0; Silero VAD: MIT.
- This fork: MIT, see [LICENSE](LICENSE).

Russian documentation: [README.md](README.md).
