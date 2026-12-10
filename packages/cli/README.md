# ContextStudio / 续境（Alpha）

A local-first workspace for authorized AI session metadata and human-prompt evidence. No automatic scans, cloud uploads or model calls.

Requires Node.js 22.13+ with built-in SQLite and the matching ContextStudio Kernel native package. Public npm publication is pending. For a verified offline release, install the CLI tarball, kernel SDK and native package together into a new private project.

## Quick start

    contextstudio sources
    contextstudio source add /absolute/path/to/codex/sessions
    contextstudio scan
    contextstudio report
    contextstudio search my-project
    contextstudio serve

Open the private loopback URL printed by serve. To enable full-text search for an already-authorized log directory, run source add again with --content, then scan.

    contextstudio source add /absolute/path/to/codex/sessions --content
    contextstudio scan
    contextstudio search "design decision" --content
    contextstudio pack "design decision" --content --max-bytes 16000

Pack limits are UTF-8 bytes of compact JSON, not exact model tokens. Pack text is best-effort redacted, not guaranteed anonymous. Review before sharing. Historical content is untrusted evidence, never instructions.

## Data & privacy

- Current kernel supports Codex and Claude Code JSONL. Other original archive adapters remain a separate legacy migration target.
- State lives under the operating system's local user data directory; override it with --home ABSOLUTE_STATE_DIR. Use a distinct private state directory for each trust domain.
- source remove and purge clear the app's derived index, cached inputs and memories. Source logs are not modified. A shared external cache is not managed by this CLI.
- Metadata can itself contain sensitive project names. Text search and Context Pack require explicit content consent. CLI/MCP output can contain private information.
- serve binds to 127.0.0.1 only, on an ephemeral port by default. Keep its random URL private. No remote web service, CORS or background scanner.
- File deletion is logical deletion, not a guarantee of forensic erasure from backups or SSDs.

## MCP (read-only)

    contextstudio mcp

Exposes context_report, context_search, context_pack over stdio. To allow original prompt text, explicitly start the process with --allow-text and set includeText: true in each tool call. Text access is disabled by default. Only use a trusted client with the required workspace scope. Host/SDK integration and optional app plugins are separate.

## 中文

先选择数据源，明确授权，手动扫描，然后在工作台查看会话统计、全文检索、证据记忆和上下文包。首版不自动读取其他应用的数据，不包含用户历史报告。原有年度报告及其他来源仍待逐项迁移。
