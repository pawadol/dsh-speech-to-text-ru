/**
 * Dependency-free smoke test for dsh-speech-to-text-ru.
 *
 * Runs with the bundled Node (no npm install, no native addon, no model files):
 *   <bundled-node> --test test/smoke.test.mjs
 *
 * It checks the package/distribution contract (packed files, publishing metadata, icon and
 * locale dictionaries, packaged bundle patch), the pinned asset manifest, the pure language and
 * configuration policy, the provider registration against a mock Host context, the worker's
 * configuration parsing and native config shapes, and the authenticated loopback transport.
 * Native inference itself is exercised separately with real model files.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { apply, inject, name } from "../lib/index.js";
import { defaults, normalizeConfig } from "../lib/config.js";
import { SpeechInputError, languages, languagesForEngine, mapLanguage } from "../lib/language.js";
import { validateWave } from "../lib/wave.js";
import { TinyAsrProvider, isTinyAsrConfig, languageFor, normalizeTinyAsrConfig, validateTinyAsrInput } from "../lib/tinyasr.js";
import {
	MIN_DECODE_SAMPLES,
	buildNativeConfig,
	canDecode,
	createTranscriber,
	normalizeWorkerConfig,
	startRecognitionServer,
	validateInput
} from "../lib/worker.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = async (path) => JSON.parse(await readFile(join(root, path), "utf8"));

/** Build a canonical 16 kHz mono PCM16 WAV buffer with `seconds` of silence. */
function canonicalWav(seconds) {
	const samples = Math.round(seconds * 16000);
	const dataBytes = samples * 2;
	const buffer = Buffer.alloc(44 + dataBytes);
	buffer.write("RIFF", 0, "ascii");
	buffer.writeUInt32LE(36 + dataBytes, 4);
	buffer.write("WAVE", 8, "ascii");
	buffer.write("fmt ", 12, "ascii");
	buffer.writeUInt32LE(16, 16);
	buffer.writeUInt16LE(1, 20);
	buffer.writeUInt16LE(1, 22);
	buffer.writeUInt32LE(16000, 24);
	buffer.writeUInt32LE(32000, 28);
	buffer.writeUInt16LE(2, 32);
	buffer.writeUInt16LE(16, 34);
	buffer.write("data", 36, "ascii");
	buffer.writeUInt32LE(dataBytes, 40);
	return buffer;
}

/** Poll a predicate until it holds, so inspection settles without a fixed sleep. */
async function waitFor(predicate, timeoutMs = 5000) {
	const started = Date.now();
	for (;;) {
		if (predicate()) return;
		if (Date.now() - started > timeoutMs) throw new Error("condition was not met in time");
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
}

const gigaamConfig = {
	engine: "gigaam-ctc",
	model: "/models/model.onnx",
	tokens: "/models/tokens.txt",
	vad: "/models/silero_vad.onnx"
};
const rnntConfig = {
	engine: "gigaam-v4-rnnt",
	encoder: "/models/encoder.int8.onnx",
	decoder: "/models/decoder.onnx",
	joiner: "/models/joiner.onnx",
	tokens: "/models/tokens.txt",
	vad: "/models/silero_vad.onnx"
};
const multilingualConfig = { ...rnntConfig, engine: "gigaam-multilingual-v2" };
const tinyasrConfig = {
	engine: "tinyasr",
	precision: "int4",
	providerId: "tinyasr-ru-int4",
	binary: "/models/tinyasr-cli",
	model: "/models/tinyasr.tzf.gz",
	vad: "/models/silero_vad.onnx.gz",
	dataRoot: "/tmp/tinyasr",
	cacheDir: "/tmp/tinyasr/cache"
};

test("package contract", async () => {
	const manifest = await readJson("package.json");
	assert.equal(manifest.name, "dsh-speech-to-text-ru");
	assert.equal(manifest.version, "1.3.0");
	assert.equal(manifest.type, "module");
	assert.equal(manifest.main, "lib/index.js");
	assert.equal(manifest.license, "MIT");
	assert.equal(manifest.sideEffects, false);
	assert.equal(manifest.icon, "./icon.svg");
	assert.equal(manifest.publishConfig.access, "public");
	assert.deepEqual(manifest.repository, {
		type: "git",
		url: "git+https://github.com/pawadol/dsh-speech-to-text-ru.git"
	});
	assert.equal(manifest.engines.dsh, "^0.4.0-rc.1");
	assert.deepEqual(manifest.exports, {
		".": "./lib/index.js",
		"./worker": "./lib/worker.js",
		"./package.json": "./package.json",
		"./icon.svg": "./icon.svg",
		"./locale/*.json": "./locale/*.json"
	});
	assert.equal(manifest.dsh.bundle.patch, "./cordis.patch.yml");
	// The only npm dependency is the pinned native runtime; everything else is Node builtins.
	assert.deepEqual(manifest.dependencies, { "sherpa-onnx-node": "1.13.8" });
	assert.deepEqual(manifest.peerDependencies ?? {}, {});
	assert.match(manifest.description, /Локальное распознавание/);
	assert.ok(manifest.keywords.includes("russian"));
	assert.ok(manifest.keywords.includes("speech-to-text"));
	assert.ok(manifest.keywords.includes("dsh-bundle"));
	// Every runtime file must be packed, including the two modules that used to be missing.
	for (const file of [
		"icon.svg",
		"locale/*.json",
		"lib/index.js",
		"lib/worker.js",
		"lib/config.js",
		"lib/deadline.js",
		"lib/language.js",
		"lib/native.js",
		"lib/tinyasr.js",
		"lib/wave.js",
		"runtime/assets.json",
		"docs",
		"cordis.patch.yml",
		"README.md"
	]) assert.ok(manifest.files.includes(file), `files must publish ${file}`);
	assert.ok(!manifest.files.some((file) => file.includes("node_modules")), "node_modules must never be packed");
	const runtimeFiles = [
		"icon.svg",
		"locale/en.json",
		"locale/ru.json",
		"lib/index.js",
		"lib/worker.js",
		"lib/config.js",
		"lib/deadline.js",
		"lib/language.js",
		"lib/native.js",
		"lib/tinyasr.js",
		"lib/wave.js",
		"runtime/assets.json",
		"docs/model-assets.json",
		"docs/asr-validation.md",
		"docs/upstream.md",
		"cordis.patch.yml",
		"README.md"
	];
	for (const file of runtimeFiles) await readFile(join(root, file));
	// Only Node builtins and package-local modules may be imported by plugin code.
	for (const file of await readdir(join(root, "lib"))) {
		const source = await readFile(join(root, "lib", file), "utf8");
		assert.doesNotMatch(source, /from\s+["'](?!\.\/|node:)/, `${file} must not import external packages`);
		assert.doesNotMatch(source, /import\s+["'](?!\.\/|node:)/, `${file} must not import external packages`);
	}
});

test("bundle display metadata", async () => {
	const icon = await readFile(join(root, "icon.svg"), "utf8");
	assert.match(icon, /<svg[^>]*viewBox="0 0 24 24"/);
	assert.match(icon, />RU</);
	const en = await readJson("locale/en.json");
	const ru = await readJson("locale/ru.json");
	assert.deepEqual(Object.keys(en), ["meta"]);
	assert.deepEqual(Object.keys(ru), ["meta"]);
	for (const dictionary of [en, ru]) {
		assert.equal(typeof dictionary.meta.title, "string");
		assert.ok(dictionary.meta.title.length > 0);
		assert.equal(typeof dictionary.meta.description, "string");
		assert.ok(dictionary.meta.description.length > 0);
	}
	assert.match(en.meta.title, /Russian/);
	assert.match(ru.meta.title, /Распознавание речи/);
	assert.match(ru.meta.description, /GigaAM/);
});

test("packaged bundle patch selects the Russian provider", async () => {
	const patch = await readFile(join(root, "cordis.patch.yml"), "utf8");
	assert.match(patch, /- insert:/);
	assert.match(patch, /id: speech-to-text-gigaam/);
	assert.match(patch, /id: tinyasr-speech-to-text/);
	assert.match(patch, /engine: tinyasr/);
	assert.match(patch, /precision: int4/);
	// Packaged installs resolve the package by name, never by an absolute/file URL.
	assert.match(patch, /name: 'dsh-speech-to-text-ru'/);
	assert.doesNotMatch(patch, /name:\s+\S*\//);
	assert.match(patch, /dataRoot: !!js dshHomePath\('speech-to-text', 'gigaam-ru'\)/);
	assert.match(patch, /- id: speech-to-text\n  config:\n    defaultProvider: gigaam-ru\n    autoOrder: \[deepseek-asr, sensevoice-local\]\n    language: ru/);
});

test("README documents distribution", async () => {
	const readme = await readFile(join(root, "README.md"), "utf8");
	for (const needle of [
		"## Распространение",
		"npm publish --access public",
		"dsh plugin --profile desktop add",
		"github:pawadol/dsh-speech-to-text-ru",
		"0.4.0-rc.1",
		"244 МБ",
		"q8",
		"GigaAM Multilingual-v2",
		"не входят"
	]) assert.ok(readme.includes(needle), `README must document ${needle}`);
});

test("provider module keeps the expected plugin contract", () => {
	assert.equal(name, "speech-to-text-ru");
	assert.deepEqual(inject, ["speechToText", "subprocess"]);
	assert.equal(typeof apply, "function");
});

test("configuration normalization", () => {
	const config = normalizeConfig({ dataRoot: "/tmp/dsh-ru" });
	assert.equal(config.providerId, "gigaam-ru");
	assert.equal(config.engine, "gigaam-ctc");
	assert.equal(config.precision, "q8");
	assert.deepEqual(config.modelOrigins, ["https://huggingface.co", "https://hf-mirror.com"]);
	assert.equal(config.modelOrigin, void 0);
	assert.equal(config.modelDirectory, void 0);
	assert.equal(config.vadModelPath, void 0);
	assert.equal(config.threads, defaults.threads);
	assert.equal(config.segmentSeconds, defaults.segmentSeconds);
	assert.equal(config.vadThreshold, defaults.vadThreshold);
	assert.equal(config.minSpeechSeconds, defaults.minSpeechSeconds);
	assert.equal(config.minSilenceSeconds, defaults.minSilenceSeconds);
	assert.equal(config.vadOnsetPaddingSeconds, defaults.vadOnsetPaddingSeconds);
	assert.equal(config.maxAudioBytes, defaults.maxAudioBytes);
	assert.equal(config.prepareTimeoutMs, defaults.prepareTimeoutMs);
	assert.equal(config.inferenceTimeoutMs, defaults.inferenceTimeoutMs);
	assert.equal(config.idleTimeoutMs, defaults.idleTimeoutMs);
	assert.equal(config.maxPending, defaults.maxPending);
	assert.equal(config.graceMs, defaults.graceMs);
	assert.equal(config.maxLogBytes, defaults.maxLogBytes);
	assert.equal(config.maxResponseBytes, defaults.maxResponseBytes);
	assert.equal(config.progressIntervalMs, defaults.progressIntervalMs);

	const custom = normalizeConfig({
		providerId: "gigaam-ru-test",
		engine: "gigaam-ctc",
		dataRoot: "/tmp/dsh-ru",
		modelDirectory: "/models",
		vadModelPath: "/vad/silero.onnx",
		precision: "q8",
		modelOrigin: "https://example.com/",
		modelOrigins: ["https://example.com"],
		threads: 4,
		segmentSeconds: 12,
		vadThreshold: .7,
		maxPending: 2
	});
	assert.equal(custom.providerId, "gigaam-ru-test");
	assert.equal(custom.engine, "gigaam-ctc");
	assert.equal(custom.modelDirectory, "/models");
	assert.equal(custom.vadModelPath, "/vad/silero.onnx");
	assert.equal(custom.precision, "q8");
	assert.equal(custom.modelOrigin, "https://example.com/");
	assert.equal(custom.threads, 4);
	assert.equal(custom.segmentSeconds, 12);
	assert.equal(custom.vadThreshold, .7);
	assert.equal(custom.maxPending, 2);

	assert.throws(() => normalizeConfig({}), /requires dataRoot/);
	assert.throws(() => normalizeConfig({ dataRoot: "relative" }), /paths must be absolute/);
	assert.throws(() => normalizeConfig({ dataRoot: "/tmp/x", modelDirectory: "rel" }), /paths must be absolute/);
	assert.throws(() => normalizeConfig({ dataRoot: "/tmp/x", engine: "sensevoice" }), /invalid engine/);
	assert.equal(normalizeConfig({ dataRoot: "/tmp/x", precision: "q8" }).precision, "q8");
	assert.equal(normalizeConfig({ dataRoot: "/tmp/x", precision: "int8" }).precision, "q8");
	for (const precision of ["int4", "fp16", "fp32"]) {
		assert.throws(() => normalizeConfig({ dataRoot: "/tmp/x", precision }), /invalid precision/);
	}
	assert.equal(normalizeConfig({ dataRoot: "/tmp/x", engine: "gigaam-v4-rnnt" }).engine, "gigaam-v4-rnnt");
	assert.equal(normalizeConfig({ dataRoot: "/tmp/x", engine: "gigaam-multilingual-v2" }).engine, "gigaam-multilingual-v2");
	assert.throws(() => normalizeConfig({ dataRoot: "/tmp/x", precision: "fp64" }), /invalid precision/);
	assert.throws(() => normalizeConfig({ dataRoot: "/tmp/x", modelOrigins: [] }), /invalid modelOrigins/);
	assert.throws(() => normalizeConfig({ dataRoot: "/tmp/x", modelOrigin: "ftp://example.com" }), /invalid modelOrigin/);
	assert.throws(() => normalizeConfig({ dataRoot: "/tmp/x", threads: 0 }), /invalid threads/);
	assert.throws(() => normalizeConfig({ dataRoot: "/tmp/x", segmentSeconds: 500 }), /invalid segmentSeconds/);
	assert.throws(() => normalizeConfig({ dataRoot: "/tmp/x", vadThreshold: 2 }), /invalid vadThreshold/);
	assert.throws(() => normalizeConfig({ dataRoot: "/tmp/x", minSilenceSeconds: 0 }), /invalid minSilenceSeconds/);
	assert.throws(() => normalizeConfig({ dataRoot: "/tmp/x", maxAudioBytes: 10 }), /invalid maxAudioBytes/);
	assert.throws(() => normalizeConfig({ dataRoot: "/tmp/x", idleTimeoutMs: -1 }), /invalid idleTimeoutMs/);
	assert.throws(() => normalizeConfig(null), /must be an object/);
});

test("TinyASR INT4 configuration and language policy", () => {
	const config = normalizeTinyAsrConfig(tinyasrConfig);
	assert.equal(config.engine, "tinyasr");
	assert.equal(config.precision, "int4");
	assert.equal(config.providerId, "tinyasr-ru-int4");
	assert.equal(config.binary, "/models/tinyasr-cli");
	assert.equal(config.model, "/models/tinyasr.tzf.gz");
	assert.equal(config.vad, "/models/silero_vad.onnx.gz");
	assert.equal(languageFor(config, "auto"), "ru,en");
	assert.equal(languageFor(config, "auto-uk"), "ru,en,uk");
	assert.equal(languageFor(config, "uk"), "uk");
	assert.throws(() => languageFor(config, "zh"), SpeechInputError);
	assert.throws(() => normalizeTinyAsrConfig({ ...tinyasrConfig, precision: "q8" }), /only INT4/);
	assert.throws(() => normalizeTinyAsrConfig({ ...tinyasrConfig, binary: "relative" }), /absolute path/);
	assert.throws(() => normalizeTinyAsrConfig({ ...tinyasrConfig, model: undefined }), /model/);
	assert.equal(normalizeTinyAsrConfig({
		...tinyasrConfig,
		binary: "~/tinyasr-cli"
	}).binary, join(homedir(), "tinyasr-cli"));
	const overridden = {
		binary: "/models/tinyasr-cli",
		model: "/models/tinyasr.tzf.gz",
		vad: "/models/silero_vad.onnx.gz"
	};
	assert.equal(isTinyAsrConfig(overridden), true);
	const overriddenConfig = normalizeTinyAsrConfig(overridden);
	assert.equal(overriddenConfig.providerId, "tinyasr-ru-int4");
	assert.equal(overriddenConfig.engine, "tinyasr");
	assert.equal(overriddenConfig.precision, "int4");
	assert.deepEqual(overriddenConfig.autoLanguages, ["ru", "en"]);
	assert.throws(() => normalizeTinyAsrConfig({
		binary: "/models/tinyasr-cli",
		model: "/models/tinyasr.tzf.gz",
		vad: "/models/silero_vad.onnx.gz",
		inferenceTimeoutMs: 2147483648
	}), /invalid inferenceTimeoutMs/);
	assert.equal(validateTinyAsrInput(config, canonicalWav(1), "ru"), 1);
	assert.throws(() => validateTinyAsrInput(config, canonicalWav(1), "zh"), SpeechInputError);
});

test("TinyASR gzip cache verifies metadata and cancellation", async (t) => {
	const directory = await mkdtemp(join(tmpdir(), "dsh-tinyasr-cache-"));
	t.after(() => rm(directory, { recursive: true, force: true }));
	const modelSource = join(directory, "model.tzf.gz");
	const vadSource = join(directory, "vad.onnx.gz");
	await writeFile(modelSource, gzipSync(Buffer.from("model")));
	await writeFile(vadSource, gzipSync(Buffer.from("vad")));
	const config = normalizeTinyAsrConfig({
		...tinyasrConfig,
		model: modelSource,
		vad: vadSource,
		dataRoot: directory,
		cacheDir: join(directory, "cache")
	});
	const provider = new TinyAsrProvider(config);
	const files = await provider.plainFiles();
	assert.equal(await readFile(files.model, "utf8"), "model");
	assert.equal(await readFile(files.vad, "utf8"), "vad");
	const metadata = JSON.parse(await readFile(`${files.model}.meta.json`, "utf8"));
	assert.equal(metadata.plainBytes, 5);
	assert.match(metadata.sourceSha256, /^[a-f0-9]{64}$/);
	await writeFile(files.model, "corrupt");
	const repaired = new TinyAsrProvider(config);
	const repairedFiles = await repaired.plainFiles();
	assert.equal(await readFile(repairedFiles.model, "utf8"), "model");
	const cancelled = new TinyAsrProvider(config);
	const controller = new AbortController();
	const pending = cancelled.plainFiles(controller.signal);
	controller.abort(new Error("cancel preparation"));
	await assert.rejects(pending, /cancel preparation|aborted/i);
});

test("TinyASR cache keeps same-basename sources separate", async (t) => {
	const directory = await mkdtemp(join(tmpdir(), "dsh-tinyasr-collision-"));
	t.after(() => rm(directory, { recursive: true, force: true }));
	const first = join(directory, "first");
	const second = join(directory, "second");
	await mkdir(first);
	await mkdir(second);
	const modelSource = join(first, "shared.gz");
	const vadSource = join(second, "shared.gz");
	await writeFile(modelSource, gzipSync(Buffer.from("MODEL")));
	await writeFile(vadSource, gzipSync(Buffer.from("VAD")));
	const config = normalizeTinyAsrConfig({
		...tinyasrConfig,
		model: modelSource,
		vad: vadSource,
		dataRoot: directory,
		cacheDir: join(directory, "cache")
	});
	const files = await new TinyAsrProvider(config).plainFiles();
	assert.notEqual(files.model, files.vad);
	assert.equal(await readFile(files.model, "utf8"), "MODEL");
	assert.equal(await readFile(files.vad, "utf8"), "VAD");
});

test("provider registration against a mock Host context", async (t) => {
	const dataRoot = await mkdtemp(join(tmpdir(), "dsh-ru-"));
	t.after(() => rm(dataRoot, { recursive: true, force: true }));
	const registrations = [];
	const disposers = [];
	const makeContext = () => ({
		speechToText: {
			register(entry) {
				registrations.push(entry);
				return async () => {};
			}
		},
		effect(callback) {
			disposers.push(callback());
		},
		logger: { warn() {} }
	});
	apply(makeContext(), { dataRoot });
	assert.equal(registrations.length, 3);
	assert.deepEqual(registrations.map((entry) => entry.info.id), [
		"gigaam-ru",
		"gigaam-ru-rnnt",
		"gigaam-multilingual-v2"
	]);
	assert.deepEqual(registrations.map((entry) => entry.info.name), [
		"GigaAM-v4 CTC · RU/EN (q8)",
		"GigaAM-v4 RNN-T · RU/EN (q8)",
		"GigaAM Multilingual-v2 RNN-T · 21 languages (q8)"
	]);
	const entry = registrations[0];
	assert.equal(entry.info.id, "gigaam-ru");
	assert.equal(entry.info.name, "GigaAM-v4 CTC · RU/EN (q8)");
	assert.equal(entry.info.location, "host-local");
	assert.deepEqual(entry.info.languages, ["ru", "en", "auto"]);
	assert.deepEqual(entry.info.downloadSources, ["https://huggingface.co", "https://hf-mirror.com"]);
	assert.deepEqual(entry.info.setupEstimate, {
		recommendedDiskBytes: 243889302 + 300 * 1024 * 1024,
		expectedMemoryBytes: 1500 * 1024 * 1024,
		minimumMinutes: 1,
		maximumMinutes: 10
	});
	assert.deepEqual(registrations[1].info.languages, ["ru", "en", "auto"]);
	assert.deepEqual(registrations[2].info.languages, languages);
	assert.equal(typeof entry.preparation.prepare, "function");
	assert.equal(typeof entry.preparation.cancel, "function");
	assert.equal(typeof entry.transcribe, "function");
	await waitFor(() => entry.preparation.snapshot().steps[0].status === "complete");
	assert.equal(entry.preparation.snapshot().phase, "unprepared");
	await disposers[0]();

	apply(makeContext(), { dataRoot, providerId: "gigaam-ru-test", precision: "q8" });
	assert.equal(registrations.length, 6);
	const custom = registrations[3];
	assert.equal(custom.info.id, "gigaam-ru-test");
	assert.equal(custom.info.name, "GigaAM-v4 CTC · RU/EN (q8)");
	assert.deepEqual(custom.info.languages, ["ru", "en", "auto"]);
	await waitFor(() => custom.preparation.snapshot().steps[0].status === "complete");
	await disposers.at(-1)();

	assert.throws(() => apply(makeContext(), { dataRoot: "relative" }), /paths must be absolute/);
});

test("TinyASR provider registration against a mock Host context", async (t) => {
	const registrations = [];
	const disposers = [];
	const ctx = {
		speechToText: {
			register(entry) {
				registrations.push(entry);
				return async () => {};
			}
		},
		effect(callback) {
			disposers.push(callback());
		}
	};
	apply(ctx, {
		binary: tinyasrConfig.binary,
		model: tinyasrConfig.model,
		vad: tinyasrConfig.vad,
		dataRoot: tinyasrConfig.dataRoot,
		cacheDir: tinyasrConfig.cacheDir
	});
	assert.equal(registrations.length, 1);
	assert.equal(registrations[0].info.id, "tinyasr-ru-int4");
	assert.equal(registrations[0].info.name, "TinyASR · RU/EN/UK (INT4)");
	assert.deepEqual(registrations[0].info.languages, ["ru", "en", "uk", "auto", "auto-uk"]);
	assert.equal(typeof registrations[0].transcribe, "function");
	await disposers[0]();
});

test("pinned assets manifest", async () => {
	const assets = await readJson("runtime/assets.json");
	const hex = /^[a-f0-9]{64}$/;
	const pinned = /^https:\/\/huggingface\.co\/[^/]+\/[^/]+\/resolve\/[a-f0-9]{40}\/.+$/;
	assert.deepEqual(Object.keys(assets.providers), ["gigaam-ctc", "gigaam-v4-rnnt", "gigaam-multilingual-v2"]);
	const expected = {
		"gigaam-ctc": {
			model: ["model.int8.onnx", 242080937, "0f61ec8ca69517cb68e24531c5000053b80ab84cf7071cc294571edfae493462"],
			tokens: ["tokens.txt", 843, "c6a37fab667d53c37e66835c90083808daa116c3993c5e93ce518b5a3896de6e"]
		},
		"gigaam-v4-rnnt": {
			encoder: ["encoder.int8.onnx", 240077125, "fb46dc31e87e4984dae9a2505dceb2cb9bf7b45dc12992dd09425dc0a773ce9d"],
			decoder: ["decoder.onnx", 4600143, "af4b2b18119edd8886f7f1707e425fdf6d33b04fecee10694946c097b75073d2"],
			joiner: ["joiner.onnx", 2712927, "5dd00da87105cefba92ee239a04d6e1fdb8b22c3e8240223aa435da732828aee"],
			tokens: ["tokens.txt", 9982, "4af4f59269ff664ea6a55838b12fa0cb5e07bd5e019202b4d38b3fbc9275e923"]
		},
		"gigaam-multilingual-v2": {
			encoder: ["encoder.int8.onnx", 777709751, "bc67832ad5d1a8ede9950e91227c6545bdea9d9f8fb3b1590280e8a674fdd912"],
			decoder: ["decoder.onnx", 8442683, "0aa0e1987a497ba6c4350728128045bf1938470a61b182531bd6292b528226a7"],
			joiner: ["joiner.onnx", 6895150, "e752fc91d782eccec993ce1e9fc8b3edc100cc3c0e0a1e796189ac6122fc4234"],
			tokens: ["tokens.txt", 40401, "0d6873073f5ba056dcd2ecd57654f27ff84c2474c7b399b6d39a9dfecdf533f1"]
		}
	};
	for (const [kind, roles] of Object.entries(expected)) {
		const engine = assets.providers[kind];
		assert.ok(engine, `missing engine ${kind}`);
		assert.ok(engine.directory.length > 0);
		assert.deepEqual(Object.keys(engine.precisions), ["q8"]);
		const selected = engine.precisions.q8;
		assert.deepEqual(Object.keys(selected), Object.keys(roles));
		for (const [role, [name, bytes, sha256]] of Object.entries(roles)) {
			const asset = selected[role];
			assert.equal(asset.name, name);
			assert.equal(asset.bytes, bytes);
			assert.equal(asset.sha256, sha256);
			assert.match(asset.url, pinned, `${kind}.${role} must be revision-pinned`);
			assert.ok(Number.isSafeInteger(asset.bytes) && asset.bytes > 0);
			assert.match(asset.sha256, hex);
		}
	}
	assert.equal(assets.vad.bytes, 1807522);
	assert.equal(assets.vad.sha256, "a35ebf52fd3ce5f1469b2a36158dba761bc47b973ea3382b3186ca15b1f5af28");
	assert.doesNotMatch(JSON.stringify(assets), /TODO|REPLACE|PLACEHOLDER/i);
});

test("language policy is Russian-first and engine aware", () => {
	assert.deepEqual(languages, [
		"ru", "en", "auto", "kk", "ky", "uz", "be", "fr", "es", "ba", "ka", "hy",
		"ro", "tk", "az", "tg", "de", "it", "nl", "pl", "pt", "tt"
	]);
	assert.deepEqual(languagesForEngine("gigaam-ctc"), ["ru", "en", "auto"]);
	assert.deepEqual(languagesForEngine("gigaam-v4-rnnt"), ["ru", "en", "auto"]);
	assert.deepEqual(languagesForEngine("gigaam-multilingual-v2"), languages);
	assert.throws(() => languagesForEngine("sensevoice"), /Unsupported local speech engine/);
	// GigaAM exports have no native language option; advertised hints are accepted and ignored.
	for (const language of ["ru", "en", "auto"]) {
		assert.equal(mapLanguage("gigaam-ctc", language), "");
		assert.equal(mapLanguage("gigaam-v4-rnnt", language), "");
	}
	for (const language of languages) assert.equal(mapLanguage("gigaam-multilingual-v2", language), "");
	assert.throws(() => mapLanguage("gigaam-ctc", "zh"), SpeechInputError);
	assert.throws(() => mapLanguage("gigaam-v4-rnnt", "kk"), SpeechInputError);
	assert.throws(() => mapLanguage("sensevoice", "ru"), /Unsupported local speech engine/);
});

test("worker config parsing", () => {
	const config = normalizeWorkerConfig(gigaamConfig);
	assert.deepEqual(config, {
		engine: "gigaam-ctc",
		threads: 2,
		segmentSeconds: 30,
		vadThreshold: .5,
		minSpeechSeconds: .25,
		minSilenceSeconds: .5,
		vadOnsetPaddingSeconds: .4,
		maxAudioBytes: 4 * 1024 * 1024,
		tokens: "/models/tokens.txt",
		vad: "/models/silero_vad.onnx",
		model: "/models/model.onnx"
	});
	assert.throws(() => normalizeWorkerConfig({ ...gigaamConfig, engine: "sensevoice" }), /Unsupported local speech engine/);
	assert.throws(() => normalizeWorkerConfig({ ...gigaamConfig, model: "" }), /missing model/);
	assert.throws(() => normalizeWorkerConfig({ ...gigaamConfig, threads: 0 }), /invalid threads/);
	assert.throws(() => normalizeWorkerConfig({ ...gigaamConfig, vadThreshold: 2 }), /invalid vadThreshold/);
	assert.throws(() => normalizeWorkerConfig({ ...gigaamConfig, segmentSeconds: 0 }), /invalid segmentSeconds/);
	assert.throws(() => normalizeWorkerConfig(null), /must be an object/);
	const rnnt = normalizeWorkerConfig(rnntConfig);
	assert.deepEqual(rnnt, {
		engine: "gigaam-v4-rnnt",
		threads: 2,
		segmentSeconds: 30,
		vadThreshold: .5,
		minSpeechSeconds: .25,
		minSilenceSeconds: .5,
		vadOnsetPaddingSeconds: .4,
		maxAudioBytes: 4 * 1024 * 1024,
		tokens: "/models/tokens.txt",
		vad: "/models/silero_vad.onnx",
		encoder: "/models/encoder.int8.onnx",
		decoder: "/models/decoder.onnx",
		joiner: "/models/joiner.onnx"
	});
	assert.throws(() => normalizeWorkerConfig({ ...rnntConfig, decoder: "" }), /missing decoder/);
	assert.deepEqual(normalizeWorkerConfig(multilingualConfig).engine, "gigaam-multilingual-v2");
});

test("native recognizer configuration", () => {
	const gigaam = buildNativeConfig(normalizeWorkerConfig(gigaamConfig));
	assert.deepEqual(gigaam.featConfig, { sampleRate: 16000, featureDim: 64 });
	assert.deepEqual(gigaam.modelConfig.nemoCtc, { model: "/models/model.onnx" });
	assert.equal(gigaam.modelConfig.tokens, "/models/tokens.txt");
	assert.equal(gigaam.modelConfig.numThreads, 2);
	assert.equal(gigaam.modelConfig.provider, "cpu");
	assert.equal(gigaam.modelConfig.debug, 0);
	assert.equal(gigaam.decodingMethod, void 0);
	// Defensive: the literal "auto" is fatal in sherpa-onnx and must never be forwarded.
	assert.throws(() => buildNativeConfig(normalizeWorkerConfig(gigaamConfig), "auto"), SpeechInputError);
	for (const raw of [rnntConfig, multilingualConfig]) {
		const rnnt = buildNativeConfig(normalizeWorkerConfig(raw));
		assert.deepEqual(rnnt.featConfig, { sampleRate: 16000, featureDim: 64 });
		assert.deepEqual(rnnt.modelConfig.transducer, {
			encoder: "/models/encoder.int8.onnx",
			decoder: "/models/decoder.onnx",
			joiner: "/models/joiner.onnx"
		});
		assert.equal(rnnt.modelConfig.modelType, "nemo_transducer");
		assert.equal(rnnt.modelConfig.tokens, "/models/tokens.txt");
		assert.equal(rnnt.decodingMethod, "greedy_search");
	}
});

test("decode length guard protects the native process", () => {
	assert.equal(MIN_DECODE_SAMPLES, 160);
	assert.equal(canDecode(160), true);
	assert.equal(canDecode(161), true);
	assert.equal(canDecode(0), false);
	assert.equal(canDecode(1), false);
	assert.equal(canDecode(16), false);
	assert.equal(canDecode(159), false);
	assert.equal(canDecode(15.5), false);
	assert.equal(canDecode(Number.NaN), false);
});

test("WAV validation and language gating", () => {
	const config = normalizeWorkerConfig(gigaamConfig);
	const audio = canonicalWav(1.5);
	assert.equal(validateWave(audio, 120), 1.5);
	assert.equal(validateInput(config, audio, "ru"), 1.5);
	assert.equal(validateInput(config, audio, "auto"), 1.5);
	assert.throws(() => validateInput(config, audio, "zh"), SpeechInputError);
	assert.throws(() => validateInput(normalizeWorkerConfig(rnntConfig), audio, "kk"), SpeechInputError);
	assert.equal(validateInput(normalizeWorkerConfig(multilingualConfig), audio, "kk"), 1.5);
	assert.throws(() => validateInput(config, audio.subarray(0, 44), "ru"), SpeechInputError);
	assert.throws(() => validateInput({ ...config, maxAudioBytes: 100 }, canonicalWav(1.5), "ru"), SpeechInputError);
	assert.throws(() => validateWave(Buffer.from("not a wav"), 10), /canonical 16 kHz mono PCM16 WAV/);
});

test("worker module exports do not require a model or native addon", () => {
	assert.equal(typeof createTranscriber, "function");
	for (const fn of [buildNativeConfig, normalizeWorkerConfig, startRecognitionServer, validateInput]) {
		assert.equal(typeof fn, "function");
	}
	// Importing the worker must not start the HTTP server or run its entry point.
	assert.equal(typeof process.argv[1], "string");
	assert.doesNotMatch(process.argv[1], /lib\/worker\.js$/);
});

test("worker entry point works through an installation junction", async (t) => {
	const temporary = await mkdtemp(join(tmpdir(), "dsh-ru-junction-"));
	t.after(() => rm(temporary, { recursive: true, force: true }));
	const linkedLib = join(temporary, "lib");
	await symlink(join(root, "lib"), linkedLib, process.platform === "win32" ? "junction" : "dir");
	const result = spawnSync(process.execPath, [join(linkedLib, "worker.js"), "{}"], {
		encoding: "utf8",
		env: { ...process.env, DSH_SPEECH_TOKEN: "a".repeat(64) },
		timeout: 5000
	});
	assert.equal(result.error, void 0);
	assert.equal(result.status, 1, "the entry point must report configuration errors instead of silently exiting");
	assert.match(result.stderr, /Unsupported local speech engine/);
});

test("authenticated loopback transport", async (t) => {
	const token = "a".repeat(64);
	const { server, port } = await startRecognitionServer(token, 20000, (audio, language) => ({
		text: `ok:${language}:${Math.round(validateInput(normalizeWorkerConfig({ ...gigaamConfig, maxAudioBytes: 4 * 1024 * 1024 }), audio, language) * 1000)}`,
		audioSeconds: 1,
		inferenceSeconds: .01
	}));
	t.after(() => new Promise((resolve) => server.close(resolve)));
	const url = `http://127.0.0.1:${port}/transcribe?language=ru`;
	const headers = { authorization: `Bearer ${token}`, "content-type": "audio/wav" };

	const unauthorized = await fetch(url, { method: "POST", headers: { "content-type": "audio/wav" }, body: canonicalWav(.5) });
	assert.equal(unauthorized.status, 401);
	assert.deepEqual(await unauthorized.json(), { error: "Unauthorized" });

	const accepted = await fetch(url, { method: "POST", headers, body: canonicalWav(.5) });
	assert.equal(accepted.status, 200);
	assert.equal((await accepted.json()).text, "ok:ru:500");

	const invalidLanguage = await fetch(`http://127.0.0.1:${port}/transcribe?language=zh`, {
		method: "POST",
		headers,
		body: canonicalWav(.5)
	});
	assert.equal(invalidLanguage.status, 400);
	assert.equal((await invalidLanguage.json()).code, "invalid-input");

	const tooLarge = await fetch(url, { method: "POST", headers, body: Buffer.alloc(20001) });
	assert.equal(tooLarge.status, 413);

	const wrongMethod = await fetch(url, { method: "GET", headers: { authorization: `Bearer ${token}` } });
	assert.equal(wrongMethod.status, 404);
});
