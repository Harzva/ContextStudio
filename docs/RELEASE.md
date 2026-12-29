# Release gates

## 0.2.0-alpha.16 · GitHub prerelease

The previous published build is alpha.15. The intermediate alpha.13 and alpha.14 tags were test builds. Pass `alpha.13` or `alpha.14` as the third migration argument to check those builds.

The CLI requires `contextstudio-kernel@0.1.1` and one matching 0.1.1 native package. The [package workflow](../.github/workflows/package.yml) assembles one candidate containing seven tarballs, `SHA256SUMS.alpha.16` and `manifest.json`. Publish the tested prerelease to GitHub only with authorization. npm publication and visibility changes require separate approval. The workflow never publishes packages.

Use the exact source revision and Actions run recorded in the release notes. Confirm the run completed for macOS arm64/x64, Linux musl arm64/x64 and Windows x64. Review the Windows ACL report, the signature checks and the upgrade results. An unsigned package can pass CI. Report any missing publisher signatures explicitly.

The locked build compiles Zstandard from the bundled C sources with the target toolchain. Leave `ZSTD_SYS_USE_PKG_CONFIG` unset. Linux hosts need musl-tools. The Windows build uses MSVC with a static runtime. The archive reader needs no system Zstandard library or executable. Review each new locked dependency and its license in `crates/kernel/THIRD_PARTY_NOTICES.txt` before adjusting the package verifier.

## Recheck the downloaded set

Use a clean checkout of the build commit, Node 24.16.0 with npm 11.13.0, and Python 3.9+. The installation smoke test uses Node's Zstandard compressor to produce a synthetic frame. The installed CLI itself supports Node 22.13+.

Set `GITHUB_RUN_ID` to the trusted Actions run ID. Verify the artifact digest against GitHub independently. Keep the downloaded set in a new directory, separate from previous versions and local staging.

```sh
export GITHUB_RUN_ID
gh run download "${GITHUB_RUN_ID:?Set the verified Actions run ID}" --name contextstudio-0.2.0-alpha.16 --dir candidate
python3 scripts/release.py verify candidate
python3 scripts/release.py dry-run candidate
node scripts/smoke-install.mjs candidate fixtures
python3 scripts/registry-smoke.py candidate
```

The verifier checks the run ID, Git revision, Cargo lock, archive members, package identities, dependencies, source bytes, SHA-256 and npm SHA-512 integrity. Compare the seven hashes against the release notes as a separate check. The offline install test reads a compressed record larger than 32 MiB, checks a warm scan, rejects a truncated frame, verifies the last good view and retries after repair. It also checks source revocation and the bundled annual report.

The loopback test serves the verified set on a temporary local port. It installs the CLI by name, checks all seven lockfile entries and requires exactly one matching native package on disk. For local development only, `python3 scripts/registry-smoke.py platform --host-only` accepts the three-package `platform` directory produced by `scripts/release.py stage` for this host, including its manifest and checksums. The combined candidate still requires the full seven-package test.

Use synthetic fixtures and explicit package allowlists. Keep credentials, private reports, raw logs, evidence packs, memory profiles and local staging out of release artifacts and logs.

## Xiaomoshu export acceptance

Check the installed command in an empty project using the verified local tarballs. The installation smoke test lists the generated device pages, previews them without a listing, then selects one by stable ID under a new label. Confirm there is no uploaded data or inferred movie. For the optional film path, compare the exported bytes to the selected MP4, open both the film and the report offline, then repeat without `--video`. That fresh output must contain neither the film nor a link to it. Never include an access-limited trial QR code in the site or release.

## Apple silicon quick start

After verifying the candidate and setting its trusted Actions run ID, run `python3 scripts/release.py mac candidate quickstart.zip`. The command checks the manifest and builds a new archive from the three matching packages and the [tracked launcher and guide](../scripts/macos/). Never copy the instructions from a previous release. Open the final archive on an isolated profile and check both the initial one-time scan and the optional persistent index. When dated input is available the first scan should select the personal phrase chart. Verify the unchecked case and a year with no matches as well.

## Upgrade and rollback

1. Stop all writers, including the web server, and check for an active lock. Store a private copy of the entire state tree including grants, SQLite sidecars and the kernel cache. Verify every file digest. Preserve private directory permissions (0700 on Unix) or equivalent Windows account ACLs. Retain the previous release and its checksums separately.
2. Install the new CLI, SDK and matching native package together in a fresh project. Test an isolated copy first. Check grants, metadata restrictions, external revision watermarks, search, memory and review history. A new parser may refresh existing cache entries. Grant archived directories explicitly. If an archive fails to decode, repair the source and retry the scan. Review any changed evidence before approving a replacement.
3. To roll back, stop writers again and move upgraded state aside. Reconcile any revocations, grants and edits made after the backup. Restore the verified backup into an empty private directory. Run the old CLI and kernel only on the restored copy. Verify SQLite integrity, source visibility, search and review history before resuming.

Rehearse with separate, verified release directories. Each needs its CLI, SDK, host tarball and corresponding SHA-256 list. The first argument is always the new alpha.16 directory (kernel 0.1.1). The second is the previous release (kernel 0.1.1 for alpha.5 through alpha.15, 0.1.0 for alpha.4 and alpha.2). The default starting version is alpha.15.

```sh
node scripts/verify-migration.mjs candidate previous-alpha15
node scripts/verify-migration.mjs candidate previous-alpha12 alpha.12
node scripts/verify-migration.mjs candidate previous-alpha11 alpha.11
node scripts/verify-migration.mjs candidate previous-alpha10 alpha.10
node scripts/verify-migration.mjs candidate previous-alpha9 alpha.9
node scripts/verify-migration.mjs candidate previous-alpha8 alpha.8
node scripts/verify-migration.mjs candidate previous-alpha7 alpha.7
node scripts/verify-migration.mjs candidate previous-alpha6 alpha.6
node scripts/verify-migration.mjs candidate previous-alpha5 alpha.5
node scripts/verify-migration.mjs candidate previous-alpha4 alpha.4
```

The older alpha.2 schema has an additional migration and may require fresh approval after an evidence timestamp changes. To exercise that path with archived alpha.2 packages, run `node scripts/verify-migration.mjs candidate previous-alpha2 alpha.2`. All rehearsals use isolated synthetic state, compare backup bytes and restore the previous version before checking access again.

## Movie acceptance

Use only synthetic logs for release tests. Check the annual form with and without prompt access, month fallback, command opt-in, cancel and a different year. Verify default highlights before opening the editor. Test the full and short cuts, custom selection, picture limits, title retention, separate annual summary import, optional summaries, anonymized projects, and omitted fields in the offline data. Open the self-contained HTML with networking disabled. Validate both tracks of a saved video, including timing and audio. The CLI smoke test checks the installed offline movie assets on each platform. The codec chosen at runtime depends on the browser and operating system. See [asset sources](../packages/cli/lib/motion/SOURCES.md).

To test a clean install with a local copy of Playwright, desktop Chrome and ffprobe, run the following from the checkout. Set `MOVIE_PLAYWRIGHT` to the module entry point if it is outside the Node search path. This developer-only test exports a real video, recuts a saved HTML with a synthetic picture, checks a leap-day tap offline, exercises the HTML fallback without AudioEncoder, then checks that revocation blocks subsequent downloads.

```sh
node scripts/smoke-movie.mjs /path/to/node_modules/contextstudio
```

On a clean profile, verify one-click export in the workbench and with the repository command. A cold cache must fetch the same fixed set regardless of the ranking. Check the 22 byte counts and digests against the pinned upstream files and the 23 product mappings. Verify the active count, total inputs, bounce cues and final rank. An unmatched product still lights up, without a substitute logo. Re-export without network access, then repeat with an empty cache and with automatic artwork disabled. Check the encoded frames as well as the embedded images. The isolated preview and downloaded file must make no external requests.

Test the icon editor with a locally generated synthetic PNG. Exercise a name-only fallback, exact batch matches, conflicting filenames, replacement, opt-in persistence, removal after a restart, cancellation, a rejected SVG and deselection of an entire ranking. Verify that no third-party logo files, account files or private reports are added to the installer, npm contents, quickstart bundle or editable HTML demo. The approved public harzva case may appear in the rendered MP4 and on the homepage. Check that no other private data, paths, credentials, or unused artwork enter the release. See [the artwork inventory](MOVIE-ARTWORK.md).

## Before stable or npm distribution

- Confirm the reviewed revision, trusted run and intended audience. Keep the exact tested tarballs.
- Sign each applicable executable **before** `pack.mjs --native-only`. Verify the publisher identity and extracted signature on each target. Any executable change requires a fresh package, manifest, checksums and repeat of all acceptance tests.
- Confirm npm identity, package ownership, version availability and explicit publication authority. Stop on any integrity mismatch. Publish the five `contextstudio-kernel-<platform>-<arch>@0.1.1` packages first, then `contextstudio-kernel@0.1.1`, then `contextstudio@0.2.0-alpha.16` with the `next` dist-tag.
- Run `node scripts/smoke-install.mjs candidate fixtures public` on each target with fresh state and an empty npm cache. This installs the CLI by name from the public registry and compares integrity with the downloaded manifest.
- Include the final checksums, platform results, [changelog](../CHANGELOG.md), known limitations and rollback instructions in the authorized release. Track live host integration, production migration and model evaluation separately in the [roadmap](ROADMAP.md).

## Historical verification

Alpha.4 used the 0.1.0 kernel. Use its own checkout, run ID, artifact and `SHA256SUMS.alpha.4` to verify that release. Earlier [run #4](https://github.com/Harzva/ContextStudio/actions/runs/48949314222) verified an [alpha.3 candidate](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/artifacts/16606042642) at `3d75ab6`. Its [verification report](ALPHA3-VERIFICATION.md) describes the earlier platform, migration and workbench checks. Each new release requires fresh results.
