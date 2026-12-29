# Changelog

## 0.2.0-alpha.16

- Export one report or selected device reports with `contextstudio xiaomoshu` from an offline installation. The repository command shares the same implementation. Keep device links stable when authors change display names.
- Preview locally by default. A public listing and the author's original MP4 each need a separate choice. No uploads are performed by the exporter.
- Try the six harzva views on the website and scan the official Xiaomoshu code. The device switcher and player in WeChat are in trial version 1.5.0.
- Resume existing work with one prompt across the homepage, template picker, README and offline reports. Ask once about Pages, listing and optional video after showing the results.

## 0.2.0-alpha.15

- Recognize old motion HTML from alpha.6 through alpha.12, including its embedded audio meter. Use the original file for export without rescanning conversations or executing JavaScript during discovery.

- Use the installed package version in the local workbench, CLI, MCP handshake and annual report download link. Users can upgrade directly from alpha.12. The intermediate alpha.13 and alpha.14 tags were test builds.

- Collect a private snapshot on each computer, then rebuild the individual pages and combined yearbook from one shared folder. Reconcile mirrored inputs, overlapping sessions, calendar days and measured usage before calculating trends. See [multiple devices](docs/MULTI-DEVICE.md).
- Find an existing report or film before scanning. Build a personal Pages site from an existing yearbook, a finished MP4 or WebM, or a set of device snapshots. The scripts only prepare local files.
- Add the template gallery, independent hosting instructions, optional token totals and distributions by month and prompt length. Keep private snapshots separate from the public export.
- Support Node.js 22.13.0 builds without SQLite FTS5 or transaction-state detection. New indexes can use literal search. FTS5 builds backfill from existing rows without rescanning logs. Incompatible readers leave existing FTS5 indexes intact.
- Keep the SDK and native kernel at 0.1.1. The desktop workbench still reads one local profile. The installed CLI supports multi-device reports.

- Count every agent on the animated cover and include the remaining agents in the percentage bar. The five-row limit applies only to the compact ranking.

- Read legacy Kimi CLI and Kimi Code input events alongside current ones. Ignore mirrored context entries and subagents, and keep support for linked profile directories.
- Publish harzva’s device reports and a combined view with monthly comparisons, data coverage and aggregate totals only. Keep the earlier December 26 example separate.
- Export the signed-in user’s public GitHub activity locally and build a self-contained interactive yearbook. See [the guide](docs/GITHUB-YEAR.md).

## 0.2.0-alpha.12

- Open long prompts at the first line on mobile, including when clipboard access fails. Keep the full text selected for manual copying.
- Correct the Mac instructions for both reports and movies. One-time yearbooks can include the phrase chart without granting persistent indexing. Keep the launcher and guide in the repository and check the assembled Mac ZIP in CI.
- Keep the 14 readers, reporting rules, public example, SDK and native kernel unchanged.

## 0.2.0-alpha.11

- Generate a yearbook directly from up to 14 local tool profiles. The GitHub command, installed CLI and workbench share the same readers. An older Context Wrapped export remains optional.
- Keep Codex archives and Claude Code on the 0.1.1 kernel. Adapt the other readers from MIT-licensed Context Wrapped v2.4.0. Prefer dated human turns, skip ambiguous years and keep one vote per input for each phrase.
- Inspect available tools with `--list-sources` or narrow the one-shot scan with `--sources`. The workbench can switch years, preview the report, generate a video and clear the temporary results without adding a search grant.
- Keep local history out of exports. Use the existing project-name visibility controls and review your files before sharing. The long-term index and native SDK are unchanged.

## 0.2.0-alpha.10

- Match agent and model artwork automatically when exporting a movie in the workbench or with the GitHub yearbook command. No separate helper, installation or image import is needed.
- Light up the tools used this year, bounce each mark in time with its sound and move it into the input ranking. Preserve counts for missing images and reduce motion when requested.
- Verify 22 public PNGs covering 23 exact names against pinned sizes and SHA-256. Cache public artwork only, match names locally and embed only the selected rows. Keep manually chosen artwork first. Fall back to names and data when offline or unmatched.
- Switch off automatic artwork in the workbench or with `--no-auto-icons`. The offline player remains self-contained. Existing API clients stay offline unless they explicitly request automatic matching.
- Keep the SDK and native kernel at 0.1.1. Existing indexes and manually saved icons can be used without rescanning.

## 0.2.0-alpha.9

- Remove generated initials from movie rankings and the editor. Only user-selected artwork appears beside a product name. Empty or unreadable artwork leaves the name and data intact.
- Match multiple authorized local files by exact product name in one action. Skip duplicate matches and unknown files. Keep model names separate from tools such as Gemini CLI.
- Let workbench users explicitly remember the icons for the current ranking on this device. Save changes only on Apply and include only the active rows in each film. Offline HTML continues to work without a server.
- Keep the native SDK and kernel at 0.1.1. The update needs no new data source permission or rescan.

## 0.2.0-alpha.8

- Identify 18 tools and 10 model families with animated letter tabs. Generate them offline with the film's clock. No third-party product logo files or remote image requests are included.
- Replace an individual tab with an authorized local PNG, JPEG or WebP in the workbench or standalone editor. Restore the default, preserve aspect ratio and transparency, and omit filenames, metadata and unselected artwork.
- Show small agent shares precisely. Align dense rankings in two columns. Show eligible project short names in the workbench by default, preview them before exporting and switch to aggregate statistics with one checkbox. The HTTP movie API still requires an explicit opt-in for project names.
- Keep the native SDK and kernel at 0.1.1. No rescan is required solely for this update.

## 0.2.0-alpha.7

- Generate an annual highlights movie in one click. Choose a full story, the original 32-second cut or specific scenes in the workbench and the offline HTML player.
- Show agent and project breakdowns, an activity heatmap, a 24-hour clock, conversation lengths and optional analysis of authorized inputs. Project names, topic analysis and the command list are opt-in.
- Add up to six local pictures, reorder or remove them and add optional titles. Re-encode the pictures in the browser and omit filenames and original metadata.
- Import a single-year Context Wrapped JSON summary or embedded HTML report to use additional agents and available model usage. Keep the imported story separate from the local index.
- Retime the score, component sounds and date interactions to the chosen scenes. Keep the native SDK and kernel at 0.1.1.

## 0.2.0-alpha.6

- Generate a 32-second vertical movie from the selected annual snapshot. Export locally to MP4 or WebM and save an interactive HTML copy with independent music and sound effects.
- Drive calendar pages, per-date sounds, peak highlights, weekdays, dialogue depth and rankings from local statistics. When the optional fixed-vocabulary chart is off or empty, show a monthly breakdown.
- Exclude project names, raw prompts, identifiers, log locations and fees from movies. Invalidate stale workbench previews after grant changes.
- Keep the kernel and native SDK at 0.1.1, including streaming support for oversized entries and Zstandard archives.

## 0.2.0-alpha.5

- Upgrade the SDK and all five native packages to 0.1.1. Stream Codex and Claude Code `.jsonl.zst` archives and parse records over 32 MiB in plain and compressed logs.
- Offer the Codex archive directory as a separate opt-in source. Prefer the plain file when both forms are present in the same directory.
- If an active JSONL file grows during parsing, verify its original bytes before accepting the snapshot. The next scan picks up the suffix.
- Report archive reuse and decoding, skipped duplicates and oversized records. Preserve the last successful view if decompression fails.
- Rehearse [upgrade and rollback](docs/RELEASE.md#upgrade-and-rollback) with the previous 0.1.0 SDK and native package. The scanner protocol remains v1.

## 0.2.0-alpha.4

- Scope the annual report, projects, tools, daily activity and downloads to one local calendar year. Split multi-year conversations by dated inputs. The CLI supports `report --year YYYY`.
- Bundle the six Context Wrapped v2.4.0 themes. Compare a 2018 programming language illustration with your own short commands in the selected year. The opt-in ranking exports only fixed vocabulary and counts.
- Invalidate stale previews on grant changes and prevent late exports from replacing a newly selected year.
- Include the Context Galaxy explorer, Spider folder map import, scoped cross-provider recall, observation consolidation and conflict review. Create new directive exports with owner-only permissions on Unix.
- Keep Kernel 0.1.0. This private GitHub prerelease is for offline evaluation. See [verification and rollback](docs/RELEASE.md).

## 0.2.0-alpha.3
- When upgrading from alpha.2, earlier prompts in a session can acquire a more precise timestamp. Affected approvals become stale and require [explicit review](docs/RELEASE.md#upgrade-and-rollback). Back up private state before the first scan.
- Persist Rust delta cursors with local projections; update changed sessions only and recover from stale cursors using full snapshots.
- Preserve unchanged input evidence, approved knowledge and embeddings during append-only refresh.
- Add persistent review history, pending draft edits, revocation watermarks, and stricter project isolation.
- Improve Chinese lexical retrieval and compound identifier search; add synthetic evaluation and delta benchmark scripts.
- Fix Windows file URL and path handling in tests; keep the Kernel and provider protocol ABI unchanged.

## 0.2.0-alpha.2
- Scoped external provider protocol with snapshot/delta, revision and revoke gates.
- Typed Context Graph, lexical/CJK + graph retrieval, optional loopback embeddings with rank fusion and coverage.
- Evidence-linked knowledge/Skill candidates, explicit review and stale invalidation.
- New CLI, browser workbench, SDK and pinned read-only MCP tools.
- Isolated Bot Studio integration candidate; no changes to active host or DSH.
- Kernel ABI remains 0.1.0; fixes canonical-path local revocation.

## 0.2.0-alpha.1
- Portable local workbench, CLI, read-only MCP and SDK over Kernel 0.1.0.
- Per-root metadata or prompt grants, private state, revoke and purge.
- SQLite FTS5/CJK, scoped project identities, evidence memory and Context Packs.
- Packaged cold-start smoke test; host adapter source candidates.
- No public registry release or legacy report parity claim.
