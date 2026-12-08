import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const roadmap = await readFile(new URL("../ROADMAP.md", import.meta.url), "utf8");
const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));

test("ROADMAP.md carries no onboarding-template leftovers", () => {
	assert.doesNotMatch(roadmap, /pi-extension-template/);
	assert.doesNotMatch(roadmap, /create-pi-extension/);
	assert.doesNotMatch(roadmap, /sync-template/);
	assert.doesNotMatch(roadmap, /TD-\d/);
});

test("ROADMAP.md states the current package.json version", () => {
	assert.ok(
		roadmap.includes(`\`${pkg.version}\``),
		`ROADMAP.md must state the package.json version ${pkg.version}`,
	);
});

test("README.md and ROADMAP.md agree on the package name", () => {
	assert.ok(readme.includes(pkg.name), `README.md must name ${pkg.name}`);
	assert.ok(roadmap.includes(pkg.name), `ROADMAP.md must name ${pkg.name}`);
});

test("ROADMAP.md lists at least three bounded maintenance seeds", () => {
	const seeds = roadmap.split(/^### /m).slice(1);
	assert.ok(seeds.length >= 3, `expected >= 3 '### ' seed headings, found ${seeds.length}`);
	for (const seed of seeds) {
		const title = seed.split("\n", 1)[0];
		const estimate = seed.match(/\*\*Estimate:\*\* ~?(\d+) min/);
		assert.ok(estimate, `seed '${title}' must have an **Estimate:** line`);
		const minutes = Number(estimate[1]);
		assert.ok(minutes >= 30 && minutes <= 90, `seed '${title}' estimate ${minutes} min must be 30-90`);
		assert.match(seed, /\*\*Problem:\*\*/, `seed '${title}' must have a **Problem:** line`);
		assert.match(seed, /\*\*Scope:\*\*/, `seed '${title}' must have a **Scope:** line`);
		assert.match(seed, /\*\*Acceptance criteria:\*\*/, `seed '${title}' must have an **Acceptance criteria:** line`);
	}
});
