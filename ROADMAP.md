# Roadmap

> Living roadmap for `pi-short-links` — a Pi package that shortens long URLs and
> file paths in assistant output so OSC 8 / click targets fit the pane width.
> The published npm artifact is
> [`pi-short-links`](https://www.npmjs.com/package/pi-short-links).

This file exists so the **Weekly maintenance seed planner** (and any human
maintainer) can pick the next bounded micro-maintenance candidate without
re-discovering project state. Update it whenever a release ships, a backlog
item is resolved, or the seed backlog is exhausted. `tests/roadmap.test.mjs`
guards this file against drifting back to template content.

Status snapshot date: **2026-12-08**.

---

## 1. Current status

| Aspect | State |
|---|---|
| Root `package.json` version | `0.2.15` |
| Latest published npm version | `0.2.14` (npm `latest`, published 2026-12-08 via Trusted Publishing; matches the `v0.2.14` tag) |
| Latest `CHANGELOG.md` entry | `0.2.15 - 2026-12-08` — emphasis markers (`**`, `*`, `_`, `~~`) around a long URL stay outside the label and href; not published yet |
| Latest GitHub release / tag | `v0.2.14` |
| Next planned version | `0.2.16` (patch — the next maintenance fix promoted from the seed backlog; not bumped or scheduled yet) |
| CI (`.github/workflows/ci.yml`) | `npm run ci` on ubuntu + windows: typecheck, `node --test`, real-host Pi SDK smoke (`smoke:pi`), no-`NPM_TOKEN` guard, `npm pack --dry-run` |
| Pi SDK alignment | `@earendil-works/*` devDependencies pinned to `1.8.0`; peer dependency ranges stay `*` |

---

## 2. Shipped behaviour

Recap of `README.md` and `CHANGELOG.md` only — see those files for detail.

- **URL shortening** (0.1.0): long bare `http(s)` URLs in assistant text become
  pane-fitting markdown links `[host/…tail](full-url)`; short URLs are left alone.
  Emphasis markers (`**`, `*`, `_`, `~~`) wrapping a URL stay outside the label
  and href (0.2.15).
- **Path shortening** (0.1.0): absolute, `~/` and Windows-drive paths become
  `[~/dir/…/file](file://…)` links; home paths render `~`-relative. Quoted
  absolute paths containing spaces are linked as one `file://` link or left
  unchanged — never split at the space.
- **OSC 8 forcing** (0.1.0): `FORCE_HYPERLINK=1` (also `true`/`yes`) or
  `TERM_PROGRAM=Orca` turns Pi TUI hyperlinks on.
- **Constructs left untouched:**
  - fenced code blocks (```` ``` ```` and `~~~`) and inline code spans (0.2.8),
    including CRLF closing fence lines (0.2.11);
  - existing markdown link destinations, including labels with balanced
    brackets and badge links like `[![img](…)](…)` (0.2.13);
  - angle-bracket CommonMark autolinks `<https://…>`, `<mailto:…>` (0.2.8);
  - CommonMark reference definitions `[label]: destination "title"` (0.2.10);
  - URLs inside quoted HTML attributes such as `href="https://…"` (0.2.12).
- **Surrogate-safe labels** (0.2.8): truncation keeps whole characters when an
  emoji or other supplementary character straddles the cut.
- **Release path:** npm Trusted Publishing, no `NPM_TOKEN`. Releases are
  manual: dispatch `auto-release.yml` from `main`, which creates the
  `v<version>` tag and GitHub Release, then dispatches `publish.yml` for that
  tag. Merging to `main` never publishes; `tests/release-trigger-contract.test.mjs`
  guards the trigger contract. See `docs/release.md`.

---

## 3. Non-goals

- No configurable label format beyond the current `[host/…tail]` /
  `[~/dir/…/file]` scheme.
- No LSP or editor integration.
- No change to Markdown output that Pi itself renders — the extension only
  rewrites assistant text blocks.
- No release/tag automation beyond the existing `auto-release.yml` →
  `publish.yml` workflows; release, publish and version bumps stay human-owned.

---

## 4. Maintenance seed backlog

Each seed is bounded to **30–90 minutes** so the weekly planner can promote one
into a backlog issue. None of them is a release, publish, tag or version bump.
Every problem below was reproduced against `lib/shorten.ts` on the snapshot
date. When a seed's PR merges, remove it here, record the change in
`CHANGELOG.md` under its version, and promote a replacement candidate in the
same PR so the list never drops below three — `tests/roadmap.test.mjs` requires
at least three `### ` seeds.

### SL-01 — Neutralize literal slot placeholders in assistant input

- **Problem:** `lib/shorten.ts` protects constructs with `\u0000MD<n>\u0000`
  placeholders, and `restoreSlots` substitutes every occurrence — including
  placeholders literally present in the assistant input. Verified: input
  `before \u0000MD0\u0000 after <long url>` gets the literal placeholder
  replaced by the generated link, corrupting text the extension never wrote.
- **Scope:** guard `rewritePlainSegment`/`restoreSlots` in `lib/shorten.ts` so
  input-supplied placeholders pass through byte-identical; regression tests in
  `tests/shorten.test.mjs`.
- **Estimate:** ~60 min
- **Acceptance criteria:** a message containing a literal `\u0000MD0\u0000`
  keeps it byte-identical while a long URL in the same message is still
  shortened; existing protection tests stay green; `npm run ci` passes.

### SL-02 — Strip sentence punctuation left inside a URL before an unmatched ')'

- **Problem:** `splitUrlTrailing` strips prose punctuation before balancing
  parentheses, and its punctuation class excludes `)`. When a sentence dot
  sits directly before a closing prose paren — `at (https://example.com/….) end`
  — the dot survives into both label and href (verified).
- **Scope:** re-strip trailing prose punctuation in `splitUrlTrailing` after
  the paren-balancing loop; regression tests beside the existing
  balanced/unmatched-paren cases in `tests/shorten.test.mjs`.
- **Estimate:** ~45 min
- **Acceptance criteria:** `(url.)` yields a href without the sentence dot and
  keeps `.)` as prose; balanced-paren URLs keep their current behaviour;
  `npm run ci` passes.

### SL-03 — Pin behaviour of unquoted paths containing parentheses

- **Problem:** `ABS_PATH_RE` excludes `(` and `)`, so an unquoted absolute
  path containing parentheses (for example
  `/home/demo/projects/build/(artifacts)/releases/2026/final-report.txt`) is
  never linked as a whole. At a normal width it is left entirely unshortened;
  at a narrow width (`maxWidth` 24) only the prefix before `(` becomes a link
  and the remainder stays plain text — verified:
  `[/home/…/build](file:///…)(artifacts)/releases/2026/final-report.txt`. The
  limitation is undocumented and untested, so a regex tweak could change
  either outcome silently.
- **Scope:** regression tests in `tests/shorten.test.mjs` pinning both current
  outcomes — unchanged at a normal width, prefix-only link at `maxWidth` 24 —
  plus a comment on `ABS_PATH_RE` in `lib/shorten.ts` documenting the
  limitation. No behaviour change.
- **Estimate:** ~40 min
- **Acceptance criteria:** tests cover an unquoted paren path at a normal width
  (unchanged) and at `maxWidth` 24 (prefix linked, remainder plain), and the
  existing quoted-spaced-path behaviour (still linked as a whole);
  `npm run ci` passes.

### SL-04 — Direct unit tests for the env and width helpers

- **Problem:** `isTruthyEnv` accepts `1|true|yes` case-insensitively and
  `getMaxLabelWidth` falls back to 80 columns with a 24-column floor, but
  `tests/shorten.test.mjs` only exercises `FORCE_HYPERLINK=1` and two column
  values; `TRUE`, `yes`, `on`, `undefined` and non-positive columns are
  untested (behaviour verified manually on the snapshot date).
- **Scope:** extend `tests/shorten.test.mjs` with direct assertions for
  `isTruthyEnv` and `getMaxLabelWidth` edge cases. Tests only.
- **Estimate:** ~30 min
- **Acceptance criteria:** the new cases pin `TRUE`/`yes` → true, `on`/empty →
  false, `0`/negative columns → the 80-column fallback (with
  `process.stdout.columns` made undefined, so the default parameter cannot
  supply a real width), and `undefined` with a defined
  `process.stdout.columns` → `columns - 8` above the 24-column floor;
  `npm run ci` passes.

---

## 5. Conventions

- **Versioning:** the root `package.json` version is the source of truth; a
  bump and its `CHANGELOG.md` entry land in the same PR. Bump decisions are
  human-owned.
- **`ROADMAP.md` ships nothing:** it is not in the `files` array of
  `package.json`, so editing it does not change the npm artifact. `README.md`,
  `CHANGELOG.md` and `docs/` are packed, so changes there do reach the next
  published package.
- **Publish:** npm Trusted Publishing only. Never add `NPM_TOKEN`. Release and
  publish actions are human-owned; AI agents flag them and stop.
