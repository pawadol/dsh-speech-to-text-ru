# dsh-speech-to-text-ru

**Локальное распознавание речи для голосового ввода [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).**

Этот форк обновляет исходный `almaziphone/dsh-speech-to-text-ru` до трёх офлайн GigaAM-движков с одним вариантом весов **q8**: GigaAM-v4 e2e CTC, GigaAM-v4 e2e RNN-T и GigaAM-Multilingual-v2 e2e RNN-T, и добавляет локальный **TinyASR INT4** через native CLI. GigaAM использует `sherpa-onnx` с 64 mel bins; TinyASR использует собственный TZF runtime. Аудио обрабатывается локально и никуда не отправляется.

## Что внутри

| | |
|---|---|
| Модели | `gigaam-ctc`, `gigaam-v4-rnnt`, `gigaam-multilingual-v2`, `tinyasr` |
| Вариант весов | GigaAM: только `q8`; TinyASR: `int4` (TZF) |
| Рантайм | GigaAM: `sherpa-onnx-node` 1.13.8; TinyASR: локальный `tinyasr-cli`, CPU |
| Native pipeline | NeMo CTC/transducer для GigaAM; отдельный `tinyasr-cli` с собственным Silero VAD для TinyASR |
| Загрузка CTC | 242,1 МБ модель + 843 Б токены + 1,8 МБ Silero VAD — около **244 МБ** |
| Целостность | Закреплены ревизия Hugging Face, размер и SHA-256 каждого файла |
| Языки | GigaAM v4: `ru`, `en`, `auto`; Multilingual-v2: 21 язык и `auto`; TinyASR: `ru`, `en`, `uk`, `auto`, `auto-uk` |
| Приватность | Офлайн-инференс, без API-ключей и телеметрии |
| Платформы | Там, где DSH и нативный `sherpa-onnx` поддерживают платформу |

## Требования

- **DeepSeek Harness 0.4.0-rc.1**; в манифесте объявлено `engines.dsh: ^0.4.0-rc.1`.
- Node.js 20 или новее для независимой разработки.
- Закреплённая зависимость `sherpa-onnx-node` или рантайм, встроенный в DSH.
- Сеть для первого скачивания GigaAM-модели; дальше распознавание работает офлайн.
- Для TinyASR нужны локальные `tinyasr-cli`, INT4 TZF-модель и Silero VAD; пакет их не скачивает и не включает.
- TinyASR и его модели имеют лицензию GPL-3.0-or-later; Silero VAD — MIT.

## Установка

1. Сначала включите штатный **Voice input**, чтобы появился сервис `speechToText`.
2. В **Plugins → Add plugin** выберите этот клон либо установите через CLI:

   ```bash
   dsh plugin --profile <profile> add /absolute/path/to/dsh-speech-to-text-ru
   ```

   Для установки с GitHub используется `github:pawadol/dsh-speech-to-text-ru`.
3. Откройте **Settings → Voice input** и выберите один из четырёх провайдеров:
   **GigaAM-v4 CTC · RU/EN (q8)**, **GigaAM-v4 RNN-T · RU/EN (q8)** или
   **GigaAM Multilingual-v2 RNN-T · 21 languages (q8)**, **TinyASR · RU/EN/UK (INT4)**.

Строка провайдера добавляется через `cordis.patch.yml` и должна быть применена после бандла голосового ввода. Порядок автоматического fallback сохранён: `autoOrder: [deepseek-asr, sensevoice-local]`.

Плагин регистрирует **три GigaAM-провайдера и один TinyASR-провайдер** в списке голосового ввода. При стандартной конфигурации их ID — `gigaam-ru`, `gigaam-ru-rnnt`, `gigaam-multilingual-v2` и `tinyasr-ru-int4`. Каждый провайдер имеет собственный кэш; выбор одного не загружает другие модели. TinyASR не меняет `defaultProvider` и `autoOrder` сервиса.

## Распространение

| Источник | Команда |
|---|---|
| Локальный клон | `dsh plugin --profile desktop add /path/to/checkout` |
| Форк на GitHub | `dsh plugin --profile desktop add github:pawadol/dsh-speech-to-text-ru` |
| Архив релиза | `dsh plugin --profile desktop add ./dsh-speech-to-text-ru-1.3.0.tgz` |
| npm | `dsh plugin --profile desktop add dsh-speech-to-text-ru` после публикации |

Веса GigaAM **не входят** в пакет: закреплённые ONNX-файлы, токены и Silero VAD скачиваются один раз при подготовке и проверяются по SHA-256. Для CTC по умолчанию скачивается около **244 МБ**; RNN-T имеют собственные более крупные кэши. TinyASR binary, TZF-модель и VAD также **не входят** в пакет: укажите их локальные абсолютные пути в строке `tinyasr-speech-to-text`. Размеры и хеши локальных TinyASR-ассетов перечислены в `docs/model-assets.json`.

Публикация:

```bash
npm publish --access public
gh release create v1.3.0 --generate-notes dsh-speech-to-text-ru-1.3.0.tgz
```

## Модели и native pipeline

Доступен только `precision: q8`. Для CTC используется `model.int8.onnx` через `nemoCtc`. Для обоих RNN-T используются отдельные `encoder.int8.onnx`, `decoder.onnx`, `joiner.onnx` и `tokens.txt` через `modelType: "nemo_transducer"` и `decodingMethod: "greedy_search"`.

| Engine | Исходная модель | Пinned ONNX-экспорт |
|---|---|---|
| `gigaam-ctc` | `ai-sage/GigaAM-v4` | `ai-babai/gigaam-v4-onnx`, revision `b383b237364db47ff2e0682cde51be5396c97b7b` |
| `gigaam-v4-rnnt` | `ai-sage/GigaAM-v4`, `rnnt` | `csukuangfj/sherpa-onnx-nemo-transducer-punct-giga-am-v4-ru-en-2026-11-28`, revision `963201ca6ea635f0c37efa8b1d1ab62f9b47cdb1` |
| `gigaam-multilingual-v2` | `ai-sage/GigaAM-Multilingual-v2`, `rnnt` | `mercxry/sherpa-onnx-gigaam-multilingual-v2-e2e-int8`, revision `9a5fe011966fc4a9292e800bd00522a9ebb75de0` |

Official `ai-sage` ветки `rnnt` содержат PyTorch/Safetensors checkpoints, поэтому плагин использует pinned ONNX-конверсии, а не пытается загрузить PyTorch weights напрямую. Полные размеры и SHA-256 — в [docs/model-assets.json](docs/model-assets.json).

## TinyASR INT4

TinyASR — отдельный provider `tinyasr-ru-int4`, который не использует `sherpa-onnx` и внешнюю VAD-сегментацию GigaAM. Адаптер проверяет canonical 16 kHz mono PCM16 WAV, один раз распаковывает локальные `.gz` модели в `cacheDir` и запускает `tinyasr-cli` с ограничением вывода, таймаутом и отменой.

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

В этом локальном fork patch по умолчанию указывает Windows-пути текущего `C:/Users/AI/tinyasr` checkout; для другой машины переопределите `binary`, `model`, `vad`. Если профиль уже содержит override той же строки, его `config` заменяет конфигурацию пакета целиком, поэтому в override нужно указать все нужные `binary`, `model`, `vad` и, при необходимости, `cacheDir`. Модели и бинарники не входят в npm-архив; TinyASR и модели имеют GPL-3.0-or-later.

Поддерживаются `ru`, `en`, `uk`, `auto` (по умолчанию `ru,en`) и `auto-uk` (добавляет `uk`). TinyASR сам выполняет VAD внутри native runtime.

## Первый запуск

Кэш по умолчанию — `~/.dsh/speech-to-text/gigaam-ru/`:

```text
models/gigaam-v4/model.int8.onnx             242 080 937 Б
models/gigaam-v4/tokens.txt                      843 Б
models/gigaam-v4-rnnt/encoder.int8.onnx      240 077 125 Б
models/gigaam-v4-rnnt/decoder.onnx             4 600 143 Б
models/gigaam-v4-rnnt/joiner.onnx              2 712 927 Б
models/gigaam-v4-rnnt/tokens.txt                 9 982 Б
models/gigaam-multilingual-v2/encoder.int8.onnx 777 709 751 Б
models/gigaam-multilingual-v2/decoder.onnx       8 442 683 Б
models/gigaam-multilingual-v2/joiner.onnx        6 895 150 Б
models/gigaam-multilingual-v2/tokens.txt        40 401 Б
models/silero/silero_vad.onnx                 1 807 522 Б
```

Выберите провайдера в списке и нажмите **Download and prepare** в настройках голосового ввода либо начните запись. Существующий кэш проверяется без скачивания.

Для офлайн-установки скопируйте проверенный кэш или укажите абсолютные `modelDirectory` и `vadModelPath`. Параметр `modelOrigin` позволяет запретить другие источники и использовать только указанное зеркало.

## Настройка

Переопределите строку `speech-to-text-gigaam` в патче профиля:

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

| Ключ | По умолчанию | Значение |
|---|---|---|
| `providerId` | `gigaam-ru` | Базовый ID CTC-провайдера; остальные имеют фиксированные ID |
| `engine` | `gigaam-ctc` | Исходный двигатель базовой конфигурации; в списке регистрируются все три engine |
| `precision` | `q8` | Единственный поддерживаемый вариант; `int8` принят как совместимый alias |
| `threads` | `2` | Потоки CPU |
| `dataRoot` | `~/.dsh/speech-to-text/gigaam-ru` | Корень кэша моделей |
| `segmentSeconds` | `30` | Максимальная длительность сегмента Silero VAD |
| `idleTimeoutMs` | `300000` | Остановить воркер после простоя; `0` держит его запущенным |
| `maxPending`, `inferenceTimeoutMs`, `prepareTimeoutMs` | `4`, `120000`, `3600000` | Очередь и таймауты |

Выбор по умолчанию для сервиса задаётся строкой `speech-to-text`: `defaultProvider: gigaam-ru`, `language: ru`.

## Движок и языки

- **`gigaam-ctc`** — GigaAM-v4 e2e CTC через `nemoCtc` и `featureDim: 64`. Поддерживаются русский и английский, пунктуация и заглавные буквы.
- **`gigaam-v4-rnnt`** — GigaAM-v4 e2e RNN-T с теми же RU/EN языками через отдельные transducer graphs.
- **`gigaam-multilingual-v2`** — GigaAM-Multilingual-v2 e2e RNN-T для 21 языка и автоматического режима. Языковое conditioning зафиксировано в encoder как `auto`; подсказки селектора проверяются, но native-модели не передаются.
- **`tinyasr`** — локальный `tinyasr-cli` с INT4 TZF-моделью. Языковые подсказки передаются в `--lang` как один код или список `ru,en[,uk]`.

Для v4 unsupported language hints отклоняются до native inference. Multilingual-v2 принимает только свои 21 кода и `auto`.

## Проверка

Smoke-тесты не скачивают модели и не загружают нативный addon; они проверяют конфигурации GigaAM и TinyASR, registrations, language policy и manifest. На Windows x64 с `sherpa-onnx-node` 1.13.8 все три q8 engine прошли native load/decode на одной русской записи. Локальный TinyASR CLI также прошёл адаптерный smoke на синтетическом WAV: exit 0, `audioSeconds: 1`, `inferenceSeconds: 0.331`; это не accuracy benchmark. Подробности — в [docs/asr-validation.md](docs/asr-validation.md).

## Разработка

```bash
npm install
node --test test/smoke.test.mjs
npm pack
node scripts/transcribe.mjs --wav samples/16k.wav --model-dir ~/.dsh/speech-to-text/gigaam-ru/models --precision q8 --json
node scripts/transcribe.mjs --wav samples/16k.wav --model-dir ~/.dsh/speech-to-text/gigaam-ru/models --engine gigaam-v4-rnnt --precision q8 --json
```

Для реального инференса нужны закреплённые ассеты и canonical 16 kHz mono PCM16 WAV.

## Благодарности и лицензии

- Исходный провайдер: [almaziphone/dsh-speech-to-text-ru](https://github.com/almaziphone/dsh-speech-to-text-ru), MIT.
- GigaAM: SaluteDevices / Sber, MIT; исходные модели — [ai-sage/GigaAM-v4](https://huggingface.co/ai-sage/GigaAM-v4) и [ai-sage/GigaAM-Multilingual-v2](https://huggingface.co/ai-sage/GigaAM-Multilingual-v2).
- ONNX-экспорты: [ai-babai/gigaam-v4-onnx](https://huggingface.co/ai-babai/gigaam-v4-onnx), [csukuangfj RNN-T export](https://huggingface.co/csukuangfj/sherpa-onnx-nemo-transducer-punct-giga-am-v4-ru-en-2026-11-28) и [mercxry Multilingual-v2 export](https://huggingface.co/mercxry/sherpa-onnx-gigaam-multilingual-v2-e2e-int8).
- `sherpa-onnx`: Apache-2.0; Silero VAD: MIT.
- TinyASR: [dkaraush/tinyasr](https://github.com/dkaraush/tinyasr), GPL-3.0-or-later; native binary и модели являются внешними локальными ассетами и не включены в пакет.
- Этот форк: MIT, см. [LICENSE](LICENSE).

Английская документация: [README.en.md](README.en.md).
