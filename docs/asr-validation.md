# GigaAM-v4 CTC E2E INT8 validation

**Verdict: use `GigaAM-v4 e2e CTC INT8` as the direct replacement for the previous GigaAM-v3 CTC engine.** It keeps the same `nemoCtc` loader but requires `featureDim: 64` and the matching v4 tokens file.

Validated on 2026-12-30 on Windows x64 with Node 26.14.0 and `sherpa-onnx-node` 1.13.8.

## 1. Runtime and assets

| File | Bytes | SHA-256 |
|---|---:|---|
| `model.int8.onnx` | 242 080 937 | `0f61ec8ca69517cb68e24531c5000053b80ab84cf7071cc294571edfae493462` |
| `tokens.txt` | 843 | `c6a37fab667d53c37e66835c90083808daa116c3993c5e93ce518b5a3896de6e` |
| `silero_vad.onnx` | 1 807 522 | `a35ebf52fd3ce5f1469b2a36158dba761bc47b973ea3382b3186ca15b1f5af28` |

Model and tokens come from `ai-babai/gigaam-v4-onnx`, revision `d39e2a200f596315acef7003d246b65a73e9a327`, directory `ctc-e2e`. The downloaded files were hashed locally and matched the values above.

## 2. Native configuration

```js
const recognizer = new sherpa.OfflineRecognizer({
  featConfig: { sampleRate: 16000, featureDim: 64 },
  modelConfig: {
    nemoCtc: { model: '<models>/gigaam-v4/model.int8.onnx' },
    tokens: '<models>/gigaam-v4/tokens.txt',
    numThreads: 2,
    provider: 'cpu',
    debug: 0
  }
});
```

The e2e head provides punctuation, capitalization and number formatting. The model supports Russian and English but has no language-conditioning field in the NeMo CTC configuration.

## 3. Functional inference

Test input: the public Russian `example.wav` from `csukuangfj/sherpa-onnx-nemo-transducer-punct-giga-am-v4-ru-en-2026-11-28`, 11.29 seconds, 16 kHz mono PCM16.

| Path | Result |
|---|---|
| Direct `OfflineRecognizer` decode | 0.768 s, RTF 0.068 |
| Full worker + Silero VAD | 0.852 s |
| Model load in the direct test | 3.447 s |

Both paths returned:

```text
Ничьих, не требуя похвал, Счастлив уж я надеждый сладкой, Что дева с трепетом любви Посмотрит, может быть, украдкой, На песни грешные мои. У лукоморья дуб зелёный
```

This demonstrates model loading, native decoding, WAV handling and VAD integration. It is not a corpus accuracy benchmark; no WER claim is made.

## 4. Safety invariants

- Never decode fewer than 160 samples; the native runtime can abort on too-short input.
- Keep the input canonical 16 kHz mono PCM16 WAV.
- For Whisper, map `auto` to `""`; never forward the literal `auto`.
- Keep model and tokens from the same pinned revision.
- Verify size and SHA-256 before using managed cache files.

## 5. Reproduce

```bash
npm install
node scripts/transcribe.mjs \
  --wav /path/to/example.wav \
  --model-dir /path/to/models \
  --engine gigaam-ctc \
  --threads 2 \
  --json
node --test test/smoke.test.mjs
```

The expected cache layout is `models/gigaam-v4/model.int8.onnx`, `models/gigaam-v4/tokens.txt` and `models/silero/silero_vad.onnx`.

## 6. Remaining limits

- Only one Russian functional sample was run; English and long dictation still need separate evaluation.
- Punctuation and capitalization are model output, not a guarantee of correctness.
- Performance numbers are specific to this Windows machine and should not be generalized to other platforms.
