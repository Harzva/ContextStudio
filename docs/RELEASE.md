# Release gates

1. Source repository: synthetic fixtures and explicit package allowlists only. Never publish real reports, evidence packs, memory profiles or raw logs. Run npm run pack:check and review both filenames and contents, licenses and dependencies.
2. Run five native CI jobs: Rust tests, package smoke, CLI/SDK tests and isolated-home install. Preserve results and checksums. Windows ACL and browser/desktop interaction require separate acceptance.
3. Confirm npm identity with npm whoami --registry=https://registry.npmjs.org. Query exact package names/versions and compare existing integrity. 404 is not ownership. Never write credentials to code/logs.
4. Verify seven tarballs against SHA256SUMS and dry-run each publish. Publish five native packages first, SDK next, CLI last as prerelease (dist-tag next). If partial publication fails, reconcile exact version/integrity before resuming.
5. On each platform, verify npm install --include=optional contextstudio@0.2.0-alpha.2 using only the CLI name and an empty cache from the public registry. Local tarball tests are not public-registry tests.
6. GitHub Release only after gates pass; include checksums, platform matrix, changelog, known limitations. Pin versions for rollback; preserve state only for compatible schemas. Plan migration before schema changes.

Alpha.1: independent Apple Silicon clean-home installations passed on two Macs. Alpha.2 has separate regression and isolated-package acceptance; host integration and real embedding model quality are pending. Public npm, public GitHub Release, native Windows/Linux runtime, desktop/visual QA and legacy migrations are not complete.
