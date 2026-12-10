# Host integration candidates

These are source-level adapters, not installed or host-certified packages.

- EdgeDeck: uses the existing v2 manifest and workbench invoke contract. Resolve the installed contextstudio CLI from PATH or an explicit absolute CONTEXTSTUDIO_CLI set by the user. No URL triggers, no auto-scan, no raw prompt access.
- Bot Studio: uses openbot.desktop-plugin/1; dependencies must be staged by the host packaging process. Tools are app-visible metadata-only and fail closed without a trusted injected contextProvider. Use the SDK createBotStudioProvider seam and the host-owned revision/authorization resolver. See docs/BOTSTUDIO-HANDOFF.md. Do not enable for model-facing consumption or cross-account reuse.
- Existing Kernel adapter: crates/kernel/adapters/botstudio.cjs uses host grants and a revision check; wire into the real LocalDiscoveryHost only after isolated integration against its current checkout.
- Roundtable: consume the stdio MCP interface as a separately authorized read-only client; no execution or mutation API.
- ContextPress: existing editorial pipeline needs assistant turns, media, token evidence and its own redact/StoryPack semantics. Do not replace it with incomplete metadata. Migrate via a versioned normalized event protocol and parity fixtures.

Never point a different account, project trust domain, or untrusted model at the same private cache.
