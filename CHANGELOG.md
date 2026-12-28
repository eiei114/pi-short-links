# Changelog

## [0.2.17] - 2026-12-29

### Changed

- Dependabot: chore(deps-dev): bump the npm-dependencies group across 1 directory with 2 updates (#32).

## [0.2.16] - 2026-12-22

### Changed

- Dependabot: chore(deps-dev): bump the pi-sdk group with 4 updates (#30).

## 0.2.15 - 2026-12-08

### Fixed

- Stop rewriting a URL wrapped in emphasis markers: a long URL inside `**…**`,
  `*…*`, `_…_` or `~~…~~` is shortened with the markers kept outside both the
  label and the href, so the link still opens and the emphasis still renders.
  A stray trailing emphasis marker with no opener also stays out of the href.
  Underscores inside a `snake_case` URL path are never treated as markers, and
  balanced parentheses, prose punctuation and delimiter handling are unchanged.

## 0.2.14 - 2026-12-08

- Pin the development-time Pi SDK dependencies to 1.8.0 (`@earendil-works/pi-agent-core`,
  `@earendil-works/pi-ai`, `@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui`)
  and regenerate the committed Pi SDK smoke evidence against those pins. Peer
  dependency ranges stay `*`; extension behaviour is unchanged.

## 0.2.13 - 2026-12-07

### Fixed

- Never rewrite the destination of a markdown link whose label contains
  balanced square brackets: `[a [b] c](https://…)` and a badge link such as
  `[![img](…)](https://…)` are copied through byte-identical, instead of turning
  the destination into a nested markdown link that renders as literal text.
  Ordinary links, images, reference links, `[x]` prose without parentheses and
  bare URLs keep their behaviour.

## 0.2.12 - 2026-12-05

### Fixed

- Never rewrite a URL inside a quoted HTML attribute: an attribute whose value
  starts with `http://` or `https://` (double- or single-quoted `href=`, `src=`
  or any other quoted attribute) is copied through byte-identical, instead of
  turning the value into a markdown link and corrupting raw HTML such as the
  README badge. Plain prose URLs, autolinks, reference definitions, inline
  links, lone `<` prose and comparisons keep their behaviour.

## 0.2.11 - 2026-12-05

### Fixed

- Recognize a closing code fence that ends a CRLF line: a `~~~` or ```` ``` ````
  closing line ending in `\r\n` now closes the fence instead of leaving it
  unterminated, so prose after a Windows-line-ending fenced block is shortened
  again rather than copied through as code. LF behaviour, fence indent and
  closing-run rules, unterminated fences and inline code spans are unchanged.

## 0.2.10 - 2026-12-05

- Leave CommonMark reference definitions (`[label]: destination "title"`)
  unshortened: the whole definition line — up to three leading spaces, label,
  bare or angle-bracketed destination and optional title — is copied through
  byte-identical instead of rewriting the destination into a markdown link,
  which invalidated the definition and every `[text][label]` usage resolving
  through it. Inline links, autolinks, prose URLs and code passes keep their
  behaviour.

## 0.2.9 - 2026-12-05

- Refresh the README to match shipped behaviour: document quoted absolute
  paths containing spaces in Features, pin the install example to the current
  npm release (`0.2.8`), and describe the manual release flow (dispatch
  `auto-release.yml` from `main`, which then dispatches `publish.yml`).

## 0.2.8 - 2026-12-02

- Leave CommonMark autolinks in angle brackets (`<https://…>`, `<mailto:…>`)
  unshortened: the URL inside an autolink is no longer rewritten into a
  markdown link between the brackets, which rendered as literal text instead
  of a link. Lone `<` prose, HTML tags and comparisons keep their behaviour.
- Leave inline code spans and `~~~` fenced blocks unshortened: the segmenting
  pass now protects both fence delimiters (```` ``` ```` and `~~~`, with info
  strings and CommonMark closing rules) and inline backtick code spans, instead
  of rewriting long paths inside them into literal `[label](file://…)` fragments.
- Shortened URL and path labels keep whole characters when an emoji or other
  supplementary character straddles the cut, instead of leaving a lone surrogate
  that renders as a replacement glyph.

## 0.2.7 - 2026-11-30

- Pin the development-time Pi SDK dependencies to 1.7.0 and regenerate the committed Pi SDK smoke evidence against those pins.

## 0.2.6 - 2026-11-24

- Pin the development-time Pi SDK dependencies to 1.6.0.

## 0.2.5 - 2026-11-18

- Pin the development-time Pi SDK dependencies to 1.5.2.

## 0.2.4 - 2026-11-07

- Verify compatibility with Pi SDK 1.5.0.

## 0.2.3 - 2026-11-07

- Align Pi SDK smoke checks with the exact development dependency pins so SDK upgrades keep passing compatibility validation.

## 0.2.2 - 2026-10-16

- Pin Pi SDK 1.2.0 for development checks and run an isolated real-host compatibility smoke in CI.

## 0.2.1 - 2026-09-27

- chore: periodic patch bump after 7+ days without npm publish

## 0.2.0

- Align repo with the pi-extension-template generated-package shape: canonical README, sibling-matching CI/publish/auto-release workflows, and docs cleanup.
- Remove template placeholders: `example-skill`, `example` prompt, `example-theme`, greeting/dashboard/bridge/layout extensions, the `create-pi-extension` workspace, and bootstrap docs.
- CI now publishes to npm via Trusted Publishing on version bump (version push to main -> tag -> GitHub Release -> publish workflow).

## 0.1.0

- Initial release: force OSC 8 for Orca/`FORCE_HYPERLINK`, shorten long assistant URLs and paths to pane-fitting markdown links.

