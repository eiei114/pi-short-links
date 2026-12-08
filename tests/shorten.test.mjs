import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import {
	formatPathLabel,
	formatUrlLabel,
	getMaxLabelWidth,
	shortenAssistantText,
	shouldForceHyperlinks,
} from "../lib/shorten.ts";

const LONE_SURROGATE_RE =
	/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function assertNoLoneSurrogate(value, message) {
	assert.equal(LONE_SURROGATE_RE.test(value), false, `${message}: ${JSON.stringify(value)}`);
}

test("getMaxLabelWidth leaves chrome margin", () => {
	assert.equal(getMaxLabelWidth(80), 72);
	assert.equal(getMaxLabelWidth(20), 24);
});

test("shouldForceHyperlinks respects FORCE_HYPERLINK and Orca", () => {
	assert.equal(shouldForceHyperlinks({ FORCE_HYPERLINK: "1" }), true);
	assert.equal(shouldForceHyperlinks({ TERM_PROGRAM: "Orca" }), true);
	assert.equal(shouldForceHyperlinks({ TERM_PROGRAM: "Apple_Terminal" }), false);
});

test("formatUrlLabel keeps host and tail", () => {
	const url =
		"https://docs.google.com/document/d/1yotrdtXibZ_3RFW_N8FCCwvAa8vIa_sgPbRM8KlBKTg/edit";
	const label = formatUrlLabel(url, 48);
	assert.match(label, /docs\.google\.com/);
	assert.match(label, /…/);
	assert.ok(label.length <= 48);
});

test("formatPathLabel uses home + middle ellipsis", () => {
	const home = "/Users/demo";
	const path = `${home}/IMspace/obsidian-note/very/long/dir/file.ts`;
	const label = formatPathLabel(path, 40, home);
	assert.equal(label, "~/IMspace/…/file.ts");
});

test("formatPathLabel abbreviates a POSIX home and its children, but not a sibling", () => {
	const home = "/home/alex";
	assert.equal(formatPathLabel(home, 80, home), "~");
	assert.equal(formatPathLabel(`${home}/src/file.ts`, 80, home), "~/src/file.ts");
	assert.equal(formatPathLabel("/home/alexandra/src/file.ts", 80, home), "/home/alexandra/src/file.ts");
});

test("formatPathLabel handles a trailing slash in the POSIX home fixture", () => {
	const home = "/home/alex/";
	assert.equal(formatPathLabel(`${home}src/file.ts`, 80, home), "~/src/file.ts");
	assert.equal(formatPathLabel("/home/alex", 80, home), "~");
	assert.equal(formatPathLabel(home, 80, home), "~");
});

test("formatPathLabel ignores trailing Windows home separators and compares case-insensitively", () => {
	for (const home of ["C:/Users/Alex/", "C:\\Users\\Alex\\", "C:/Users/Alex//"]) {
		assert.equal(formatPathLabel("c:\\users\\alex", 80, home), "~", home);
		assert.equal(formatPathLabel("c:/users/alex/", 80, home), "~", home);
		assert.equal(formatPathLabel("c:/users/alex/Src/File.ts", 80, home), "~/Src/File.ts", home);
		assert.equal(formatPathLabel("c:\\users\\alexandra\\file.ts", 80, home), "c:/users/alexandra/file.ts", home);
	}
});

test("formatPathLabel keeps a Windows drive-root home distinct from drive-relative paths", () => {
	for (const home of ["C:/", "C:\\", "C://"]) {
		assert.equal(formatPathLabel("c:\\", 80, home), "~", home);
		assert.equal(formatPathLabel("c:\\Src\\File.ts", 80, home), "~/Src/File.ts", home);
		assert.equal(formatPathLabel("c:", 80, home), "c:", home);
		assert.equal(formatPathLabel("c:File.ts", 80, home), "c:File.ts", home);
		assert.equal(formatPathLabel("D:\\Src\\File.ts", 80, home), "D:/Src/File.ts", home);
	}
});

test("shortenAssistantText rewrites long urls outside fences", () => {
	const url =
		"https://docs.google.com/document/d/1yotrdtXibZ_3RFW_N8FCCwvAa8vIa_sgPbRM8KlBKTg/edit";
	const out = shortenAssistantText(`See ${url} please`, {
		maxWidth: 40,
		homeDir: "/Users/demo",
	});
	assert.match(out, /\[docs\.google\.com\/…[^\]]+\]\(/);
	assert.match(out, new RegExp(`\\]\\(${url.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&")}\\)`));
});

test("shortenAssistantText skips fenced code", () => {
	const url =
		"https://docs.google.com/document/d/1yotrdtXibZ_3RFW_N8FCCwvAa8vIa_sgPbRM8KlBKTg/edit";
	const input = ["before", "```", url, "```", "after"].join("\n");
	const out = shortenAssistantText(input, { maxWidth: 40, homeDir: "/Users/demo" });
	const fence = out.slice(out.indexOf("```"), out.lastIndexOf("```") + 3);
	assert.match(fence, new RegExp(url.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&")));
	assert.doesNotMatch(fence, /\[docs\.google\.com/);
});

test("shortenAssistantText leaves ~~~ fenced blocks byte-identical", () => {
	const p =
		"C:/Workspaces/example-project/artifacts/integration-tests/windows/nightly/results/summary.json";
	const options = { maxWidth: 40, homeDir: "/Users/demo" };
	for (const fence of [
		`~~~\n${p}\n~~~`,
		`~~~sh\necho ${p}\n~~~`,
		`~~~\nsee \`${p}\`\n\`\`\`\n${p}\n~~~`,
		`~~~~\n${p}\n~~~~~`,
		`~~~\n${p}`,
	]) {
		assert.equal(shortenAssistantText(fence, options), fence);
	}
});

test("shortenAssistantText shortens prose around a ~~~ fence but not the fence body", () => {
	const p =
		"C:/Workspaces/example-project/artifacts/integration-tests/windows/nightly/results/summary.json";
	const input = `open ${p} ok\n~~~\n${p}\n~~~\ndone`;
	const out = shortenAssistantText(input, { maxWidth: 40, homeDir: "/Users/demo" });
	assert.ok(out.startsWith("open [C:/Workspaces/…/summary.json](file:///C:/Workspaces/"), out);
	assert.ok(out.endsWith(`\n~~~\n${p}\n~~~\ndone`), out);
});

test("shortenAssistantText shortens prose after a fence closed on a CRLF line", () => {
	const p =
		"C:/Workspaces/example-project/artifacts/integration-tests/windows/nightly/results/summary.json";
	const options = { maxWidth: 40, homeDir: "/Users/demo" };
	for (const f of ["~~~", "```"]) {
		const fence = `${f}\r\n${p}\r\n${f}`;
		const input = `${fence}\r\nsee ${p} ok`;
		const out = shortenAssistantText(input, options);
		assert.ok(out.startsWith(`${fence}\r\nsee [C:/Workspaces/…/summary.json](file:///C:/Workspaces/`), out);
		assert.ok(out.endsWith(" ok"), out);
	}
});

test("shortenAssistantText shortens prose around a CRLF ~~~ fence but not the fence body", () => {
	const p =
		"C:/Workspaces/example-project/artifacts/integration-tests/windows/nightly/results/summary.json";
	const input = `open ${p} ok\r\n~~~\r\n${p}\r\n~~~\r\ndone`;
	const out = shortenAssistantText(input, { maxWidth: 40, homeDir: "/Users/demo" });
	assert.ok(out.startsWith("open [C:/Workspaces/…/summary.json](file:///C:/Workspaces/"), out);
	assert.ok(out.endsWith(`\r\n~~~\r\n${p}\r\n~~~\r\ndone`), out);
});

test("shortenAssistantText leaves CRLF fences without a closing line byte-identical", () => {
	const p =
		"C:/Workspaces/example-project/artifacts/integration-tests/windows/nightly/results/summary.json";
	const options = { maxWidth: 40, homeDir: "/Users/demo" };
	for (const fence of [
		`~~~\r\n${p}`,
		`~~~sh\r\necho ${p}\r\n`,
		`\`\`\`\r\n${p}\r\nsee ${p} ok`,
	]) {
		assert.equal(shortenAssistantText(fence, options), fence);
	}
});

test("shortenAssistantText leaves inline code spans with CRLF line endings unchanged", () => {
	const p =
		"C:/Workspaces/example-project/artifacts/integration-tests/windows/nightly/results/summary.json";
	const input = `see \`${p}\r\n${p}\` here`;
	assert.equal(shortenAssistantText(input, { maxWidth: 40, homeDir: "/Users/demo" }), input);
});

test("shortenAssistantText leaves inline code spans unchanged", () => {
	const p =
		"C:/Workspaces/example-project/artifacts/integration-tests/windows/nightly/results/summary.json";
	const url =
		"https://docs.google.com/document/d/1yotrdtXibZ_3RFW_N8FCCwvAa8vIa_sgPbRM8KlBKTg/edit";
	const options = { maxWidth: 40, homeDir: "/Users/demo" };
	assert.equal(shortenAssistantText(`see \`${p}\` here`, options), `see \`${p}\` here`);
	assert.equal(shortenAssistantText(`see \`${url}\` here`, options), `see \`${url}\` here`);
});

test("shortenAssistantText protects a doubled-backtick span containing single backticks", () => {
	const p =
		"C:/Workspaces/example-project/artifacts/integration-tests/windows/nightly/results/summary.json";
	const input = "see ``a `" + p + "` b`` here";
	assert.equal(shortenAssistantText(input, { maxWidth: 40, homeDir: "/Users/demo" }), input);
});

test("shortenAssistantText still shortens a long bare path next to inline code", () => {
	const p =
		"C:/Workspaces/example-project/artifacts/integration-tests/windows/nightly/results/summary.json";
	const input = `open ${p} or \`${p}\` now`;
	const out = shortenAssistantText(input, { maxWidth: 40, homeDir: "/Users/demo" });
	assert.equal(
		out,
		`open [C:/Workspaces/…/summary.json](${pathToFileURL(p, { windows: true }).href}) or \`${p}\` now`,
	);
});

test("shortenAssistantText leaves short urls alone", () => {
	const url = "https://example.com/a";
	const out = shortenAssistantText(url, { maxWidth: 80, homeDir: "/Users/demo" });
	assert.equal(out, url);
});

test("shortenAssistantText leaves angle-bracket autolinks unshortened", () => {
	const options = { maxWidth: 40, homeDir: "/Users/demo" };
	for (const input of [
		"<https://example.com>",
		"<https://example.com/a/very/long/path/that/exceeds/the/width/limit>",
		"<mailto:someone.with.a.long.address@example.com>",
	]) {
		assert.equal(shortenAssistantText(input, options), input);
	}
});

test("shortenAssistantText keeps an autolink intact while shortening a nearby bare URL", () => {
	const autolink = "<https://example.com/a/very/long/path/that/exceeds/the/width/limit>";
	const bare = "https://example.com/a/very/long/path/that/is/certainly/long";
	const out = shortenAssistantText(`see ${autolink} or ${bare} ok`, {
		maxWidth: 40,
		homeDir: "/Users/demo",
	});
	assert.equal(
		out,
		`see ${autolink} or [example.com/…rtainly/long](${bare}) ok`,
	);
});

test("shortenAssistantText keeps lone '<' prose, HTML tags and comparisons as before", () => {
	const options = { maxWidth: 40, homeDir: "/Users/demo" };
	const bare = "https://example.com/a/very/long/path/that/is/certainly/long";
	assert.equal(shortenAssistantText("a < b and <br> stay", options), "a < b and <br> stay");
	assert.equal(shortenAssistantText("a < b", options), "a < b");
	assert.equal(shortenAssistantText("<br>", options), "<br>");
	// A bare long URL immediately after '>' is still shortened.
	assert.equal(
		shortenAssistantText(`<br>${bare} ok`, options),
		`<br>[example.com/…rtainly/long](${bare}) ok`,
	);
	// Whitespace inside the brackets is not an autolink; current behaviour stays.
	assert.equal(
		shortenAssistantText(`a < ${bare} ok`, options),
		`a < [example.com/…rtainly/long](${bare}) ok`,
	);
	// A URL inside a quoted HTML attribute stays byte-identical.
	for (const input of [
		'<a href="https://example.com/some/very/long/deep/path/page.html">the page</a>',
		'<img src="https://example.com/assets/very/long/path/image-name.png" />',
	]) {
		assert.equal(shortenAssistantText(input, { maxWidth: 30, homeDir: "/Users/demo" }), input);
	}
});

test("shortenAssistantText leaves URLs inside single-quoted and other HTML attributes byte-identical", () => {
	const options = { maxWidth: 30, homeDir: "/Users/demo" };
	for (const input of [
		"<a href='https://example.com/some/very/long/deep/path/page.html'>the page</a>",
		"<img src='https://example.com/assets/very/long/path/image-name.png' />",
		'<a data-url="https://example.com/some/very/long/deep/path/page.html">the page</a>',
		'<a href="https://buymeacoffee.com/ekawano114m"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" width="217" height="60"></a>',
		// A quote of the other style inside the value must not end the attribute.
		'<a href="https://example.com/some/very/long/deep/it\'s/page.html">the page</a>',
	]) {
		assert.equal(shortenAssistantText(input, options), input);
	}
});

test("shortenAssistantText keeps a short attribute URL and still shortens bare prose on the same line", () => {
	const bare = "https://example.com/a/very/long/path/that/is/certainly/long";
	const input = `<a href="https://example.com/a">link</a> ${bare} ok`;
	assert.equal(
		shortenAssistantText(input, { maxWidth: 40, homeDir: "/Users/demo" }),
		`<a href="https://example.com/a">link</a> [example.com/…rtainly/long](${bare}) ok`,
	);
});

test("shortenAssistantText leaves reference definitions with a long bare URL byte-identical", () => {
	const url = "https://github.com/eiei114/pi-short-links/blob/main/docs/usage.md";
	const input = `[guides]: ${url}`;
	assert.equal(shortenAssistantText(input, { maxWidth: 40, homeDir: "/Users/demo" }), input);
});

test("shortenAssistantText leaves reference definitions with an angle-bracketed URL byte-identical", () => {
	const url = "https://github.com/eiei114/pi-short-links/blob/main/docs/usage.md";
	const input = `[guides]: <${url}>`;
	const out = shortenAssistantText(input, { maxWidth: 40, homeDir: "/Users/demo" });
	assert.equal(out, input);
	assert.doesNotMatch(out, /\]\(/);
});

test("shortenAssistantText leaves a destination with no space after the colon byte-identical", () => {
	const url = "https://github.com/eiei114/pi-short-links/blob/main/docs/usage.md";
	const options = { maxWidth: 40, homeDir: "/Users/demo" };
	for (const input of [`[guides]:${url}`, `[guides]:<${url}>`]) {
		assert.equal(shortenAssistantText(input, options), input);
	}
});

test("shortenAssistantText keeps short reference destinations and trailing titles as written", () => {
	const options = { maxWidth: 40, homeDir: "/Users/demo" };
	const short = "[guides]: https://example.com/a";
	assert.equal(shortenAssistantText(short, options), short);
	const url = "https://github.com/eiei114/pi-short-links/blob/main/docs/usage.md";
	for (const input of [
		`[guides]: ${url} "Usage guide"`,
		`[guides]: <${url}> 'Usage guide'`,
		`[guides]: ${url} (Usage guide)`,
	]) {
		assert.equal(shortenAssistantText(input, options), input);
	}
});

test("shortenAssistantText protects indented definitions but keeps shortening prose around them", () => {
	const url = "https://github.com/eiei114/pi-short-links/blob/main/docs/usage.md";
	const options = { maxWidth: 40, homeDir: "/Users/demo" };
	for (const indent of ["", " ", "  ", "   "]) {
		const input = `see ${url} ok\n${indent}[guides]: ${url}\n[the docs][guides]`;
		assert.equal(
			shortenAssistantText(input, options),
			`see [github.com/…ocs/usage.md](${url}) ok\n${indent}[guides]: ${url}\n[the docs][guides]`,
		);
	}
	// Four leading spaces are not a definition indent; current behaviour stays.
	const bare = "https://example.com/a/very/long/path/that/is/certainly/long";
	assert.equal(
		shortenAssistantText(`    [guides]: ${bare}`, options),
		`    [guides]: [example.com/…rtainly/long](${bare})`,
	);
});

test("shortenAssistantText leaves a bracketed-label link's destination byte-identical", () => {
	const url = "https://example.com/a/very/long/path/that/is/certainly/long";
	const options = { maxWidth: 40, homeDir: "/Users/demo" };
	for (const input of [
		`[a [b] c](${url})`,
		`[issue [42] discussion](${url})`,
		`[see [the [docs] page]](${url})`,
	]) {
		assert.equal(shortenAssistantText(input, options), input);
	}
});

test("shortenAssistantText leaves an image-in-label link byte-identical", () => {
	const url = "https://example.com/a/very/long/path/that/is/certainly/long";
	const options = { maxWidth: 40, homeDir: "/Users/demo" };
	for (const input of [
		`[![img](x.png)](${url})`,
		`[![img](https://example.com/assets/very/long/path/badge.png)](${url})`,
	]) {
		assert.equal(shortenAssistantText(input, options), input);
	}
});

test("shortenAssistantText keeps ordinary links, images and reference links as before", () => {
	const url = "https://example.com/a/very/long/path/that/is/certainly/long";
	const options = { maxWidth: 40, homeDir: "/Users/demo" };
	for (const input of [`[a](${url})`, `![alt](${url})`, `[a][ref]`]) {
		assert.equal(shortenAssistantText(input, options), input);
	}
});

test("shortenAssistantText still shortens a bare URL next to a bracketed-label link", () => {
	const url = "https://example.com/a/very/long/path/that/is/certainly/long";
	const out = shortenAssistantText(`[a [b] c](${url}) or ${url} ok`, {
		maxWidth: 40,
		homeDir: "/Users/demo",
	});
	assert.equal(
		out,
		`[a [b] c](${url}) or [example.com/…rtainly/long](${url}) ok`,
	);
});

test("shortenAssistantText still treats '[x]' without parentheses as prose", () => {
	const url = "https://example.com/a/very/long/path/that/is/certainly/long";
	const out = shortenAssistantText(`[x] ${url} ok`, {
		maxWidth: 40,
		homeDir: "/Users/demo",
	});
	assert.equal(out, `[x] [example.com/…rtainly/long](${url}) ok`);
});

test("shortenAssistantText rewrites long absolute paths", () => {
	const home = "/Users/demo";
	const path = `${home}/IMspace/obsidian-note/very/long/dir/file.ts`;
	const out = shortenAssistantText(`open ${path}`, {
		maxWidth: 40,
		homeDir: home,
	});
	assert.match(out, /\[~\/IMspace\/…\/file\.ts\]\(file:\/\//);
});

test("shortenAssistantText preserves literal backslashes in POSIX path segments", () => {
	const posixPath = "/a\\b/some/deep/folder/file.ts";
	const expectedLabel = "/a\\b/…/file.ts";
	const out = shortenAssistantText(`open ${posixPath} ok`, {
		maxWidth: 24,
		homeDir: "/Users/demo",
	});
	assert.equal(formatPathLabel(posixPath, 24, "/Users/demo"), expectedLabel);
	assert.ok(out.startsWith(`open [${expectedLabel}](`));
	assert.ok(out.endsWith(") ok"));
});

test("shortenAssistantText rewrites long Windows home paths with either separator", () => {
	const home = path.win32.join("C:\\", "Users", "demo");
	const windowsPath = path.win32.join(
		home,
		"IMspace",
		"obsidian-note",
		"4_Project",
		"Some",
		"Deep",
		"Folder",
		"file.ts",
	);
	const expected =
		"open [~/IMspace/…/file.ts](file:///C:/Users/demo/IMspace/obsidian-note/4_Project/Some/Deep/Folder/file.ts) ok";

	for (const inputPath of [windowsPath, windowsPath.replaceAll("\\", "/")]) {
		assert.equal(
			shortenAssistantText(`open ${inputPath} ok`, {
				maxWidth: 40,
				homeDir: home,
			}),
			expected,
		);
	}
});

test("shortenAssistantText preserves the drive on long Windows paths outside home", () => {
	const windowsPath = path.win32.join(
		"D:\\",
		"work",
		"some",
		"deep",
		"folder",
		"file.ts",
	);
	const expected =
		"open [D:/work/…/file.ts](file:///D:/work/some/deep/folder/file.ts) ok";

	for (const inputPath of [windowsPath, windowsPath.replaceAll("\\", "/")]) {
		assert.equal(
			shortenAssistantText(`open ${inputPath} ok`, {
				maxWidth: 24,
				homeDir: path.win32.join("C:\\", "Users", "demo"),
			}),
			expected,
		);
	}
});

test("shortenAssistantText does not treat a Windows home prefix as a home path", () => {
	const home = path.win32.join("C:\\", "Users", "demo");
	const windowsPath = path.win32.join(
		home + "-extra",
		"IMspace",
		"obsidian-note",
		"4_Project",
		"Some",
		"Deep",
		"Folder",
		"file.ts",
	);
	const expected =
		"open [C:/Users/…/file.ts](file:///C:/Users/demo-extra/IMspace/obsidian-note/4_Project/Some/Deep/Folder/file.ts) ok";

	for (const inputPath of [windowsPath, windowsPath.replaceAll("\\", "/")]) {
		assert.equal(
			shortenAssistantText(`open ${inputPath} ok`, {
				maxWidth: 40,
				homeDir: home,
			}),
			expected,
		);
	}
});

test("shortenAssistantText does not prefix absolute Windows drive paths with cwd", () => {
	const out = shortenAssistantText("open D:/work/some/deep/folder/file.ts ok", {
		maxWidth: 24,
		homeDir: "/Users/demo",
		cwd: "/repo",
	});
	assert.equal(
		out,
		"open [D:/work/…/file.ts](file:///D:/work/some/deep/folder/file.ts) ok",
	);
	assert.doesNotMatch(out, /repo/);
});

test("shortenAssistantText links quoted paths with spaces as a whole", () => {
	const options = { maxWidth: 24, homeDir: "/Users/demo", cwd: "/repo" };
	assert.equal(
		shortenAssistantText('open "D:/work/My Files/deep/folder/file.ts" ok', options),
		'open "[D:/work/…/file.ts](file:///D:/work/My%20Files/deep/folder/file.ts)" ok',
	);
	assert.equal(
		shortenAssistantText("open '/srv/My Files/deep/folder/file.ts'. ok", options),
		`open '[/srv/…/file.ts](${pathToFileURL("/srv/My Files/deep/folder/file.ts").href})'. ok`,
	);
	assert.equal(
		shortenAssistantText('open "C:/Program Files (x86)/deep/folder/app.exe" ok', options),
		'open "[C:/Program Files (x86)/…](file:///C:/Program%20Files%20%28x86%29/deep/folder/app.exe)" ok',
	);
});

test("shortenAssistantText never partially links a quoted path with spaces", () => {
	const options = { maxWidth: 24, homeDir: "/Users/demo" };
	// The "[" in the second word makes the quoted path unlinkable as a whole.
	const input = 'open "D:/work/some/deep/folder/My [draft] file.ts" ok';
	assert.equal(shortenAssistantText(input, options), input);
});

test("shortenAssistantText does not link paths inside http URLs", () => {
	const longUrl = "https://example.com/show(D:/work/some/deep/folder/file.ts)";
	const longOut = shortenAssistantText(`see ${longUrl} ok`, {
		maxWidth: 40,
		homeDir: "/Users/demo",
		cwd: "/repo",
	});
	assert.match(longOut, /^see \[[^\]]+\]\(https:\/\/example\.com\/show\(D:\/work\/some\/deep\/folder\/file\.ts\)\) ok$/);
	assert.doesNotMatch(longOut, /file:\/\//);

	const nested = shortenAssistantText(`see ${longUrl} ok`, {
		maxWidth: 24,
		homeDir: "/Users/demo",
	});
	assert.doesNotMatch(nested, /file:\/\//);
	assert.ok(nested.includes(`(${longUrl})`));
});

test("shortenAssistantText leaves short Windows paths unchanged", () => {
	for (const pathText of ["C:\\Users\\demo\\a.ts", "C:/Users/demo/a.ts"]) {
		assert.equal(
			shortenAssistantText(`open ${pathText} ok`, {
				maxWidth: 40,
				homeDir: path.win32.join("C:\\", "Users", "demo"),
			}),
			`open ${pathText} ok`,
		);
	}
});

test("shortenAssistantText keeps balanced parentheses in the URL href and label", () => {
	const options = { maxWidth: 40, homeDir: "/Users/demo" };

	const wiki = "https://en.wikipedia.org/wiki/International_Space_Station_(ISS)";
	const wikiOut = shortenAssistantText(`see ${wiki} ok`, options);
	assert.equal(
		wikiOut,
		`see [en.wikipedia.org/…tation_(ISS)](${wiki}) ok`,
	);

	const mdn =
		"https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array_(...)";
	const mdnOut = shortenAssistantText(`see ${mdn} ok`, options);
	assert.equal(
		mdnOut,
		`see [developer.mozilla.org/…Array_(...)](${mdn}) ok`,
	);
});

test("shortenAssistantText leaves a prose-wrapping ')' outside the href", () => {
	const url = "https://example.com/a/very/long/path/that/is/certainly/long";
	const out = shortenAssistantText(`see (${url}) ok`, {
		maxWidth: 40,
		homeDir: "/Users/demo",
	});
	assert.equal(
		out,
		`see ([example.com/…rtainly/long](${url})) ok`,
	);
});

test("shortenAssistantText treats an unmatched trailing ')' as prose", () => {
	const url = "https://example.com/a/very/long/path/that/is/certainly/long";
	const out = shortenAssistantText(`see ${url}) ok`, {
		maxWidth: 40,
		homeDir: "/Users/demo",
	});
	assert.equal(
		out,
		`see [example.com/…rtainly/long](${url})) ok`,
	);
});

test("shortenAssistantText keeps a prose ')' outside the link before punctuation", () => {
	const url = "https://example.com/a/very/long/path/that/is/certainly/long";
	const out = shortenAssistantText(`see (${url}). ok`, {
		maxWidth: 40,
		homeDir: "/Users/demo",
	});
	assert.equal(
		out,
		`see ([example.com/…rtainly/long](${url})). ok`,
	);
});

test("shortenAssistantText keeps emphasis markers outside the label and href", () => {
	const url = "https://example.com/some/very/long/deep/path/page.html";
	const options = { maxWidth: 40, homeDir: "/Users/demo" };
	const link = `[example.com/…th/page.html](${url})`;
	for (const marker of ["**", "*", "_", "~~"]) {
		assert.equal(shortenAssistantText(`${marker}${url}${marker}`, options), `${marker}${link}${marker}`);
		assert.equal(
			shortenAssistantText(`see ${marker}${url}${marker} ok`, options),
			`see ${marker}${link}${marker} ok`,
		);
	}
});

test("shortenAssistantText keeps a stray trailing emphasis marker out of the href", () => {
	const url = "https://example.com/some/very/long/deep/path/page.html";
	const options = { maxWidth: 40, homeDir: "/Users/demo" };
	const link = `[example.com/…th/page.html](${url})`;
	for (const marker of ["**", "*", "_", "~~"]) {
		assert.equal(shortenAssistantText(`${url}${marker}`, options), `${link}${marker}`);
	}
});

test("shortenAssistantText keeps emphasis markers outside the link before punctuation", () => {
	const url = "https://example.com/some/very/long/deep/path/page.html";
	const out = shortenAssistantText(`**${url}**. ok`, { maxWidth: 40, homeDir: "/Users/demo" });
	assert.equal(out, `**[example.com/…th/page.html](${url})**. ok`);
});

test("shortenAssistantText never treats a snake_case path underscore as a marker", () => {
	const url = "https://example.com/some/very/long/deep/path/snake_case_names_like_this";
	const options = { maxWidth: 40, homeDir: "/Users/demo" };
	assert.equal(
		shortenAssistantText(url, options),
		`[example.com/…es_like_this](${url})`,
	);
	// A closing '_' paired with an opener stays prose; the path keeps its own '_'.
	assert.equal(
		shortenAssistantText(`_${url}_`, options),
		`_[example.com/…es_like_this](${url})_`,
	);
	// A stray trailing '_' after a path that already contains '_' stays in the href.
	assert.equal(
		shortenAssistantText(`${url}_`, options),
		`[example.com/…s_like_this_](${url}_)`,
	);
});

test("shortenAssistantText keeps balanced parentheses inside emphasis markers", () => {
	const wiki = "https://en.wikipedia.org/wiki/International_Space_Station_(ISS)";
	const out = shortenAssistantText(`_${wiki}_`, { maxWidth: 40, homeDir: "/Users/demo" });
	assert.equal(out, `_[en.wikipedia.org/…tation_(ISS)](${wiki})_`);
});

const EMOJI = "\u{1F600}";

for (const [shape, build] of [
	["home", (n) => `/home/a/proj/${EMOJI.repeat(n)}file.ts`],
	["absolute", (n) => `/srv/proj/${EMOJI.repeat(n)}file.ts`],
	["drive", (n) => `C:/proj/${EMOJI.repeat(n)}file.ts`],
	["relative", (n) => `proj/${EMOJI.repeat(n)}file.ts`],
]) {
	test(`formatPathLabel keeps whole characters when a surrogate pair straddles the ${shape} cut`, () => {
		for (const maxWidth of [15, 24, 40, 48]) {
			for (let n = 1; n <= 12; n += 1) {
				const label = formatPathLabel(build(n), maxWidth, "/home/a");
				assertNoLoneSurrogate(label, `${shape} maxWidth=${maxWidth} n=${n}`);
				assert.ok(label.length <= maxWidth, `${shape} maxWidth=${maxWidth} n=${n}: ${label.length}`);
			}
		}
	});
}

test("formatPathLabel keeps as many whole characters as the width allows", () => {
	const home = "/home/a";
	const path = `${home}/proj/${EMOJI.repeat(12)}file.ts`;
	// The pre-fix label ended "\uD83D…"; the whole last character now fits.
	assert.equal(formatPathLabel(path, 15, home), `~/proj/…/${EMOJI}${EMOJI}…`);
	assert.equal(formatPathLabel(path, 24, home), `~/proj/…/${EMOJI.repeat(7)}…`);
	assertNoLoneSurrogate(formatPathLabel(path, 15, home), "home label");
});

test("formatUrlLabel keeps whole characters when a surrogate pair straddles the cut", () => {
	// An unparsable URL falls back to the raw string, so the cut lands inside a
	// supplementary character there.
	const url = `https://${EMOJI.repeat(7)}:bad/`;
	for (const maxWidth of [12, 20, 40]) {
		const label = formatUrlLabel(url, maxWidth);
		assertNoLoneSurrogate(label, `maxWidth=${maxWidth}`);
		assert.ok(label.length <= maxWidth, `maxWidth=${maxWidth}: ${label.length}`);
	}
	assert.equal(formatUrlLabel(url, 20), `https://${EMOJI.repeat(5)}…`);
});

test("formatUrlLabel keeps a valid URL with supplementary characters surrogate-free", () => {
	const url = `https://example.com/${EMOJI.repeat(12)}file.ts`;
	for (const maxWidth of [12, 20, 30, 40]) {
		const label = formatUrlLabel(url, maxWidth);
		assertNoLoneSurrogate(label, `maxWidth=${maxWidth}`);
		assert.ok(label.length <= maxWidth, `maxWidth=${maxWidth}: ${label.length}`);
	}
	assert.match(formatUrlLabel(url, 30), /^example\.com\/…/);
});

test("shortenAssistantText emits no lone surrogate for an emoji path", () => {
	const home = "/home/a";
	const path = `${home}/proj/${EMOJI.repeat(12)}file.ts`;
	const out = shortenAssistantText(`open ${path} ok`, { maxWidth: 15, homeDir: home });
	assertNoLoneSurrogate(out, "assistant output");
	assert.ok(out.startsWith(`open [~/proj/…/${EMOJI}${EMOJI}…](`), out);
	assert.ok(out.includes(`(${pathToFileURL(path).href})`), out);
});
