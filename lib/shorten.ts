import * as os from "node:os";
import { pathToFileURL } from "node:url";

const URL_RE = /https?:\/\/[^\s<>\[\]"`']+/g;
const ABS_PATH_RE = /(?:^|[\s`"'(])((?:[A-Za-z]:[\\/]|\/|~\/)[^\s<>\[\]()"`']+)/g;
// An inline markdown link: a bracketed label followed immediately by (…).
// The label may contain balanced square brackets (up to two nested levels,
// enough for `[a [b] c](…)` and a badge like `[![img](…)](…)`); each nesting
// level starts with `[`, so the alternatives never overlap and matching stays
// linear. A `[x]` not followed by (…) is left to the prose passes.
const MD_LINK_RE = /\[(?:[^\[\]]|\[(?:[^\[\]]|\[[^\[\]]*\])*\])*\]\([^)]+\)/g;
// A CommonMark reference definition line: up to three leading spaces,
// [label]:, a destination (<…> or a bare non-whitespace run) and an optional
// quoted or parenthesised title. The space after the colon is optional: in
// CommonMark `[label]:destination` defines the label just like `[label]: …`.
const REF_DEF_RE =
	/^ {0,3}\[[^\]\n]+\]:[ \t]*(?:<[^<>\n]*>|[^\s<>]+)(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?[ \t]*$/gm;
// A CommonMark autolink: <scheme:…> with a 2-32 character scheme and no
// whitespace or inner angle brackets (for example <https://…>, <mailto:…>).
const AUTOLINK_RE = /<[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*>/g;
// A quoted HTML attribute whose value starts with http(s), for example
// href="https://…" or src='https://…'. Rewriting the URL would place a markdown
// link inside the attribute value, which is invalid HTML no renderer recovers.
// Each quote style stops only at its own closing quote, so an apostrophe inside
// a double-quoted URL (`…/it's/…`) keeps the whole attribute protected.
const HTML_ATTR_URL_RE =
	/[A-Za-z_:][A-Za-z0-9_.:-]*\s*=\s*(?:"https?:\/\/[^"\r\n]*"|'https?:\/\/[^'\r\n]*')/g;
// A quoted absolute path that contains whitespace (for example
// "C:/Program Files/app/file.ts"). Linked as a whole or not at all.
const QUOTED_SPACED_PATH_RE =
	/(["'`])((?:[A-Za-z]:[\\/]|\/|~\/)[^\r\n"'`<>\[\]]*\s[^\r\n"'`<>\[\]]*)\1/g;
const WINDOWS_DRIVE_PATH_RE = /^[A-Za-z]:[\\/]/;
const SLOT_RE = /\u0000MD(\d+)\u0000/g;

export type ShortenOptions = {
	maxWidth: number;
	homeDir?: string;
	cwd?: string;
};

export function getMaxLabelWidth(columns: number | undefined = process.stdout.columns): number {
	const cols = typeof columns === "number" && columns > 0 ? columns : 80;
	// Leave room for transcript chrome / markdown punctuation.
	return Math.max(24, cols - 8);
}

export function isTruthyEnv(value: string | undefined): boolean {
	return /^(1|true|yes)$/i.test(value ?? "");
}

export function shouldForceHyperlinks(
	env: NodeJS.ProcessEnv = process.env,
): boolean {
	if (isTruthyEnv(env.FORCE_HYPERLINK)) return true;
	const term = env.TERM_PROGRAM?.toLowerCase() ?? "";
	return term === "orca";
}

function isHighSurrogate(code: number): boolean {
	return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
	return code >= 0xdc00 && code <= 0xdfff;
}

/** Drop a trailing high surrogate left behind by a UTF-16 offset cut. */
function dropTrailingHighSurrogate(value: string): string {
	if (value.length === 0) return value;
	return isHighSurrogate(value.charCodeAt(value.length - 1))
		? value.slice(0, -1)
		: value;
}

/**
 * Keep at most `width` UTF-16 code units, dropping a lone surrogate that the
 * cut would otherwise split off from its pair. Dropping only the orphaned
 * half never costs a whole character: a pair needs two units to fit.
 */
function truncateKeepingCodeUnits(value: string, width: number): string {
	return dropTrailingHighSurrogate(value.slice(0, Math.max(0, width)));
}

/** Take the last `width` code units, widening by one when the window would
 * start with the low half of a supplementary character. */
function takeTailWindow(value: string, width: number): string {
	if (value.length <= width) return value;
	const tail = value.slice(-width);
	return isLowSurrogate(tail.charCodeAt(0)) ? value.slice(-(width + 1)) : tail;
}

function stripTrailingPunctuation(value: string): { core: string; trailing: string } {
	let end = value.length;
	while (end > 0 && /[.,;:!?)\]}'"]/.test(value[end - 1]!)) {
		end -= 1;
	}
	return { core: value.slice(0, end), trailing: value.slice(end) };
}

/** The emphasis run (`*`, `_` or `~~`) immediately before `start`, or "". */
function emphasisOpenerBefore(text: string, start: number): string {
	const char = text[start - 1];
	if (char !== "*" && char !== "_" && char !== "~") return "";
	let begin = start - 1;
	while (begin > 0 && text[begin - 1] === char) begin -= 1;
	const run = text.slice(begin, start);
	return char === "~" && run.length < 2 ? "" : run;
}

/**
 * Split a trailing emphasis run off the URL core so the marker stays prose.
 * The run is a marker when it closes the opener immediately before the URL,
 * or when it is the only run of its character in the URL — an `_` inside a
 * snake_case path is never treated as a marker.
 */
function splitTrailingEmphasis(core: string, opener: string): { core: string; marker: string } {
	const char = core[core.length - 1];
	if (char !== "*" && char !== "_" && char !== "~") return { core, marker: "" };
	let start = core.length - 1;
	while (start > 0 && core[start - 1] === char) start -= 1;
	const marker = core.slice(start);
	if (char === "~" && marker.length < 2) return { core, marker: "" };
	const body = core.slice(0, start);
	if (marker === opener || !body.includes(char)) return { core: body, marker };
	return { core, marker: "" };
}

/**
 * Split a URL match into its href and prose tail. Balanced parentheses belong
 * to the URL; only closing parens in excess of opening ones are prose punctuation.
 * A trailing emphasis run that stays prose is stripped too, then the punctuation
 * and paren passes run again on what the marker left behind (for example `url**.`).
 */
function splitUrlTrailing(raw: string, opener: string = ""): { core: string; trailing: string } {
	let core = raw;
	let trailing = "";
	for (;;) {
		// Separate punctuation first so a prose ')' immediately before it is still
		// visible as an unmatched closing delimiter (for example, "url). ok").
		let punctuationStart = core.length;
		while (
			punctuationStart > 0 &&
			/[.,;:!?\]}'"]/.test(core[punctuationStart - 1]!)
		) {
			punctuationStart -= 1;
		}
		const punctuation = core.slice(punctuationStart);
		const candidate = core.slice(0, punctuationStart);

		let opens = 0;
		let closes = 0;
		for (const char of candidate) {
			if (char === "(") opens += 1;
			else if (char === ")") closes += 1;
		}

		let end = candidate.length;
		while (closes > opens && end > 0 && candidate[end - 1] === ")") {
			end -= 1;
			closes -= 1;
		}

		core = candidate.slice(0, end);
		trailing = candidate.slice(end) + punctuation + trailing;

		const emphasis = splitTrailingEmphasis(core, opener);
		if (!emphasis.marker) return { core, trailing };
		core = emphasis.core;
		trailing = emphasis.marker + trailing;
		opener = "";
	}
}

export function formatUrlLabel(url: string, maxWidth: number): string {
	try {
		const parsed = new URL(url);
		const host = parsed.host;
		const path = `${parsed.pathname}${parsed.search}${parsed.hash}`;
		const tailSource = path === "/" ? "" : path.replace(/\/+$/, "");
		// The tail is sliced from the end, so its first unit can be the low half
		// of a pair; widen the window by one to keep the whole character.
		const tail = takeTailWindow(tailSource, 12);
		if (!tail) {
			if (host.length <= maxWidth) return host;
			return `${truncateKeepingCodeUnits(host, Math.max(1, maxWidth - 1))}…`;
		}
		const candidate = `${host}/…${tail.replace(/^\//, "")}`;
		if (candidate.length <= maxWidth) return candidate;
		const budget = Math.max(8, maxWidth - 1);
		return `${truncateKeepingCodeUnits(candidate, budget)}…`;
	} catch {
		if (url.length <= maxWidth) return url;
		return `${truncateKeepingCodeUnits(url, Math.max(1, maxWidth - 1))}…`;
	}
}

export function formatPathLabel(
	rawPath: string,
	maxWidth: number,
	homeDir: string = os.homedir(),
): string {
	const isWindowsPath = /^[A-Za-z]:[\\/]/.test(rawPath);
	const normalizedPath = isWindowsPath ? rawPath.replaceAll("\\", "/") : rawPath;
	const isWindowsHome = /^[A-Za-z]:[\\/]/.test(homeDir);
	const normalizedHome = isWindowsHome ? homeDir.replaceAll("\\", "/") : homeDir;
	let display = normalizedPath;
	if (isWindowsHome) {
		const trimmedHome = normalizedHome.replace(/\/+$/, "");
		// A drive root must retain its slash: C:/ is absolute, but C: is not.
		const home = trimmedHome.length === 2 ? `${trimmedHome}/` : trimmedHome;
		const comparablePath = normalizedPath.toLowerCase();
		const comparableHome = home.toLowerCase();
		const homePrefix = comparableHome.endsWith("/") ? comparableHome : `${comparableHome}/`;
		if (comparablePath === comparableHome || comparablePath.startsWith(homePrefix)) {
			const relativePath = normalizedPath.slice(home.length).replace(/^\/+/, "");
			display = relativePath ? `~/${relativePath}` : "~";
		}
	} else if (normalizedHome.startsWith("/")) {
		const home = normalizedHome.replace(/\/+$/, "") || "/";
		const homePrefix = home === "/" ? home : `${home}/`;
		if (normalizedPath === home || normalizedPath.startsWith(homePrefix)) {
			const relativePath = normalizedPath.slice(home.length).replace(/^\/+/, "");
			display = relativePath ? `~/${relativePath}` : "~";
		}
	}

	if (display.length <= maxWidth) return display;

	const isHome = display.startsWith("~/");
	const isAbs = display.startsWith("/");
	const drive = display.match(/^([A-Za-z]:)\//)?.[1];
	const isDriveAbs = drive !== undefined;
	const body = isHome
		? display.slice(2)
		: isAbs
			? display.slice(1)
			: isDriveAbs
				? display.slice(3)
				: display;
	const parts = body.split("/").filter(Boolean);
	const file = parts.at(-1) ?? body;
	const first = parts[0];

	let candidate: string;
	if (isHome && first && first !== file) {
		candidate = `~/${first}/…/${file}`;
	} else if (isHome) {
		candidate = `~/…/${file}`;
	} else if (isAbs && first && first !== file) {
		candidate = `/${first}/…/${file}`;
	} else if (isAbs) {
		candidate = `/…/${file}`;
	} else if (isDriveAbs && first && first !== file) {
		candidate = `${drive}/${first}/…/${file}`;
	} else if (isDriveAbs) {
		candidate = `${drive}/…/${file}`;
	} else {
		candidate = `…/${file}`;
	}

	if (candidate.length <= maxWidth) return candidate;
	const budget = Math.max(8, maxWidth - 1);
	return `${truncateKeepingCodeUnits(candidate, budget)}…`;
}

function toFileHref(rawPath: string, homeDir: string, cwd?: string): string {
	let absolute = rawPath;
	if (rawPath.startsWith("~/")) {
		absolute = `${homeDir}${rawPath.slice(1)}`;
	} else if (!rawPath.startsWith("/") && !WINDOWS_DRIVE_PATH_RE.test(rawPath) && cwd) {
		absolute = `${cwd.replace(/\/+$/, "")}/${rawPath}`;
	}
	const isWindowsDrivePath = WINDOWS_DRIVE_PATH_RE.test(absolute);
	// Encode parentheses so the href stays a single markdown link destination.
	return pathToFileURL(absolute, {
		windows: isWindowsDrivePath || process.platform === "win32",
	})
		.href.replaceAll("(", "%28")
		.replaceAll(")", "%29");
}

function protectMatches(text: string, pattern: RegExp): {
	text: string;
	slots: string[];
} {
	const slots: string[] = [];
	const next = text.replace(pattern, (match) => addSlot(slots, match));
	return { text: next, slots };
}

function addSlot(slots: string[], value: string): string {
	const idx = slots.length;
	slots.push(value);
	return `\u0000MD${idx}\u0000`;
}

function restoreSlots(text: string, slots: string[]): string {
	let restored = text;
	// A slot may contain an earlier slot's placeholder; restore until none remain.
	for (let pass = 0; pass <= slots.length && restored.includes("\u0000MD"); pass += 1) {
		restored = restored.replace(SLOT_RE, (_m, idx) => slots[Number(idx)] ?? "");
	}
	return restored;
}

function isQuote(value: string): boolean {
	return value === '"' || value === "'" || value === "`";
}

function rewritePlainSegment(segment: string, options: ShortenOptions): string {
	const homeDir = options.homeDir ?? os.homedir();
	const maxWidth = options.maxWidth;

	// Reference definitions are protected as whole lines first: rewriting the
	// destination would invalidate the definition and every [text][label]
	// usage that resolves through it.
	const protectedDefs = protectMatches(segment, REF_DEF_RE);
	const slots = protectedDefs.slots;
	let text = protectedDefs.text;

	text = text.replace(MD_LINK_RE, (match) => addSlot(slots, match));

	// Autolinks are copied through as written: rewriting the URL inside the
	// angle brackets would turn <https://…> into literal text, not a link.
	text = text.replace(AUTOLINK_RE, (match) => addSlot(slots, match));

	// A quoted HTML attribute holding a URL is copied through byte-identical:
	// a markdown link inside the attribute value would corrupt the tag.
	text = text.replace(HTML_ATTR_URL_RE, (match) => addSlot(slots, match));

	// URLs (rewritten or not) are protected so the path passes never link a
	// path-looking fragment inside an http(s) URL.
	text = text.replace(URL_RE, (raw, offset: number, whole: string) => {
		const opener = emphasisOpenerBefore(whole, offset);
		const { core, trailing } = splitUrlTrailing(raw, opener);
		if (core.length <= maxWidth) return addSlot(slots, raw);
		const label = formatUrlLabel(core, maxWidth);
		return `${addSlot(slots, `[${label}](${core})`)}${trailing}`;
	});

	// Quoted paths containing spaces are linked as a whole before the
	// whitespace-delimited pass below could link only their first word.
	text = text.replace(QUOTED_SPACED_PATH_RE, (full, quote: string, pathPart: string) => {
		const { core, trailing } = stripTrailingPunctuation(pathPart);
		if (core.length <= maxWidth || /\s$/.test(core)) return full;
		const label = formatPathLabel(core, maxWidth, homeDir);
		const href = toFileHref(core, homeDir, options.cwd);
		return `${quote}${addSlot(slots, `[${label}](${href})`)}${trailing}${quote}`;
	});

	text = text.replace(ABS_PATH_RE, (full, pathPart: string, offset: number, whole: string) => {
		const prefix = full.slice(0, full.length - pathPart.length);
		// A quoted path that continues past whitespace could not be linked as a
		// whole; leave it unchanged rather than linking only its first part.
		const end = offset + full.length;
		if (isQuote(prefix) && /^[ \t]/.test(whole.slice(end, end + 1))) {
			const lineEnd = whole.indexOf("\n", end);
			const rest = whole.slice(end, lineEnd === -1 ? undefined : lineEnd);
			if (rest.includes(prefix)) return full;
		}
		const { core, trailing } = stripTrailingPunctuation(pathPart);
		if (core.length <= maxWidth) return full;
		// Skip URL-looking leftovers.
		if (/^https?:/i.test(core)) return full;
		const label = formatPathLabel(core, maxWidth, homeDir);
		const href = toFileHref(core, homeDir, options.cwd);
		return `${prefix}[${label}](${href})${trailing}`;
	});

	return restoreSlots(text, slots);
}

/** Count the run of `char` starting at `start`. */
function runLength(input: string, start: number, char: string): number {
	let end = start + 1;
	while (input[end] === char) end += 1;
	return end - start;
}

/** True when at most three spaces precede `pos` on its line (CommonMark fence indent). */
function isFenceLineStart(input: string, pos: number): boolean {
	let p = pos;
	let indent = 0;
	while (p > 0 && input[p - 1] === " " && indent < 3) {
		p -= 1;
		indent += 1;
	}
	return p === 0 || input[p - 1] === "\n";
}

/**
 * End of a fenced block opened by a run of `fenceLen` `fenceChar` characters:
 * a closing line with at least `fenceLen` matching characters and nothing else
 * but whitespace. An unterminated fence runs to the end of the input.
 */
function findFenceEnd(input: string, from: number, fenceChar: string, fenceLen: number): number {
	let lineStart = input.indexOf("\n", from);
	if (lineStart === -1) return input.length;
	lineStart += 1;
	while (lineStart < input.length) {
		let p = lineStart;
		let indent = 0;
		while (input[p] === " " && indent < 3) {
			p += 1;
			indent += 1;
		}
		if (input[p] === fenceChar) {
			const len = runLength(input, p, fenceChar);
			if (len >= fenceLen) {
				let end = p + len;
				while (input[end] === " " || input[end] === "\t") end += 1;
				// \r counts as a line ending too, so a CRLF closing line closes the fence.
				if (end >= input.length || input[end] === "\n" || input[end] === "\r") return end;
			}
		}
		const nl = input.indexOf("\n", lineStart);
		if (nl === -1) return input.length;
		lineStart = nl + 1;
	}
	return input.length;
}

/** Start of the next run of exactly `len` backticks at or after `from`, or -1. */
function findBacktickRun(input: string, from: number, len: number): number {
	let i = from;
	for (;;) {
		const at = input.indexOf("`", i);
		if (at === -1) return -1;
		const run = runLength(input, at, "`");
		if (run === len) return at;
		i = at + run;
	}
}

/**
 * Rewrite long bare URLs/paths into short markdown links, copying code regions
 * through unchanged: ``` and ~~~ fenced blocks and inline backtick code spans.
 */
export function shortenAssistantText(input: string, options: ShortenOptions): string {
	if (!input || options.maxWidth < 8) return input;

	const parts: string[] = [];
	let segStart = 0;
	let i = 0;
	let tilde = input.indexOf("~~~", 0);
	while (i < input.length) {
		if (tilde !== -1 && tilde < i) tilde = input.indexOf("~~~", i);
		const tick = input.indexOf("`", i);
		const start = tick === -1 ? tilde : tilde === -1 ? tick : Math.min(tick, tilde);
		if (start === -1) break;
		const char = input[start]!;
		const run = runLength(input, start, char);
		let end = -1;
		if (run >= 3 && isFenceLineStart(input, start)) {
			end = findFenceEnd(input, start + run, char, run);
		} else if (char === "`") {
			// An inline span opened by N backticks only closes on a run of exactly N.
			const close = findBacktickRun(input, start + run, run);
			if (close !== -1) end = close + run;
		}
		if (end === -1) {
			// Not a code region; keep scanning with the prose segment intact.
			i = start + run;
			continue;
		}
		parts.push(rewritePlainSegment(input.slice(segStart, start), options));
		parts.push(input.slice(start, end));
		segStart = end;
		i = end;
	}
	parts.push(rewritePlainSegment(input.slice(segStart), options));

	return parts.join("");
}
