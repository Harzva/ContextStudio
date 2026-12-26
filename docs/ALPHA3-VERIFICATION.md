# ContextStudio 0.2.0-alpha.3 verification

**2026-12-12 · NO-GO for public distribution.** The [private CI run #4](https://github.com/Harzva/ContextStudio/actions/runs/48949314222) completed all 13 jobs at [`3d75ab6`](https://github.com/Harzva/ContextStudio/commit/3d75ab6cf6614f7ddb9c12a2d9c77a0f8ee05103) on `ci/alpha3-acceptance-20261212`. The release binaries lack publisher signatures and npm authentication returned E401. The [release checklist](RELEASE.md) remains open.

| State | Evidence |
| --- | --- |
| Implemented | [Workflow](../.github/workflows/package.yml) and [package checks](../scripts/release.py) on the verification branch. The baseline on `main` was `7ce2ff1`. |
| Tested | Five native builds, five offline reinstalls and five CLI-only installs against a loopback registry. One shared CLI and SDK across all platforms. |
| Archived | [Download the seven-package candidate](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/artifacts/16606042642). The five platform archives below were also downloaded and verified. Access requires private repository permission. GitHub reports expiry on 2027-03-12. |
| Published | No npm publish, tag, GitHub Release or visibility change. Public npm install coverage is 0/5. |

## Candidate from run #4

Each target links to its build. The two install results link to the job that fetched the combined archive and ran an explicit offline install followed by an independent CLI-only install using local registry metadata. Each used a new project, home and cache. Linux uses musl. The last column is the executable SHA-256 prefix.

| Target | Rust | npm | Tarballs | Offline / loopback | Kernel |
| --- | ---: | ---: | --- | --- | --- |
| [darwin-arm64](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/job/150552553842) | 10/10 | 15/15 | [3 tarballs](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/artifacts/16606017407) | [PASS / PASS](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/job/150553812958) | `83624200cd3c` |
| [darwin-x64](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/job/150552553831) | 10/10 | 15/15 | [3 tarballs](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/artifacts/16606291991) | [PASS / PASS](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/job/150553812896) | `af8f08ae4bb5` |
| [linux-arm64](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/job/150552553808) | 10/10 | 15/15 | [3 tarballs](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/artifacts/16605993479) | [PASS / PASS](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/job/150553813065) | `63c1013b5dc5` |
| [linux-x64](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/job/150552553851) | 10/10 | 15/15 | [3 tarballs](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/artifacts/16605904206) | [PASS / PASS](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/job/150553812921) | `111c809715b8` |
| [win32-x64](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/job/150552553870) | 10/10 | 15/15 | [3 tarballs](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/artifacts/16606237023) | [PASS / PASS](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/job/150553812906) | `61f1e6dc6a1b` |

The [portable job](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/job/150552486497) created two packages once. The [combiner](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/job/150553715135) downloaded the five separate platform archives and verified their source, contents, dependencies, licenses, versions, digests and shared bytes. A separate local download checked all eight ZIP digests against GitHub, including the common archive and Windows evidence. Reassembling the five downloads locally produced the same seven files, checksum list and manifest as the combined archive. All 15 platform tarball copies matched their corresponding candidate bytes.

- All five SDK smoke tests passed. Both install modes verified the actual native package, CLI and Kernel versions, scan, English and CJK search, review, HTTP authorization, revoke, source preservation, zero bytes on a warm scan and exactly one changed session after an append. The loopback tests also checked all seven npm lockfile integrity values and exactly one installed native dependency.
- All seven offline publish dry-runs matched the recorded SHA-512 values on CI and again locally. There were 44 members across seven archives, including 15 CLI files, nine SDK files and four per native package. Portable files, MIT licenses and notices matched the source. All 38 locked external Rust dependencies and SQLite were covered. The CLI pins SDK 0.1.0, which pins five optional OS/CPU packages. No install scripts. Local screening found no matching user-path, credential or raw-event patterns. This check has limited coverage.
- Ten local negative checks rejected a missing package, an extra hidden file, a symlink, an old version, a changed integrity value, altered checksums, a damaged tarball, a target mismatch, a wrong commit and an extra copy. The verifier also rejected flattened downloads where five separate directories were required.

### Reviewed candidate hashes

Archive digest `sha256:732ccebe4f8291245ebd39c7e9e418c0975897805f783098fc2d34360619621c`. The [manifest](alpha3/manifest.json) contains the seven npm integrity values, executable SHA-256 values, Cargo lock digest, build images, toolchain details and commit. These are the tested **pre-signing** bytes. Any signed replacement requires new digests and full acceptance.

```text
dfd639433c94854c6a92382a83159c7db4e95d25900d37fd003ed25064679a61  contextstudio-0.2.0-alpha.3.tgz
8bab942197d16467ce5c1150f93bf2a2b6d4b03196da27135235c2682ff29415  contextstudio-kernel-0.1.0.tgz
97ffdbf8eea92d04e8a349ec36dd34b9c10e5bdb1252b98492e7865cd0b6c896  contextstudio-kernel-darwin-arm64-0.1.0.tgz
40314b9f7877711b08e38eee17a75c9b5dd3b393fc0d805f8c5f77834c37a29f  contextstudio-kernel-darwin-x64-0.1.0.tgz
ae21ccf700febb80dea01129d34538130c95b74f7de9b812f4be0ac9ae7d0a4c  contextstudio-kernel-linux-arm64-0.1.0.tgz
10518b096a9c3548e01f4befe419516931e8dc1d97e4a5c9fa28bf9dfdb05db2  contextstudio-kernel-linux-x64-0.1.0.tgz
9b2ffc03426eef0bc4766599c093dc9437cf355984f188f711f63a310d5a99e8  contextstudio-kernel-win32-x64-0.1.0.tgz
```

### Signing, isolation and recovery

- Both macOS targets failed the Developer ID requirement. The arm64 Mach-O passed strict ad hoc verification with no team identifier. The x64 executable was unsigned. The Windows PE certificate table was empty and Authenticode returned `NotSigned`.
- The [Windows Server 2022 job](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/job/150553812922) created two disposable non-administrator accounts and exercised their default profiles. Each could read and write its own grants, view and kernel database. All 16 cross-account access attempts were denied, covering reads, writes, file creation and CLI status in both directions. Both accounts could find only their own synthetic marker. [The sanitized evidence](https://github.com/Harzva/ContextStudio/actions/runs/48949314222/artifacts/16606541095) records cleanup. Custom state locations, administrators and managed desktop policies were outside the test.
- The [migration rehearsal](../scripts/verify-migration.mjs) exercised installed alpha.2, the downloaded macOS arm64 candidate and a rollback on Node 24.16.0. Authorizations, metadata boundaries, external scope and memory survived. One earlier input acquired its actual timestamp instead of the session end time. Its body stayed identical, its digest changed and its approved proposal became stale. A newly suggested replacement required explicit approval. The other approval remained valid. The restored three-file snapshot matched all original digests, SQLite checks passed, and both old approvals were readable after rescanning with alpha.2. See [rollback instructions](RELEASE.md#upgrade-and-rollback).

### Workbench interaction

The macOS 26.6.2 arm64 browser run used a separate local installation of the three packages downloaded from #4 and synthetic JSONL only. The Chromium workbench exercised explicit grants, scanning, context search and graph navigation, proposal approval, review history, restart persistence, revocation and backup restoration. The test used a private local server. No live host integration or standalone desktop shell was exercised. The roadmap schedules a separate shell for 1.0.

A separate AppKit test container embedded the downloaded workbench in a nonpersistent WKWebView on this Mac. The native window was visible, was closed and recreated, then refreshed. All three loads showed two synthetic sessions and two inputs. The reopened window was active and key. This covers the window lifecycle inside a test container only. See `.release/qa/window-alpha3/events.jsonl`. Neither the Chromium nor AppKit result covers Windows or Linux desktop interaction.

An independent pseudo-terminal test on macOS started the downloaded CLI three times with an empty synthetic home. Ctrl+C stopped each server. Both old session credentials were rejected with HTTP 401 after restart. Revocation survived a restart, the synthetic log hash stayed unchanged, and reauthorization plus a rescan restored search. See `terminal-restart.json` in the run directory.

Two details affect the user experience. The sources page displays absolute paths for locally detected candidate directories before authorization. None of the detected personal sources was granted or scanned. Avoid capturing these paths when sharing screenshots. Revoking the last local source without external history cleared the index. The report endpoint returned HTTP 400 before and after restart. Opening statistics then showed `No index yet. Add a source and scan first.` in English. The page cleared the old report. A localized empty state remains an open UI issue. See `.release/qa/ui-alpha3/REPORT.md` and `.release/qa/ui-alpha3/ci-artifact-48949314222/` for local evidence.

### What the rebuilds established

Run #3 used Node 24.22.3 with npm 11.19.1 on three runners and Node 24.23.0 with npm 11.21.3 on two. The new workflow pins Node 24.16.0 (npm 11.13.0 in #4), Rust 1.99.1, a locked Cargo dependency tree, explicit target and release profile, source path remapping and MSVC static CRT with `/Brepro`. It forces LF checkout and packs shared executables at 0755 and other shared files at 0644 on Linux. All five runners consumed byte-identical shared tarballs.

The five old local executables contain the Rust 1.99.1 compiler revision. On this Mac, two implicit-target rebuilds using the earlier path mapping differed from the old arm64 binary only in its Mach-O UUID and the first signed page digest. Changing to an explicit target or changing remap flags changed additional bytes. Two clean builds with a fixed explicit target and the same remapped Cargo cache yielded the same hash (`9f6cf810b99e…`). Repacking the old executable reproduced the old native tarball. Local clang 14 / SDK 13.3 and the #4 arm64 runner's clang 17 / SDK 15.5 also differ. These observations establish sensitivity to inputs, without proving cross-host reproducibility or explaining all differences from the unavailable #3 binaries.

Local evidence is under `.release/qa/acceptance-alpha3/48949314222/`. See `jobs.json`, the ZIP receipts, `audit.json`, `migration.json`, `reconciliation.txt` and the candidate folder. Additional evidence is under `.release/qa/repro-alpha3/`, `.release/qa/migration-alpha3/` and `.release/qa/ui-alpha3/`. The original combined ZIP is saved locally as `contextstudio-0.2.0-alpha.3-ci4.zip` in the run directory. The following historical sections retain earlier results and hashes for comparison.

## Native package acceptance · 2026-12-11

[Main run #3](https://github.com/Harzva/ContextStudio/actions/runs/48719698770) and [manual feature-branch run #2](https://github.com/Harzva/ContextStudio/actions/runs/48693639882) both passed at [`7ce2ff1f74b6d831388258f460603a8c9ad31fa6`](https://github.com/Harzva/ContextStudio/commit/7ce2ff1f74b6d831388258f460603a8c9ad31fa6). The feature branch `feat/context-knowledge-20261211` advanced from alpha.2 (`2f05178`) to alpha.3. The SDK and native ABI remain at `0.1.0`.

Each row links to a job in run #3. The last two columns show the first 12 hex digits of the **executable** SHA-256. Linux targets use musl.

| Target | Runner | Rust | npm | Offline install | CI binary | Local binary |
| --- | --- | ---: | ---: | --- | --- | --- |
| [darwin-arm64](https://github.com/Harzva/ContextStudio/actions/runs/48719698770/job/149762804364) | `macos-15` | 10/10 | 15/15 | PASS | `dfaaf63fbe73` | `336adee32ce4` |
| [darwin-x64](https://github.com/Harzva/ContextStudio/actions/runs/48719698770/job/149762804579) | `macos-15-intel` | 10/10 | 15/15 | PASS | `4829d5f2b772` | `4cd8919868a3` |
| [linux-arm64](https://github.com/Harzva/ContextStudio/actions/runs/48719698770/job/149762804142) | `ubuntu-24.04-arm` | 10/10 | 15/15 | PASS | `1030ec68953e` | `73389a274848` |
| [linux-x64](https://github.com/Harzva/ContextStudio/actions/runs/48719698770/job/149762804358) | `ubuntu-24.04` | 10/10 | 15/15 | PASS | `755d46fb59b7` | `f135bbc0eae1` |
| [win32-x64](https://github.com/Harzva/ContextStudio/actions/runs/48719698770/job/149762804471) | `windows-2022` | 10/10 | 15/15 | PASS | `1f0b5e21a66e` | `17d38893b481` |

The [previous workflow](https://github.com/Harzva/ContextStudio/blob/7ce2ff1f74b6d831388258f460603a8c9ad31fa6/.github/workflows/package.yml) built each target, ran the SDK and native package smoke test, checked package allowlists and installed three explicit tarballs in a fresh home and cache on Node 24. The previous macOS revocation and Windows path failures did not recur. This exercise bypassed public npm dependency resolution.

### Artifact retention and package differences

- **0/5 archives in each run.** All five upload steps in #3 warned that `.release/*.tgz` matched no files. The logs show `include-hidden-files: false` and `if-no-files-found: warn`. Both runs returned zero artifacts from the Actions API.
- **Native packages.** All five local tarball SHA-512 values and their executable hashes differ from #3. Each local executable matches its own `kernelSha256`. Those archives are unavailable for a byte-level comparison. See the controlled rebuilds above.
- **Shared packages.** The local CLI npm shasum and SDK integrity matched macOS and Linux. Windows reported different values for both. Repacking isolated copies with CRLF and file modes set to `0666` before `npm pack` reproduced the Windows CLI shasum (`fd84c115…`) and SDK SHA-512 (`oraTfFve…`). Use one CLI and one SDK tarball across all five final install tests.

## Earlier local files · rechecked 2026-12-12 · inspection only

- `npm test` passed 15/15. `npm run pack:check` found zero private paths in the CLI (15 files), SDK (9) or optional legacy staging (50). Legacy staging is excluded from the release.
- All CLI and SDK files matched the checkout. Each native package contained four files. The CLI pins the SDK, which pins five optional native packages. The packages include MIT licenses. Kernel notices list all 38 locked external Rust dependencies and SQLite.
- All seven tarballs passed `(cd .release && shasum -a 256 -c SHA256SUMS.alpha.3)`. Each passed `npm publish --dry-run --offline --ignore-scripts --access=public --tag=next` with matching SHA-512 integrity on npm 11.13.0. These checks apply only to this local set.
- `node scripts/smoke-install.mjs .release fixtures` passed again on macOS arm64 with Node 24.16.0. Two Apple Silicon Macs, including a Mac mini, passed the original isolated installation. Synthetic tests covered graph and review history, provider import and revocation, query isolation, unchanged projections and source preservation. Revocation may retain an empty projection for replay protection.

<details>
<summary>Local SHA256SUMS.alpha.3 · inspection only</summary>

```text
dfd639433c94854c6a92382a83159c7db4e95d25900d37fd003ed25064679a61  contextstudio-0.2.0-alpha.3.tgz
8bab942197d16467ce5c1150f93bf2a2b6d4b03196da27135235c2682ff29415  contextstudio-kernel-0.1.0.tgz
b17f6697693e6542e53c4424f2aba006c682fef2bb273deba791768ef0b7095c  contextstudio-kernel-darwin-arm64-0.1.0.tgz
9493d5a06bd442d54e776c3979246f1f5a878eccab904848c51d5823a18d46f8  contextstudio-kernel-darwin-x64-0.1.0.tgz
5b5fd8add66df8d0278defc1e750b5cad4ef5e3208bd7345eceba00d425cf034  contextstudio-kernel-linux-arm64-0.1.0.tgz
c40b61db0f5173e2b6796cef640693bed09991fd8202fd38c49444d211782b51  contextstudio-kernel-linux-x64-0.1.0.tgz
9ba21d1b5573e6eb032038dfab2fd3c22335ede0f095a43a8711c46a203456bf  contextstudio-kernel-win32-x64-0.1.0.tgz
```

</details>

## Distribution checks · rechecked 2026-12-12

| Check | Result |
| --- | --- |
| Public npm identity | `npm whoami --registry=https://registry.npmjs.org` returned HTTP 401 (E401). Publisher identity and rights remain unverified. |
| Public names and exact versions | The registry returned HTTP 404 for all seven package names and all seven exact versions. No public integrity values were available. A 404 does not establish ownership. |
| Release signatures | Both sets have the same signing gaps. The local macOS arm64 binary has an ad hoc signature. macOS x64 is unsigned. The Windows PE certificate table is empty. Release signing remains open. |
| GitHub | The repository is private. Both the tag list and the Releases list were empty. |
| Independent acceptance | The Windows default-profile test passed in #4. See the interaction coverage above. Public CLI-only installs remain open on all targets. |

## Performance · one local run on synthetic data

The benchmark used `node scripts/benchmark-delta.mjs 500` on 2026-12-11.

| Case | ms | Changed sessions | Returned sessions | Source bytes read |
| --- | ---: | ---: | ---: | ---: |
| Initial | 472 | 500 | 500 | 100030 |
| Unchanged | 32 | 0 | 0 | 0 |
| Append one | 41 | 1 | 1 | 359 |
| Delete one | 40 | 1 | 0 | 0 |

## Retrieval evaluation

The 2026-12-11 run used `node scripts/evaluate-retrieval.mjs --baseline PATH_TO_ALPHA2_LIB` against the actual alpha.2 source with 20 synthetic documents and 17 hand-authored queries.

| Metric | Alpha.2 | Alpha.3 lexical |
| --- | ---: | ---: |
| Recall@5 | 0.4706 | 0.9706 |
| MRR@10 | 0.4706 | 1.0000 |
| nDCG@10 | 0.4680 | 0.9849 |
| Empty results | 9 | 0 |

This development fixture measures lexical regressions. Production retrieval and real embedding quality remain unmeasured. No logs went to external models. The evaluator supports an explicitly configured local embedding endpoint.

## Scope and residual risks

- The original unit test covers an alpha.2-shaped cursorless view. The additional upgrade rehearsal above exercised installed alpha.2 and alpha.3 packages on synthetic data. Legacy report parity and production migration remain open. Back up private state and avoid concurrent writers from different versions. FTS mappings use stable integer keys. Review history retains action, revision, time, reason and digests without full draft bodies.
- Live [Bot Studio authorization and DSH integration](BOTSTUDIO-HANDOFF.md), real embedding-model quality and agent outcomes require separate acceptance. This verification did not modify the hosts, plugin registries, installed apps or private data.

Local evidence under `.release/qa/` includes `local-alpha3-install.json`, `macmini-alpha3-install.txt`, `delta-alpha3.json` and `retrieval-alpha3.json`.
