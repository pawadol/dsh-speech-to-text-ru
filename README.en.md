# dsh-speech-to-text-ru

**Local speech recognition for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) voice input.**

This fork updates the original `almaziphone/dsh-speech-to-text-ru` provider to three offline GigaAM engines with one weight variant, **q8**: GigaAM-v4 e2e CTC, GigaAM-v4 e2e RNN-T and GigaAM-Multilingual-v2 e2e RNN-T, and adds local **TinyASR INT4** through a native CLI. GigaAM uses `sherpa-onnx` with 64 mel bins; TinyASR uses its own TZF runtime. Audio is processed locally and never leaves the machine.

## Highlights

| | |
|---|---|
| Models | `gigaam-ctc`, `gigaam-v4-rnnt`, `gigaam-multilingual-v2`, `tinyasr` |
| Weight variant | GigaAM: only `q8`; TinyASR: `int4` (TZF) |
| Runtime | GigaAM: `sherpa-onnx-node` 1.13.8; TinyASR: local `tinyasr-cli`, CPU |
| Native pipeline | NeMo CTC/transducer for GigaAM; separate `tinyasr-cli` with its own Silero VAD for TinyASR |
| CTC download | 242.1 MB model + 843 B tokens + 1.8 MB Silero VAD — about **244 MB** |
| Integrity | Hugging Face revision, byte size and SHA-256 are pinned and verified for every file |
| Languages | GigaAM v4: `ru`, `en`, `auto`; Multilingual-v2: 21 languages and `auto`; TinyASR: `ru`, `en`, `uk`, `auto`, `auto-uk` |
| Privacy | Offline inference; no API keys or telemetry |
| Platforms | Where DSH and the native `sherpa-onnx` package support the platform |

## Requirements

- **DeepSeek Harness 0.4.0-rc.1**; the manifest declares `engines.dsh: ^0.4.0-rc.1`.
- Node.js 20 or newer for independent development.
- The pinned `sherpa-onnx-node` dependency or the runtime bundled with DSH.
- Network access for the first GigaAM model download; recognition then works offline.
- TinyASR requires a local `tinyasr-cli`, INT4 TZF model and Silero VAD; the package does not download or include them.
- TinyASR and its models are GPL-3.0-or-later; Silero VAD is MIT.

## Installation

1. Enable the shipped **Voice input** bundle first so the `speechToText` service exists.
2. In **Plugins → Add plugin**, choose this checkout or install through the CLI:

   ```bash
   dsh plugin --profile <profile> add /absolute/path/to/dsh-speech-to-text-ru
   ```

   Use `github:pawadol/dsh-speech-to-text-ru` for a GitHub installation.
3. Open **Settings → Voice input** and select one of the four providers:
   **GigaAM-v4 CTC · RU/EN (q8)**, **GigaAM-v4 RNN-T · RU/EN (q8)** or
   **GigaAM Multilingual-v2 RNN-T · 21 languages (q8)**, **TinyASR · RU/EN/UK (INT4)**.

The provider row is added through `cordis.patch.yml` and must be applied after the voice-input bundle. The automatic fallback order remains `autoOrder: [deepseek-asr, sensevoice-local]`.

The plugin registers **three GigaAM providers and one TinyASR provider** in the voice-input list. With the default configuration their IDs are `gigaam-ru`, `gigaam-ru-rnnt`, `gigaam-multilingual-v2` and `tinyasr-ru-int4`. Each provider has its own cache; selecting one does not download the others. TinyASR does not change the service `defaultProvider` or `autoOrder`.

## Distribution

| Source | Command |
|---|---|
| Local checkout | `dsh plugin --profile desktop add /path/to/checkout` |
| GitHub fork | `dsh plugin --profile desktop add github:pawadol/dsh-speech-to-text-ru` |
| Release archive | `dsh plugin --profile desktop add ./dsh-speech-to-text-ru-1.3.0.tgz` |
| npm | `dsh plugin --profile desktop add dsh-speech-to-text-ru` after publication |

GigaAM model weights are **not included** in the package. The pinned ONNX files, tokens and Silero VAD are downloaded once during preparation and verified with SHA-256. CTC downloads about **244 MB** by default; RNN-T providers have their own larger caches. The TinyASR binary, TZF model and VAD are also **not included**: set their local absolute paths in the `tinyasr-speech-to-text` row. Local TinyASR sizes and hashes are listed in `docs/model-assets.json`.

Publication:

```bash
npm publish --access public
gh release create v1.3.0 --generate-notes dsh-speech-to-text-ru-1.3.0.tgz
```

## Models and native pipeline

Only `precision: q8` is available. CTC uses `model.int8.onnx` through `nemoCtc`. Both RNN-T engines use separate `encoder.int8.onnx`, `decoder.onnx`, `joiner.onnx` and `tokens.txt` through `modelType: "nemo_transducer"` and `decodingMethod: "greedy_search"`.

| Engine | Original model | Pinned ONNX export |
|---|---|---|
| `gigaam-ctc` | `ai-sage/GigaAM-v4` | `ai-babai/gigaam-v4-onnx`, revision `b383b237364db47ff2e0682cde51be5396c97b7b` |
| `gigaam-v4-rnnt` | `ai-sage/GigaAM-v4`, `rnnt` | `csukuangfj/sherpa-onnx-nemo-transducer-punct-giga-am-v4-ru-en-2026-11-28`, revision `963201ca6ea635f0c37efa8b1d1ab62f9b47cdb1` |
| `gigaam-multilingual-v2` | `ai-sage/GigaAM-Multilingual-v2`, `rnnt` | `mercxry/sherpa-onnx-gigaam-multilingual-v2-e2e-int8`, revision `9a5fe011966fc4a9292e800bd00522a9ebb75de0` |

The official `ai-sage` `rnnt` branches contain PyTorch/Safetensors checkpoints, so the plugin uses pinned ONNX conversions rather than attempting to load PyTorch weights directly. Full sizes and SHA-256 values are in [docs/model-assets.json](docs/model-assets.json).

## TinyASR INT4

TinyASR is a separate `tinyasr-ru-int4` provider. It does not use `sherpa-onnx` or the outer GigaAM VAD segmentation. The adapter validates canonical 16 kHz mono PCM16 WAV, decompresses local `.gz` model files once into `cacheDir`, and runs `tinyasr-cli` with bounded output, a timeout and cancellation.

```yaml
- id: tinyasr-speech-to-text
  config:
    providerId: tinyasr-ru-int4
    engine: tinyasr
    precision: int4
    binary: /absolute/path/to/tinyasr-cli
    model: /absolute/path/to/tinyasr.tzf.gz
    vad: /absolute/path/to/silero_vad.onnx.gz
    cacheDir: /absolute/path/to/tinyasr-cache
```

This local fork's patch defaults to the Windows paths of the current `C:/Users/AI/tinyasr` checkout; override `binary`, `model` and `vad` on another machine. A profile override for the same row replaces the package configuration wholesale, so the override must restate every required `binary`, `model`, `vad` and, if needed, `cacheDir`. The binary and models are not packed into the npm archive; TinyASR and its models are GPL-3.0-or-later.

Supported hints are `ru`, `en`, `uk`, `auto` (default `ru,en`) and `auto-uk` (adds `uk`). TinyASR performs VAD inside its native runtime.

## First run

The default cache is `~/.dsh/speech-to-text/gigaam-ru/`:

```text
models/gigaam-v4/model.int8.onnx             242 080 937 B
models/gigaam-v4/tokens.txt                      843 B
models/gigaam-v4-rnnt/encoder.int8.onnx      240 077 125 B
models/gigaam-v4-rnnt/decoder.onnx             4 600 143 B
models/gigaam-v4-rnnt/joiner.onnx              2 712 927 B
models/gigaam-v4-rnnt/tokens.txt                 9 982 B
models/gigaam-multilingual-v2/encoder.int8.onnx 777 709 751 B
models/gigaam-multilingual-v2/decoder.onnx       8 442 683 B
models/gigaam-multilingual-v2/joiner.onnx        6 895 150 B
models/gigaam-multilingual-v2/tokens.txt        40 401 B
models/silero/silero_vad.onnx                 1 807 522 B
```

Select a provider in the list and click **Download and prepare** in voice-input settings or start a recording. An existing cache is checked without downloading.

For offline installation, copy a verified cache or specify absolute `modelDirectory` and `vadModelPath`. `modelOrigin` can restrict downloads to one explicit mirror.

## Configuration

Override the `speech-to-text-gigaam` row in the profile patch:

```yaml
- id: speech-to-text-gigaam
  config:
    dataRoot: !!js dshHomePath('speech-to-text', 'gigaam-ru')
    threads: 2
    precision: q8
    engine: gigaam-ctc
    idleTimeoutMs: 300000
    # modelDirectory: /absolute/path/to/models/gigaam-v4
    # vadModelPath: /absolute/path/to/silero_vad.onnx
    # modelOrigin: https://hf-mirror.com
```

| Key | Default | Values |
|---|---|---|
| `providerId` | `gigaam-ru` | Base CTC provider ID; the other providers have fixed IDs |
| `engine` | `gigaam-ctc` | Base configuration engine; all three engines are registered in the list |
| `precision` | `q8` | The only supported variant; `int8` is accepted as a compatible alias |
| `threads` | `2` | CPU threads |
| `dataRoot` | `~/.dsh/speech-to-text/gigaam-ru` | Model cache root |
| `segmentSeconds` | `30` | Maximum Silero VAD segment duration |
| `idleTimeoutMs` | `300000` | Stop the worker after idle; `0` keeps it running |
| `maxPending`, `inferenceTimeoutMs`, `prepareTimeoutMs` | `4`, `120000`, `3600000` | Queue and timeouts |

The service default is set by the `speech-to-text` row: `defaultProvider: gigaam-ru`, `language: ru`.

## Engine and languages

- **`gigaam-ctc`** — GigaAM-v4 e2e CTC through `nemoCtc` and `featureDim: 64`. Russian and English are supported, with punctuation and capitalization.
- **`gigaam-v4-rnnt`** — GigaAM-v4 e2e RNN-T with the same RU/EN languages through separate transducer graphs.
- **`gigaam-multilingual-v2`** — GigaAM-Multilingual-v2 e2e RNN-T for 21 languages and automatic mode. Language conditioning is fixed to `auto` in the encoder; selector hints are validated but are not forwarded to the native model.
- **`tinyasr`** — local `tinyasr-cli` with an INT4 TZF model. Language hints are passed to `--lang` as one code or a list such as `ru,en[,uk]`.

Unsupported language hints for v4 are rejected before native inference. Multilingual-v2 accepts only its 21 language codes and `auto`.

## Validation

Smoke tests do not download models or load the native addon; they check GigaAM and TinyASR configurations, registrations, language policy and the manifest. On Windows x64 with `sherpa-onnx-node` 1.13.8, all three q8 engines passed native load/decode on one Russian WAV. The local TinyASR CLI also passed an adapter smoke test on a synthetic WAV: exit 0, `audioSeconds: 1`, `inferenceSeconds: 0.331`; this is not an accuracy benchmark. See [docs/asr-validation.md](docs/asr-validation.md) for details.

## Development

```bash
npm install
node --test test/smoke.test.mjs
npm pack
node scripts/transcribe.mjs --wav samples/16k.wav --model-dir ~/.dsh/speech-to-text/gigaam-ru/models --precision q8 --json
node scripts/transcribe.mjs --wav samples/16k.wav --model-dir ~/.dsh/speech-to-text/gigaam-ru/models --engine gigaam-v4-rnnt --precision q8 --json
```

Real inference requires the pinned assets and a canonical 16 kHz mono PCM16 WAV.

## Acknowledgements and licenses

- Original provider: [almaziphone/dsh-speech-to-text-ru](https://github.com/almaziphone/dsh-speech-to-text-ru), MIT.
- GigaAM: SaluteDevices / Sber, MIT; original models are [ai-sage/GigaAM-v4](https://huggingface.co/ai-sage/GigaAM-v4) and [ai-sage/GigaAM-Multilingual-v2](https://huggingface.co/ai-sage/GigaAM-Multilingual-v2).
- ONNX exports: [ai-babai/gigaam-v4-onnx](https://huggingface.co/ai-babai/gigaam-v4-onnx), [csukuangfj RNN-T export](https://huggingface.co/csukuangfj/sherpa-onnx-nemo-transducer-punct-giga-am-v4-ru-en-2026-11-28) and [mercxry Multilingual-v2 export](https://huggingface.co/mercxry/sherpa-onnx-gigaam-multilingual-v2-e2e-int8).
- `sherpa-onnx`: Apache-2.0; Silero VAD: MIT.
- TinyASR: [dkaraush/tinyasr](https://github.com/dkaraush/tinyasr), GPL-3.0-or-later; the native binary and models are external local assets and are not included in the package.
- This fork: MIT, see [LICENSE](LICENSE).

Russian documentation: [README.md](README.md).
