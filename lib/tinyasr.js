/**
 * TinyASR INT4 provider for the local Russian speech bundle.
 *
 * TinyASR uses its own Rust CLI rather than sherpa-onnx-node. This adapter keeps the
 * provider self-contained: it validates the same canonical WAV input, expands local
 * gzip model files once, and runs the configured CLI with bounded output and cancellation.
 * Model weights and native binaries are deliberately not bundled in this package.
 */
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import { createGunzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { deadline, MAX_TIMER_DELAY_MS } from "./deadline.js";
import { SpeechInputError } from "./language.js";
import { validateWave } from "./wave.js";

const MAX_STDOUT_BYTES = 4 * 1024 * 1024;
const MAX_STDERR_BYTES = 64 * 1024;
const DEFAULT_PROVIDER_ID = "tinyasr-ru-int4";
const DECODE_LANGUAGES = ["ru", "en", "uk"];
const LANGUAGE_HINTS = [...DECODE_LANGUAGES, "auto", "auto-uk"];

/** Expand the same home-directory aliases accepted by the standalone TinyASR plugin. */
function expandPath(value) {
	if (typeof value !== "string") return value;
	if (value === "~") return homedir();
	if (value.startsWith("~/") || value.startsWith("~\\")) return join(homedir(), value.slice(2));
	return value;
}

/** Hash a file while honoring caller cancellation. */
async function hashFile(path, signal) {
	const hash = createHash("sha256");
	for await (const chunk of createReadStream(path, { signal })) hash.update(chunk);
	return hash.digest("hex");
}

/** Missing or malformed cache metadata means that the plain file must be rebuilt. */
async function readCacheMetadata(path, signal) {
	try {
		return JSON.parse(await readFile(path, { encoding: "utf8", signal }));
	} catch (error) {
		if (error?.code === "ENOENT" || error instanceof SyntaxError) return undefined;
		throw error;
	}
}

function requiredPath(value, field) {
	const path = expandPath(value);
	if (typeof path !== "string" || path === "" || !isAbsolute(path)) {
		throw new Error(`tinyasr: ${field} must be an absolute path`);
	}
	return path;
}

function stringField(value, fallback, field) {
	const result = value === undefined ? fallback : value;
	if (typeof result !== "string" || result.trim() === "") throw new Error(`tinyasr: invalid ${field}`);
	return result;
}

function integerField(value, fallback, field, minimum, maximum = Number.POSITIVE_INFINITY) {
	const result = value === undefined ? fallback : value;
	if (!Number.isInteger(result) || result < minimum || result > maximum) {
		throw new Error(`tinyasr: invalid ${field}`);
	}
	return result;
}

/** A row is TinyASR when it names the engine explicitly or supplies the CLI paths. */
export function isTinyAsrConfig(raw) {
	if (raw === null || typeof raw !== "object") return false;
	return raw.engine === "tinyasr" || raw.providerId === DEFAULT_PROVIDER_ID || raw.providerId === "tinyasr-local"
		|| (raw.binary !== undefined && raw.model !== undefined && raw.vad !== undefined);
}

/** Validate the local TinyASR configuration without accessing the native files. */
export function normalizeTinyAsrConfig(raw) {
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
		throw new Error("tinyasr: configuration must be an object");
	}
	const engine = raw.engine ?? "tinyasr";
	if (engine !== "tinyasr") throw new Error(`tinyasr: unsupported engine: ${String(engine)}`);
	const precision = raw.precision ?? "int4";
	if (precision !== "int4") throw new Error("tinyasr: only INT4 precision is supported");
	const binary = requiredPath(raw.binary, "binary");
	const model = requiredPath(raw.model ?? raw.modelPath, "model");
	const vad = requiredPath(raw.vad ?? raw.vadModelPath, "vad");
	const para = raw.para === undefined ? undefined : requiredPath(raw.para, "para");
	const dataRoot = requiredPath(raw.dataRoot ?? raw.dataDir ?? raw.cacheDir ?? join(dirname(model), "data"), "dataRoot");
	const cacheDir = requiredPath(raw.cacheDir ?? join(dataRoot, "cache"), "cacheDir");
	const autoLanguages = raw.autoLanguages === undefined ? ["ru", "en"] : raw.autoLanguages;
	if (!Array.isArray(autoLanguages) || autoLanguages.length === 0
		|| autoLanguages.some(language => !DECODE_LANGUAGES.includes(language))) {
		throw new Error("tinyasr: autoLanguages may contain only ru, en or uk");
	}
	return {
		providerId: stringField(raw.providerId, DEFAULT_PROVIDER_ID, "providerId"),
		engine,
		precision,
		binary,
		model,
		vad,
		para,
		dataRoot,
		cacheDir,
		autoLanguages: [...autoLanguages],
		threads: integerField(raw.threads, 4, "threads", 1),
		beam: integerField(raw.beam, 4, "beam", 1, 64),
		maxPending: integerField(raw.maxPending, 2, "maxPending", 1),
		inferenceTimeoutMs: integerField(raw.inferenceTimeoutMs ?? raw.timeoutMs, 600000, "inferenceTimeoutMs", 1, MAX_TIMER_DELAY_MS),
		maxAudioBytes: integerField(raw.maxAudioBytes, 16 * 1024 * 1024, "maxAudioBytes", 46),
		maxResponseBytes: integerField(raw.maxResponseBytes, MAX_STDOUT_BYTES, "maxResponseBytes", 1)
	};
}

/** Translate a UI hint to the language list understood by tinyasr-cli. */
export function languageFor(config, requested) {
	if (requested === "auto") return config.autoLanguages.join(",");
	if (requested === "auto-uk") return [...new Set([...config.autoLanguages, "uk"])].join(",");
	if (DECODE_LANGUAGES.includes(requested)) return requested;
	throw new SpeechInputError(`Unsupported TinyASR language: ${requested}`);
}

/** Validate WAV bytes and the requested language before starting a native process. */
export function validateTinyAsrInput(config, audio, language) {
	languageFor(config, language);
	try {
		return validateWave(audio, config.maxAudioBytes / 32000);
	} catch (error) {
		throw new SpeechInputError("Invalid speech WAV", { cause: error });
	}
}

/** One queued, cancellable native CLI recognizer. */
export class TinyAsrProvider {
	constructor(config) {
		this.config = config;
		this.info = {
			id: config.providerId,
			name: "TinyASR · RU/EN/UK (INT4)",
			location: "host-local",
			languages: [...LANGUAGE_HINTS],
			downloadSources: []
		};
		this.tail = Promise.resolve();
		this.pending = 0;
		this.plain = undefined;
		this.lifetime = new AbortController();
	}

	/** Uncompressed model files: gunzip each local .gz file once into cacheDir. */
	plainFiles(signal = new AbortController().signal) {
		signal.throwIfAborted();
		this.plain ??= (async () => {
			const { model, vad, para, cacheDir } = this.config;
			await mkdir(cacheDir, { recursive: true });
			signal.throwIfAborted();
			const prepare = async (role, path) => {
				signal.throwIfAborted();
				const source = await stat(path);
				if (!source.isFile()) throw new Error(`tinyasr: ${path} is not a regular file`);
				if (!path.endsWith(".gz")) {
					return path;
				}
				const sourceHash = await hashFile(path, signal);
				// Role prefixes prevent two source directories with the same basename
				// from aliasing the same decompressed cache file.
				const plain = join(cacheDir, `${role}-${basename(path).slice(0, -3)}`);
				const metadataPath = `${plain}.meta.json`;
				const metadata = await readCacheMetadata(metadataPath, signal);
				let plainStat;
				try {
					plainStat = await stat(plain);
				} catch (error) {
					if (error?.code !== "ENOENT") throw error;
				}
				if (metadata?.sourceSha256 === sourceHash && plainStat?.isFile()
					&& plainStat.size === metadata.plainBytes) {
					const plainHash = await hashFile(plain, signal);
					if (plainHash === metadata.plainSha256) return plain;
				}
				const temporary = `${plain}.${randomBytes(8).toString("hex")}.tmp`;
				try {
					await pipeline(createReadStream(path, { signal }), createGunzip(), createWriteStream(temporary, {
						mode: 0o600,
						flags: "wx"
					}), { signal });
					signal.throwIfAborted();
					const plainHash = await hashFile(temporary, signal);
					const plainBytes = (await stat(temporary)).size;
					await rm(plain, { force: true });
					await rename(temporary, plain);
					await writeFile(metadataPath, JSON.stringify({
						sourceSha256: sourceHash,
						plainBytes,
						plainSha256: plainHash
					}), { signal, mode: 0o600 });
				} finally {
					await unlink(temporary).catch(() => {});
				}
				return plain;
			};
			return {
				model: await prepare("model", model),
				vad: await prepare("vad", vad),
				para: para === undefined ? undefined : await prepare("para", para)
			};
		})().catch(error => {
			this.plain = undefined;
			throw error;
		});
		return this.plain;
	}

	/** Serialize recordings and reject work beyond the configured queue bound. */
	transcribe(input, signal) {
		signal = AbortSignal.any([signal ?? new AbortController().signal, this.lifetime.signal]);
		signal.throwIfAborted();
		if (this.pending >= this.config.maxPending) return Promise.reject(new Error("Speech transcription queue is full"));
		this.pending++;
		const job = this.tail.then(async () => await this.execute(input, signal)).finally(() => {
			this.pending--;
		});
		this.tail = job.then(() => undefined, () => undefined);
		return job;
	}

	async execute(input, signal) {
		signal.throwIfAborted();
		const nativeLanguage = languageFor(this.config, input.language);
		validateTinyAsrInput(this.config, input.audio, input.language);
		const timeout = deadline(signal, this.config.inferenceTimeoutMs, "SPEECH_INFERENCE_TIMEOUT");
		try {
			const files = await this.plainFiles(timeout.signal);
			signal.throwIfAborted();
			let wav;
			try {
				wav = join(tmpdir(), `dsh-speech-ru-tinyasr-${randomBytes(8).toString("hex")}.wav`);
				await writeFile(wav, input.audio, { signal: timeout.signal, mode: 0o600, flag: "wx" });
				return await this.run(files, wav, nativeLanguage, timeout.signal);
			} finally {
				if (wav !== undefined) await unlink(wav).catch(() => {});
			}
		} finally {
			timeout.dispose();
		}
	}

	/** Run one native CLI process and return its bounded JSON transcript. */
	async run(files, wav, language, signal) {
		signal.throwIfAborted();
		const { binary, threads, beam } = this.config;
		const args = ["--model", files.model, "--vad", files.vad, "--wav", wav,
			"--lang", language, "--threads", String(threads), "--beam", String(beam)];
		if (files.para !== undefined) args.push("--para", files.para);
		const child = spawn(binary, args, { stdio: ["ignore", "pipe", "pipe"] });
		let stdout = "";
		let stderr = "";
		let overflow = false;
		child.stdout.setEncoding("utf8");
		child.stderr.setEncoding("utf8");
		child.stdout.on("data", chunk => {
			if (overflow) return;
			stdout += chunk;
			if (Buffer.byteLength(stdout) > this.config.maxResponseBytes) {
				overflow = true;
				child.kill("SIGKILL");
			}
		});
		child.stderr.on("data", chunk => {
			if (Buffer.byteLength(stderr) < MAX_STDERR_BYTES) stderr += chunk;
		});
		const abort = () => child.kill("SIGKILL");
		signal.addEventListener("abort", abort, { once: true });
		try {
			const code = await new Promise((resolve, reject) => {
				child.on("error", reject);
				child.on("close", resolve);
			});
			signal.throwIfAborted();
			if (overflow) throw new Error("TinyASR produced more output than expected");
			const line = stdout.trim().split("\n").pop() ?? "";
			let result;
			try {
				result = JSON.parse(line);
			} catch {
				throw new Error(`TinyASR failed (exit ${code}): ${stderr.trim() || line || "no output"}`);
			}
			if (typeof result.error === "string") throw new Error(`TinyASR: ${result.error}`);
			if (code !== 0) throw new Error(`TinyASR failed (exit ${code}): ${stderr.trim()}`);
			const audioSeconds = Number(result.audioSeconds);
			const inferenceSeconds = Number(result.inferenceSeconds);
			if (typeof result.text !== "string" || !Number.isFinite(audioSeconds) || audioSeconds < 0
				|| !Number.isFinite(inferenceSeconds) || inferenceSeconds < 0) {
				throw new Error("TinyASR returned an invalid transcript");
			}
			return { text: result.text, audioSeconds, inferenceSeconds };
		} finally {
			signal.removeEventListener("abort", abort);
		}
	}

	async dispose() {
		this.lifetime.abort(new Error("TinyASR provider disposed"));
		await this.tail;
	}
}

/** Register TinyASR as an additional speechToText provider. */
export function applyTinyAsr(ctx, raw) {
	const provider = new TinyAsrProvider(normalizeTinyAsrConfig(raw));
	ctx.effect(() => {
		const unregister = ctx.speechToText.register({
			info: provider.info,
			transcribe: async (input, signal) => await provider.transcribe(input, signal)
		});
		return async () => {
			try {
				await provider.dispose();
			} finally {
				await unregister?.();
			}
		};
	});
}
