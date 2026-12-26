# Release gates

## 0.2.0-alpha.4 · Private GitHub prerelease

Distribute the tested offline build to existing repository members only. Keep the repository private. npm distribution and public release remain out of scope. The platform packages do not have verified publisher signatures.

For this prerelease use the exact commit and Actions run linked in its release notes. Download the combined `contextstudio-0.2.0-alpha.4` artifact into an empty directory, verify its archive digest against GitHub and run the following from a checkout of the same revision. Set `GITHUB_RUN_ID` to the build run number recorded as `run` in the manifest.

```sh
python3 scripts/release.py verify candidate
python3 scripts/release.py dry-run candidate
node scripts/smoke-install.mjs candidate fixtures
python3 scripts/registry-smoke.py candidate
```

Use the SHA-256 list and manifest from that run. Keep the seven tarballs unchanged. The [upgrade and rollback procedure](#upgrade-and-rollback) also applies to this preview. For a public release, complete the additional signing and registry checks below.

## 0.2.0-alpha.3 · Historical verification

**0.2.0-alpha.3 · 2026-12-12 · NO-GO for public distribution.** [Run #4](https://github.com/Harzva/ContextStudio/actions/runs/48949314222) verified one [seven-package candidate](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/artifacts/16606042642) at `3d75ab6` on the private verification branch. The previous two runs at `7ce2ff1` retained no archives. The [verification report](ALPHA3-VERIFICATION.md) distinguishes the new candidate from the older, locally staged files.

## Verified for this candidate

- [x] Rust tests, SDK and native smoke tests, CLI tests, package allowlists and isolated offline installation passed on macOS arm64/x64, Linux musl arm64/x64 and Windows x64.
- [x] Download all five platform archives and compare all 15 tarballs against the combined set. Each archive includes the same CLI and SDK plus one native package. The [workflow](../.github/workflows/package.yml) uses non-hidden, exact staging and fails on missing files.
- [x] Inspect all 44 package members, dependency pins, MIT licenses and third-party notices. Verify seven SHA-256 values, npm integrity values and offline publish dry-runs. Repeat offline and loopback CLI-only installs with the downloaded set on all five targets.
- [x] Verify Windows default-profile isolation with two standard accounts and test macOS arm64 synthetic alpha.2 migration, backup, explicit review and rollback.
- [x] Exercise the macOS arm64 browser workbench using downloaded packages and synthetic logs. Check window recreation and refresh in an isolated AppKit test container. Review the [interaction findings](ALPHA3-VERIFICATION.md#workbench-interaction) before release.
- [x] Keep the previous seven local tarballs separate. That set passed offline dry-runs and fresh-home installation on two Apple Silicon Macs.

## Before publishing to npm

- [ ] **Confirm the release revision.** Review the private branch against `main`. Record the exact source revision and trusted run used for distribution. Do not substitute locally rebuilt binaries.
- [ ] **Verify publisher signatures.** Both macOS packages lack Developer ID signatures. Windows Authenticode reported `NotSigned`. Obtain approved signing identities and repeat the checks below with the signed bytes.
- [ ] **Review interaction coverage.** The statistics page shows an English missing-index error after revoking the last source. Decide whether to accept this behavior for alpha.3. The standalone desktop shell is a future roadmap item. Keep any claims about installed desktop clients separate from desktop browser tests.
- [ ] **Confirm npm authority.** Resolve the 401 from `npm whoami --registry=https://registry.npmjs.org` and confirm publishing rights for each name. A 404 does not grant ownership. For an existing version, verify the owner and compare `dist.integrity` to the selected tarball. Stop on a mismatch. Confirm identity, name ownership, exact version availability and integrity again immediately before publishing.

Use only synthetic fixtures and explicit package allowlists. Keep credentials out of code and logs. Never publish private reports, raw logs, evidence packs, memory profiles or local legacy staging.

## Recheck the downloaded set

Use a clean checkout at the **run's head commit**, Node 24.16.0 including npm 11.13.0, and Python 3.9+. Keep the candidate separate from old `.release` staging. For run #4 use `3d75ab6cf6614f7ddb9c12a2d9c77a0f8ee05103`. Download to a new directory.

```sh
export GITHUB_RUN_ID=48949314222
gh run download "$GITHUB_RUN_ID" --name contextstudio-0.2.0-alpha.3 --dir candidate
python3 scripts/release.py verify candidate
python3 scripts/release.py dry-run candidate
node scripts/smoke-install.mjs candidate fixtures
python3 scripts/registry-smoke.py candidate
```

For a later run, replace both the commit and the run ID. Compare the archive digest with the Actions API and check the seven hashes against the reviewed report as an independent reference. The verifier checks the exact run, Git revision, Cargo lock, archive membership, package identities, dependencies, source bytes, SHA-256 and SHA-512 integrity. The loopback test serves these seven tarballs on an ephemeral local port. It installs only the CLI by name, checks all seven lockfile entries, and requires exactly one matching native package on disk. Record public npm acceptance separately.

Sign each applicable release executable **before** `pack.mjs --native-only` in the trusted build environment. Authenticate the signer and verify the signed executable extracted from each tarball. Any change to executable bytes invalidates the previous native package, `kernelSha256`, archive checksums, integrity and install evidence. Regenerate them, download the resulting seven files and rerun acceptance. Never overwrite files within an accepted set. Publish directly from the accepted tarballs, with no rebuild or repack. A green packaging run can still contain unsigned executables.

## Upgrade and rollback

1. Stop all writers, including the web server. Check for an active lock. Store a private copy of the entire state tree, including grants, SQLite sidecars and the Kernel cache. Verify each file digest. Keep the old CLI, SDK and platform tarball with their checksums. Preserve private directory modes throughout the tree (0700 on Unix) and equivalent per-account ACLs on Windows.
2. Test on an isolated copy first. Check source grants, metadata restrictions, external revision watermarks, memory, search and review history before enabling use. The first alpha.3 scan can change evidence timestamps. For a stale proposal, inspect the original evidence, suggest a replacement and explicitly review it. Never silently reinstate an approval.
3. For rollback, stop writers again and move upgraded state aside. Reconcile post-backup revocations, grants and edits before restoring access. Restore the verified old tree into an empty path with private permissions. Run the old version against that restored copy only. Check SQLite integrity, source visibility, search and review state before resuming.
4. Rehearse with `node scripts/verify-migration.mjs candidate PREVIOUS_DIRECTORY`. The previous directory must contain the alpha.2 tarballs and their checksum list. The exercise creates synthetic state and tests both versions in separate installs. Historical report migration and real user state remain separate work.

## Publication and verification

Require explicit approval for npm publication, GitHub Release and any change to repository visibility. None of these actions is part of the package workflow.

- [ ] Publish the five `contextstudio-kernel-<platform>-<arch>@0.1.0` packages first, then `contextstudio-kernel@0.1.0`, then `contextstudio@0.2.0-alpha.3` with the `next` dist-tag. Verify registry integrity at each stage. After an interruption, reconcile versions and integrity before resuming.
- [ ] On each of the five targets, use a new project, fresh home and empty npm cache. Install only the CLI from the public registry with `npm install --registry=https://registry.npmjs.org --include=optional contextstudio@0.2.0-alpha.3`. Verify automatic selection of the correct native package, CLI and Kernel versions, and a synthetic scan, search, no-change rescan and one-session append. On each target, run `node scripts/smoke-install.mjs candidate fixtures public` to perform that install and compare registry integrity with the downloaded manifest.
- [ ] Create the GitHub Release only after these checks pass. Confirm the intended audience for the private repository. Include the final checksums, platform results, [changelog](../CHANGELOG.md), known limitations and rollback instructions. Pin known-good versions and back up state before migration. Restore only compatible schemas.

Track live Bot Studio and DSH authorization, real-model evaluation, legacy report parity and production migration separately in the [roadmap](ROADMAP.md). The alpha.3 CI result covers none of those claims.
