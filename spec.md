# @ant-design/cli Design Spec

## Overview

A CLI tool for Code Agents to query antd knowledge and analyze antd usage in projects. Agents invoke it via shell commands and parse structured output (JSON/text/markdown) to assist developers working with antd.

## Product Positioning

- **Target user**: Code Agents (Claude Code, Codex, Gemini CLI, etc.)
- **Invocation**: Pure CLI, agents execute via shell
- **Data strategy**: Bundled — all metadata is included in the CLI package, no remote fetch required
- **Output principle**: Concise by default, `--detail` for full information

## Package Structure

Single package:

| Package | Purpose |
|---|---|
| `@ant-design/cli` | CLI logic, globally installed, provides `antd` command |

### Bundled Data

Metadata for all major versions is bundled inside `@ant-design/cli`:

```
@ant-design/cli
└── data/
    ├── versions.json        # version index: minor series → snapshot tag (always plain JSON)
    ├── design-v6.md         # design-language doc for v6 (plain markdown, synced from antd's DESIGN.md, served by `antd design.md`)
    ├── bug-versions.json.br # version ranges used by doctor
    ├── v3.26.20.json.br     # snapshot for 3.26.x
    ├── history-v4-0.br      # snapshots for 4.0.x through 4.5.x
    ├── ...
    ├── v4.24.16.json.br
    ├── history-v5-0.br      # snapshots for 5.0.x through 5.5.x
    ├── ...
    └── v6.7.5.json.br
```

Git stores readable JSON files. Each primary file such as `v6.json` is byte-identical to the latest indexed snapshot for that major. During `npm pack` and `npm publish`, the prepack hook uses Brotli quality 9 and omits the duplicate primary files. The postpack hook removes the generated files.

The latest snapshot of each major stays independently compressed. Older snapshots share a Brotli file per group of six minor series within a major. A group containing only one snapshot keeps its standalone file. Each shared file contains alternating filenames and original JSON bytes, separated and bounded by NUL bytes. JSON escapes NUL, so the reader can locate an exact filename and decode only its JSON after decompressing the group. The CLI and MCP still prefer standalone plain JSON, Brotli or legacy gzip files when present. Prepack removes stale compressed files first so they cannot override the current snapshots.

**`data/versions.json`** maps each minor series to its representative snapshot tag:

```json
{
  "v3": { "3.26": "3.26.20" },
  "v4": { "4.0": "4.0.4", "4.1": "4.1.5", "4.24": "4.24.16" },
  "v5": { "5.0": "5.0.7", "5.29": "5.29.3" },
  "v6": { "6.3": "6.3.2" }
}
```

### Version Snapshot Resolution

When `--version 4.3.5` is requested, `loadMetadataForVersion("4.3.5")` resolves the best snapshot:

1. **Exact minor match** — look up `"4.3"` in `versions.json["v4"]` → e.g. `"4.3.4"` → load `data/v4.3.4.json`
2. **Nearest earlier minor** — if `"4.3"` is absent, find the largest available minor ≤ 4.3 (e.g. `"4.1"`) → load that snapshot
3. **Fallback** — resolve the latest indexed v4 tag, using a standalone `data/v4.json`, `v4.json.br` or `v4.json.gz` if the index is unavailable.

Version ordering uses semver precedence, including prerelease identifiers. For example, `6.0.0-beta.1 < 6.0.0-beta.2 < 6.0.0`.

### Data Layer Notes

- On load, component props are deduplicated by name within each API table (first entry wins). Inheritance links such as `DropdownProps` in `Tabs.MoreProps` may have explanatory text and do not declare properties. Argument shapes such as the alternatives for `ListyScrollToConfig` do not declare ref members. Both single and double Markdown strikethrough indicate deprecation.
- The CLI caches up to 32 distinct snapshot files per process, evicting the oldest entry first. Patch requests resolving to the same file share a single store. The snapshot lists the stable tags covered by `apiVersions`. Components store only changed rows in `apiHistory`, keyed by earlier tag and API table, in descending patch order. A name removes a later addition and a row restores an earlier definition. Component queries, lint, CLI and MCP comparisons replay these changes on copies and apply unambiguous `since` versions.
- Historical component API data comes from the selected minor's release tags. Sync passes their sorted stable versions to extraction via `--api-tags`. The extractor reads older API documents and TypeScript declarations with `git archive`, matching component titles across directory renames and using stable directory names across title changes. Missing English or Chinese component descriptions may fall back to the latest major snapshot. CLI and MCP read only the precomputed API tables and patch history. An empty API stays empty even when the bundled Markdown contains tables.
- The build uses remark with GitHub Flavored Markdown to parse headings, tables, links and strikethrough. It recognizes both `Type` and `type`, preserves inline Markdown and decodes escaped pipes. When a row has extra cells, inline code spans identify unescaped pipes that belong inside a cell. Version badges do not change the owning component. Fenced examples and nested Semantic DOM slot tables are excluded.
- Historical Cascader search options belong to `Cascader.showSearch`. Popover and Popconfirm follow legacy links to Tooltip's common API, keeping Popconfirm's `click` default. Public TypeScript declarations supply missing shared styles and confirm the corrected ColorPicker arrow type.
- For historical ConfigProvider tables, extraction uses the English component name to correct the Chinese `inputNumber` description when it duplicates the Input description.
- Versioned deprecations apply only when the requested version reaches the stated release. DatePicker and RangePicker mark `dateRender` as deprecated from 5.4.0, when `cellRender` became available. Earlier versions, including 5.4.0 prereleases, retain `dateRender` without a warning.
- Week pickers default `showWeek` to true from 5.14.0. Calendar retains deprecated cell render callbacks while their public declarations remain, even when the table omits them. Pagination uses the corrected `size` values from 6.2.0, when the component adopted `SizeType`.
- The 6.3 history checks inherited Select and Slider declarations and runtime deprecation warnings in DatePicker and Drawer. Deprecated rows first documented in 6.3.6 are retained in earlier patches where the source confirms them.
- Each version file contains both `en` and `zh` descriptions, keyed by language
- `semantic` data extracted from `components/*/demo/_semantic.tsx` files, including dotted nested keys such as `popup.root` from quoted locale properties and bracket access (`locale['popup.root']`); escaped quotes and backslashes in localized descriptions are decoded from their source literals.
- Changelog extraction classifies the leading emoji, including `⚡` for performance and `🗑` for deprecation. It recognizes country flags, skips group headings and strips trailing PR and contributor links while preserving inline links, code and scoped package names. It removes control characters such as stray backspaces. English and Chinese bullets are grouped by release and referenced PRs. Within equal-sized groups, component names, identifiers, inline code and shared actions (focus or drag) must give a unique match in both languages. An identifier may lack backticks in one language if it occurs in the same number of entries on both sides. Conflicting components and missing or ambiguous translations fall back to English.
- Only indented changes inherit a component group. A top-level bullet is assigned to a component only when its verb-adjacent candidate matches a real public component directory. Internal, overview, and infrastructure folders such as `style`, `locale`, `theme`, and `version` are excluded. Prose such as “Add the…” otherwise remains under `General`.
- Data is auto-extracted from antd source via `scripts/extract.ts`
- `data/design-v{major}.md` (the design-language document served by `antd design.md`) is **not** extracted but **copied verbatim** from antd's repo-root `DESIGN.md` during sync, since it is hand-curated prose, not derivable data. It is major-grained, so `scripts/sync.ts` checks out each major's latest tag and copies the file to `data/design-v{major}.md` (only `design-v6.md` exists today; antd has not published `DESIGN.md` for v3/v4/v5). If the source `DESIGN.md` is absent for a major, the existing bundled copy is kept rather than deleted.
- For v5+ design tokens, `scripts/sync.ts` fetches `token-meta.json` from the matching published `antd@{version}` tarball for each extracted tag and replaces any previous checkout copy before extraction, so token data cannot be reused across versions. Release values are passed as isolated process arguments rather than shell text; on Windows, npm is invoked through Node's `npm-cli.js` instead of the non-executable `npm.cmd` shim.
- antd 5.0 through 5.6 published only a flat global token map. Component token queries for these snapshots return an empty list. Later snapshots read global and component tokens from the corresponding package.
- The hourly GitHub Actions workflow (`sync.yml`) and local bootstrap extract tags in temporary detached Git worktrees. The source checkout and its local changes remain untouched. Each extraction uses the token data from its own release.
- Sync fails closed if release tags cannot be fetched for any configured major line, instead of publishing partially refreshed data.
- Sync and bootstrap share a staging directory (`data/.sync-stage`). Creating it reserves the data directory for one writer from the initial index read through cleanup. A concurrent writer must retry. Before replacing files, sync backs up existing snapshots. If a rename fails before the index is committed, sync restores replaced files and removes newly added ones. A failed rollback retains the stage and its backups.
- After a forced stop or failed rollback, confirm no writer is running. Keep the stage in place and save a copy of `data/` including the stage before recovery.
  - If `.sync-stage/versions.json` still exists, the old index is live. Restore files that have moved out of the stage from their corresponding backups. Leave files still in the stage alone because backup creation may have been interrupted. Check for newly added, unreferenced files before setting them aside.
  - If `.sync-stage/backup/` exists and the staged index is gone, the new index is live. Keep the new snapshots and avoid restoring old backups. If neither marker remains, compare the live files with a known good checkout before deciding what to keep.
  - Run `npx tsx scripts/validate-data.ts --quiet` and check the affected files against the intended build, including same-version replacements. Remove the stale stage only after verification and restart any MCP process sharing the checkout.
- Sync stages the new snapshots, checks each tag and verifies index references before replacing the files. Rebuilding a snapshot preserves existing component introduction versions (`since`) by name when extraction omits them. The index is replaced last. Cleanup of obsolete files runs after the new index is in place. A missing or older release series stops the update.
- If `versions.json` cannot be parsed, sync fails closed instead of overwriting it with a partial index, so stale snapshot cleanup never runs from corrupted version metadata.
- CI runs `scripts/validate-data.ts --quiet` to check the indexed tags, snapshot identities, primary copies, API fields, demos and global tokens for v5+. A component with only subcomponent API tables counts as populated. For a changelog announcement such as `Input.Search.searchIcon`, validation checks the named subcomponent table.
- For a local rebuild, fetch the antd tags and run `npx tsx scripts/bootstrap-snapshots.ts --antd-dir <path> --major 5 --force`. Omit `--force` to reuse existing snapshots.
- CLI version aligns with the latest antd version (e.g., antd 6.3.2 → CLI 6.3.2)
- The components schema is consistent across major versions to enable cross-version diffing

## Commands

### Root Help

`antd`, `antd -h`, and `antd --help` display the root help. The help output starts with one blank line, a small terminal-optimized Ant Design logo generated from the official SVG followed by a CFonts-rendered `ANT DESIGN CLI` banner using the `tiny` font, the current CLI package version as `@ant-design/cli v{version}`, and a plain solid divider line with the same visible length as the version label, followed by the normal Commander usage, options, and command list.

In an interactive TTY, the logo renders as a pre-generated ANSI truecolor half-block logo and the CFonts banner may render with color/gradient styling when terminal color is supported. The divider remains plain text. Non-TTY output, `NO_COLOR`, or `TERM=dumb` use a pre-generated ANSI-free Unicode fallback for snapshots, pipes, and tests.

The logo is pre-rendered by `npm run generate:logo`, which reads the committed `scripts/assets/antd-logo.svg` and writes fixed constants to `src/output/logo.ts`. Runtime help rendering must not read files, access the network, rasterize SVGs, or depend on image-processing packages such as `sharp`.

The banner is only part of the root help surface. `-V` / `--cli-version` continue to print only the raw CLI version string, and `--version <v>` remains the target antd version flag.

### Knowledge Query

#### `antd list`

List all components with one-line descriptions and categories.

```bash
antd list
antd list --format json
antd list --version 5.0.0
```

JSON output includes bilingual fields:
```json
[
  {"name": "Button", "nameZh": "按钮", "description": "To trigger an operation.", "descriptionZh": "按钮用于开始一个即时操作。", "since": "0.x"}
]
```

#### `antd info <Component>`

Query component API: props, type definitions, default values.

```bash
antd info Button                          # concise: props name, type, default
antd info Button --detail                 # full: + description, since, deprecated, FAQ
antd info Button --version 4.24.0         # v4 API
antd info Button --format json            # structured output for agents
```

JSON output (concise):
```json
{
  "name": "Splitter",
  "description": "Split panels to isolate",
  "props": [
    {"name": "layout", "type": "`horizontal` | `vertical`", "default": "`horizontal`"},
    {"name": "lazy", "type": "`boolean`", "default": "`false`"}
  ],
  "subComponentProps": {
    "Splitter.Panel": [
      {"name": "defaultSize", "type": "`number | string`", "default": "-"},
      {"name": "resizable", "type": "`boolean`", "default": "`true`"}
    ]
  }
}
```

Components without additional API tables omit `subComponentProps`.

Extraction recognizes headings through level six. It keeps sections such as `Checkbox.Group`, `Statistic.Timer`, `Checkbox.Methods` and `ColorPicker.Color` separate from root props. It uses heading anchors to match translated sections and the name column to match method rows. Global-only settings live under `<Component>.Global Config` with the version from the global configuration column. For example, `Button.Global Config` contains `loadingIcon`. A deprecated component prop can share a name with a global setting.

For older tags, the extractor checks that release's ConfigProvider component table for the five Alert icons and Button's loading icon. It exposes them in the same global groups as newer releases. The 6.4.0 documentation move therefore produces no extra additions. The global `Alert.closeIcon` date follows 5.14.0, including the correction to the 6.4.0–6.4.3 tables confirmed in 6.4.4.

Patch comparisons describe the documented API. A later patch can supply a missing row when its explicit `since` falls in the same minor and is no later than the requested tag. The extractor also restores the truncated Form.Item table in 4.7.0 and the initially Chinese-only TabItem table in 4.23. An explicit `@deprecated` in a tag's public props, including inherited Drawer panel props, preserves earlier deprecations. The 6.3 TimePicker `addon` deprecation follows the runtime warning. The `Slider.ariaDescribedByForHandle` supplement requires the public declaration introduced by antd #59110 and yields to an official table row. Validation warns about named prop additions in the release notes that are absent from all tables for the component.

API extraction expands local dumi `<embed src="...">` references before parsing tables, so shared API files (for example Tooltip/Popover/Popconfirm props) are included. Embedded shared-props files are classified as common API even when the parent document uses only an HTML comment as its label. When a shared table repeats a component-specific property, non-empty component-specific fields take precedence, missing fields are filled from the shared definition, and the shared definition is not appended as another row. A `-` placeholder is treated as missing when filling the `default` field. Existing duplicate rows in component-specific tables are preserved and paired with localized rows by occurrence. Both `Default` and `Default value` table headers are recognized, while `-` version placeholders are omitted from `since` metadata.

Most antd components inherit common props (`className`, `style`, `rootClassName`) via [Common Props](https://ant.design/docs/react/common-props). These are included in the output:

- **JSON format**: a `commonProps` array with `name`, `type`, `default`, `description`, `descriptionZh` fields. Omitted for `ConfigProvider` (which does not support common props).
- **Text/markdown format**: a separate "Common Props" table after the component-specific props table. Omitted for `ConfigProvider`.

Additionally, each component includes an `htmlElement` field indicating the underlying HTML element (e.g. Button → `"button"`, Input → `"input"`, Card → `"div"`). This tells consumers which native HTML attributes the component accepts. Omitted for `ConfigProvider`.

JSON output (--detail):
```json
{
  "name": "Button",
  "description": "To trigger an operation.",
  "whenToUse": "A button means an operation (or a series of operations)...",
  "props": [
    {
      "name": "type",
      "type": "primary | default | dashed | text | link",
      "default": "default",
      "description": "Set button type",
      "since": "1.0.0",
      "deprecated": false,
      "required": false
    }
  ],
  "methods": [],
  "related": ["Button.Group", "Dropdown.Button"],
  "faq": []
}
```

Text output for components with sub-components shows main props first, then each sub-component section labeled with its full name (e.g. `Splitter.Panel`).

With `--detail`, text and Markdown descriptions of deprecated props start with `[Deprecated]` or `[已废弃]` in both component and sub-component tables. If the metadata specifies a deprecation version, the label includes it (e.g. `[Deprecated since 5.0.0]`). The `Since` column still reports when the prop was introduced.

#### `antd doc <Component>`

Output the full API documentation for a component in markdown format. Useful for agents that need the complete component reference in one call.

```bash
antd doc Button                          # output full markdown docs to stdout
antd doc Button --format json            # structured output with name and doc fields
antd doc Button --lang zh                # Chinese documentation
```

JSON output:
```json
{
  "name": "Button",
  "doc": "## Button\n\nTo trigger an operation.\n\n### When To Use\n..."
}
```

For text and markdown formats, the raw markdown content is written directly to stdout with no additional decoration. Returns error `DOC_NOT_AVAILABLE` if documentation is not available for the component (e.g. older CLI versions without doc data).

#### `antd demo <Component> [name]`

Get demo source code with its title and full multi-paragraph description in the requested language. The extractor reads embedded JavaScript or TypeScript examples from v3 and v4 Markdown files and standalone TSX files referenced by v5 and v6 documentation. It excludes debug-only demos. The source code is unchanged by `--lang`.

```bash
antd demo Button                    # list all demos for Button
antd demo Button basic              # get specific demo code
antd demo Button basic --format json
```

JSON output:
```json
{
  "component": "Button",
  "demo": "basic",
  "title": "Basic Usage",
  "description": "There are `primary` button, `default` button, `dashed` button, `text` button and `link` button in antd.",
  "code": "import React from 'react';\nimport { Button } from 'antd';\n\nconst App: React.FC = () => (\n  <Button type=\"primary\">Primary Button</Button>\n);\n\nexport default App;"
}
```

#### `antd token [component]`

Query Design Tokens.

```bash
antd token                          # list all global tokens
antd token Button                   # component-level tokens with defaults
antd token --version 4.24.0         # v4 has no token system, shows a hint
antd token --version 3.26.0         # v3 uses Less variables, shows a hint
```

**Note:** Design Tokens are only available in antd v5+. For v3 and v4, the command returns `UNSUPPORTED_VERSION_FEATURE` with a suggestion to use Less variables or upgrade to v5.


#### `antd design.md`

Output the antd **design-language document** (`design.md`) — a hand-curated description of antd's default light theme, conformant with the [google-labs-code/design.md](https://github.com/google-labs-code/design.md) spec. It is the prose-and-token counterpart to `antd token`: where `token` lists individual token names, `design` describes the design language as a whole (color/typography/spacing/radius values plus the principles behind them), so AI design tools (Figma Make, Stitch, etc.) and agents can consume antd's design language directly.

```bash
antd design.md                       # output the design.md for the detected version
antd design.md --version 6.4.0       # design.md for a specific version (resolved by major)
antd design.md --format json         # structured output: { "doc": "..." }
```

The document has two parts:

- **YAML front-matter** — `colors`, `typography`, `rounded`, `spacing`, and `components` (12 core archetypes with their key states), with concrete values for the default light theme.
- **Prose sections** — Overview, Customization, Colors, Typography, Layout, Elevation & Depth, Shapes, Components, and Do's and Don'ts.

**Version resolution:** `design.md` is **major-grained** — antd rewrites it only across major releases (e.g. v5 → v6), so it is resolved by the target major version (via `detectVersion()` / `--version`). A `design.md` is currently published only for **antd v6**; requesting a major without one (v3/v4/v5) returns `UNSUPPORTED_VERSION_FEATURE` with a hint, mirroring how `antd token` gates v3/v4. It mirrors the canonical `DESIGN.md` published at `https://ant.design/design.md`.


#### `antd semantic <Component>`

Query the semantic customization structure of a component — the available `classNames` and `styles` keys. Data extracted from `components/*/demo/_semantic.tsx` files.

```bash
antd semantic Table
antd semantic Table --format json
```

For supported versions, JSON output always includes `name` and `semanticStructure`. A component without semantic keys returns `semanticStructure: []`.

**Note:** Semantic structure is only available in antd v5+. For v3 and v4, the command returns `UNSUPPORTED_VERSION_FEATURE`.

Output (text):
```
Table Semantic Structure:
├── header         # Table header area
├── body           # Table body area
├── footer         # Table footer area
├── cell           # Table cell
├── row            # Table row
└── wrapper        # Outer wrapper

Usage:
  <Table classNames={{ header: 'my-header', cell: 'my-cell' }} />
  <Table styles={{ header: { background: '#fff' } }} />
```

Output (json):
```json
{
  "name": "Table",
  "semanticStructure": [
    {"key": "header", "description": "Table header area"},
    {"key": "body", "description": "Table body area"},
    {"key": "footer", "description": "Table footer area"},
    {"key": "cell", "description": "Table cell"},
    {"key": "row", "description": "Table row"},
    {"key": "wrapper", "description": "Outer wrapper"}
  ]
}
```

For a component with no semantic structure data, JSON output includes the component's `name` and an empty `semanticStructure` array. Text and Markdown output show a localized message.

#### `antd changelog [version]`

Query changelog entries and compare API differences between versions.

```bash
antd changelog 6.3.0               # exact version
antd changelog 5.10.0..5.20.0      # version range (inclusive, must be full semver)
antd changelog --format json
antd changelog 4.24.0 5.0.0             # all breaking changes
antd changelog 4.24.0 5.0.0 Select      # Select-specific changes
```

Version range uses `<from>..<to>` syntax (inclusive on both ends). Both `from` and `to` must be full semver (e.g. `5.10.0`, not `5.10`). Single version returns only that exact version's entries.

Queries use the cumulative changelog of the selected major so earlier releases receive corrections and translations. The selected version is an inclusive upper bound, even within a minor series. CLI and MCP return one localized `description` per change. JSON uses the language-independent type `performance` for performance improvements and `feature` for historical 🌟 entries. Text prints the original emoji once, and Markdown localizes the change category.

API diff mode (`changelog <v1> <v2>`) compares root and subcomponent props. It requires both releases to be indexed, ignoring a leading `v` and build metadata. Unavailable releases return `VERSION_NOT_FOUND` so an approximate snapshot cannot produce a false empty diff. Added, removed and changed props use a bare name for the root and a qualified name such as `Grid.Col.xxxl` or `Typography.Title.shimmer` for a nested API. It does not infer renames solely from matching prop types. Cross-major-version diffing (e.g. v4 vs v5) is supported because the components schema is consistent across versions.

### Agent Integration

#### `antd mcp`

Start an MCP (Model Context Protocol) stdio server for IDE agent integration. Exposes antd knowledge-query tools directly to agents in Claude Desktop, Cursor, and other MCP-compatible IDEs.

With an explicit `--version`, MCP tools that look up a specific release report the actual snapshot on stderr when it differs from the requested version, or say that no snapshot is bundled. This includes both endpoints of an API diff. Cumulative changelog queries use the latest snapshot for the selected major and emit no snapshot notice.

Snapshot notices use the same language and wording as the CLI. An earlier patch can have indexed API history in a later snapshot. Each successful call reports a requested version only once, ignoring a leading `v` and build metadata. Overlapping calls track their lookups independently. Failed calls emit no snapshot notices. A nonempty `NO_COLOR` or `FORCE_COLOR=0` disables ANSI colors even on a TTY.

```bash
antd mcp                                # start with auto-detected version
antd mcp --version 5.20.0 --lang zh     # pin version and language at startup
```

IDE configuration (`claude_desktop_config.json`):
```json
{
  "mcpServers": {
    "antd": {
      "command": "antd",
      "args": ["mcp", "--version", "5.20.0"]
    }
  }
}
```

For changelog queries, an explicit CLI or server `--version` selects the major and cutoff. Otherwise the requested version or the end of a range selects them, followed by the detected version when no filter is supplied. API diffs resolve both endpoints independently.

**MCP Tools (8):**

| Tool | Description |
|---|---|
| `antd_list` | List all components with names, categories, descriptions |
| `antd_info` | Get component props API |
| `antd_doc` | Get full markdown documentation |
| `antd_demo` | Get demo source code |
| `antd_token` | Query Design Tokens |
| `antd_design_md` | Get the design-language document (`design.md`) |
| `antd_semantic` | Query semantic classNames/styles structure |
| `antd_changelog` | Query changelog or diff API changes between versions |

All tools include MCP annotations: `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false` — indicating they are read-only queries against bundled data with no side effects.

**MCP Prompts (2):**

| Prompt | Description |
|---|---|
| `antd-expert` | General antd expert — tool usage workflow, avoid duplicate calls, query-before-generate |
| `antd-page-generator` | Page generation assistant — fetch all relevant docs before coding |

Global `--version` and `--lang` are resolved once at server startup (not per tool call). All tool outputs are JSON. The server uses `@modelcontextprotocol/sdk` with stdio transport.

#### `antd setup`

Configure a local AI agent project with Ant Design MCP and/or the bundled `skills/antd` guidance. This is an onboarding helper for agent integrations: in `mcp` mode it writes the correct MCP client configuration file while `antd mcp` remains the stdio server that the agent starts; in `skill` mode it installs a client-appropriate skill or skill reference and writes agent instructions.

```bash
antd setup --client claude              # write .mcp.json
antd setup --client cursor              # write .cursor/mcp.json
antd setup --client vscode              # write .vscode/mcp.json
antd setup --client codex               # install Codex project skill
antd setup --client github-actions      # write .github/workflows/antd-cli.yml
antd setup --client claude --dry-run    # preview without writing files
antd setup --client claude --project ./my-app
antd setup --client claude --version 5.29.3 --lang zh
antd setup --client claude --check      # verify existing config
antd setup --client claude --mode skill # install Claude skill and write instructions
antd setup --client claude --mode both  # write MCP config, install skill, and write instructions
antd setup --client claude --write-instructions
```

Modes:

| Mode | Behavior |
|---|---|
| `mcp` | Writes the client-specific MCP config only. This is the default. |
| `skill` | Installs the bundled Ant Design guidance for the selected client and writes an idempotent managed instruction block. It does not write MCP config. |
| `both` | Writes MCP config, installs the skill or skill reference, and writes the managed instruction block. The instructions prefer the configured `antd` MCP server and point to the local guidance for fallback. |
| `ci` | Writes a GitHub Actions workflow. This mode is only supported by `--client github-actions`; `github-actions` defaults to `ci`. |

Supported clients:

| Client | Config file | Server key | Skill target | Instructions file |
|---|---|---|---|---|
| `claude` | `.mcp.json` | `mcpServers` | `.claude/skills/antd/` | `CLAUDE.md` |
| `cursor` | `.cursor/mcp.json` | `mcpServers` | `.agents/skills/antd/` shared skill | `AGENTS.md` |
| `vscode` | `.vscode/mcp.json` | `servers` | `.agents/skills/antd/` shared skill | `AGENTS.md` |
| `codex` | - | - | `.agents/skills/antd/` shared skill | `AGENTS.md` |
| `github-actions` | `.github/workflows/antd-cli.yml` | - | - | - |

The command preserves existing MCP servers in the target file and adds or replaces the `antd` server entry:

```json
{
  "mcpServers": {
    "antd": {
      "command": "npx",
      "args": ["-y", "@ant-design/cli", "mcp", "--version", "5.29.3", "--lang", "zh"]
    }
  }
}
```

When `--version` is provided, it is pinned into generated MCP server args. When `--lang zh` is provided, generated MCP args start in Chinese mode. English is the default and is omitted from generated args.

Skill instructions are written to the selected client's instruction file: Claude uses `CLAUDE.md`; Cursor, VS Code, and Codex use `AGENTS.md`. Claude gets a native project skill under `.claude/skills/antd/`; Cursor, VS Code, and Codex get the same bundled guidance under `.agents/skills/antd/`.

Codex setup currently supports skill installation only. `antd setup --client codex` defaults to `skill`; explicit `--mode mcp` or `--mode both` is rejected until a project-local Codex MCP config format is supported.

GitHub Actions setup writes `.github/workflows/antd-cli.yml` with an advisory pull-request workflow:

```yaml
name: Ant Design CLI

on:
  pull_request:

permissions:
  contents: read

jobs:
  antd:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v6
        with:
          node-version: 20
          cache: npm
      - run: npm ci
      - run: npm run build
      - name: Run antd doctor
        run: npx -y @ant-design/cli doctor --format json
      - name: Run antd lint
        run: npx -y @ant-design/cli lint ./src --format json
```

When `--version` or `--lang zh` is provided, those options are appended to the generated `antd doctor` and `antd lint` commands. Explicit `--mode mcp`, `--mode skill`, or `--mode both` is rejected for `github-actions`; explicit `--mode ci` is rejected for agent clients.

`--check` validates the selected mode without writing files:

- `mcp` checks the `antd` MCP server entry.
- `skill` checks the copied skill or skill reference and the managed instruction block in the same agent instructions file that setup would write.
- `both` checks all of them.
- `ci` checks the generated GitHub Actions workflow content.

It exits `0` when the selected mode is configured and exits `1` when config, skill files, or instructions are missing or differ from the expected content.

Check output reports the selected setup targets. In text mode, each checked file or directory is printed with `Configured` or `Not configured`; in JSON output, `targets` contains the same selected files and directories while `file` remains the primary MCP config path for compatibility.

`--write-instructions` is a compatibility convenience for the default `mcp` mode. It writes the MCP-oriented block to the selected agent instructions file in addition to the MCP config. Existing content outside the managed block is preserved. Running the command again updates the managed block rather than duplicating it. When combined with `--check`, it also checks that the MCP-oriented instruction block is present in the same selected file.

When managing instructions, setup accepts a file with no markers or one ordered pair of `<!-- antd-cli setup start -->` and `<!-- antd-cli setup end -->`. An incomplete, reversed or duplicate pair at startup causes setup and `--dry-run` to fail before writing any files. `--check` reports the problem and exits with code `1`. Setup reads and validates the instruction file again after installing the selected config or skill to preserve intervening edits. It treats LF and CRLF as equivalent when comparing instructions and installed skills.

Text output reports every file or directory that was actually changed, one per line. For example, `--mode both` can print the MCP config file, `.claude/skills/antd` or `.agents/skills/antd`, and the selected `CLAUDE.md` or `AGENTS.md` path.
In `--dry-run` mode, text output reports `Would write` only when the selected setup would change files; otherwise it reports `Already configured` for the selected setup targets.

JSON output:

```json
{
  "client": "claude",
  "mode": "both",
  "file": "/path/to/project/.mcp.json",
  "changed": true,
  "dryRun": false,
  "skillDir": "/path/to/project/.claude/skills/antd",
  "skillChanged": true,
  "instructionsFile": "/path/to/project/CLAUDE.md",
  "instructionsChanged": true,
  "config": {
    "mcpServers": {
      "antd": {
        "command": "npx",
        "args": ["-y", "@ant-design/cli", "mcp"]
      }
    }
  }
}
```

The `config` object is the full merged MCP config for the selected client. Existing server entries from the original config file are preserved and included alongside the added or updated `antd` entry.

Check JSON output:

```json
{
  "client": "claude",
  "mode": "mcp",
  "file": "/path/to/project/.mcp.json",
  "configured": true,
  "problems": [],
  "expected": {
    "command": "npx",
    "args": ["-y", "@ant-design/cli", "mcp"]
  },
  "actual": {
    "command": "npx",
    "args": ["-y", "@ant-design/cli", "mcp"]
  }
}
```

### Project Analysis

#### `antd doctor`

Diagnose project-level configuration issues.

```bash
antd doctor                         # run in project root
antd doctor --format json
```

Checks (in order):
1. `antd-installed` — verifies antd is installed in the project and checks the installed version against bundled BUG_VERSIONS data; severity: error. This check is fully offline and does not fetch remote bug metadata or write runtime cache.
2. `react-compat` — checks installed React against the installed antd package's `peerDependencies.react` range when declared. For example, React 17 satisfies antd 5.20.0's `>=16.9.0` range. Peer ranges follow standard semver rules. A prerelease must be explicitly allowed by the range.
3. `duplicate-install` — detects multiple antd installations
4. `dayjs-duplicate` — detects multiple dayjs installations in node_modules; severity: error
5. `cssinjs-duplicate` — detects multiple @ant-design/cssinjs installations in node_modules; severity: error
6. `cssinjs-compat` — checks @ant-design/cssinjs version satisfies antd peerDependencies range; severity: error (incompatible version) / warning (not installed)
7. `icons-compat` — checks @ant-design/icons version satisfies antd peerDependencies range; severity: warning (icons are optional)
8. `theme-config` — theme config validity
9. `babel-plugins` — checks for deprecated babel-plugin-import usage with antd v5+
10. `cssinjs` — CSS-in-JS configuration correctness
11. `ecosystem-compat:<shortName>` (dynamic, 0–N checks, one per installed `@ant-design/*` package with peerDependencies) — scans `node_modules/@ant-design/` and for each package that declares `peerDependencies`, checks that each required dep's installed version satisfies the range. Uses `satisfies()` with fail-open for unrecognized range formats (e.g. compound `>=x <y`). Packages with empty `peerDependencies` are skipped. If no `@ant-design/*` packages are installed, no checks are added. severity: error (version incompatible) / warning (dep not installed). Covers pro-components series, @ant-design/charts, @ant-design/x, @ant-design/icons, @ant-design/cssinjs, and any future `@ant-design/*` package.

JSON output:
```json
{
  "version": "5.20.0",
  "checks": [
    {"name": "react-compat", "status": "pass", "message": "React 18.2.0 is compatible with antd 5.20.0"},
    {"name": "duplicate-install", "status": "fail", "severity": "error", "message": "Found 2 antd installations: 5.20.0, 5.18.0", "suggestion": "Run `npm dedupe` or check your dependency tree"},
    {"name": "theme-config", "status": "pass", "message": "Theme config is valid"},
    {"name": "cssinjs", "status": "warn", "severity": "warning", "message": "No @ant-design/cssinjs found, SSR style extraction will not work"},
    {"name": "dayjs-duplicate", "status": "fail", "severity": "error", "message": "Found 2 dayjs installations", "suggestion": "Run `npm dedupe` to resolve duplicate dayjs versions"},
    {"name": "cssinjs-duplicate", "status": "fail", "severity": "error", "message": "Found 2 @ant-design/cssinjs installations", "suggestion": "Run `npm dedupe` to resolve duplicate @ant-design/cssinjs versions"},
    {"name": "cssinjs-compat", "status": "fail", "severity": "error", "message": "@ant-design/cssinjs 1.5.0 does not satisfy antd peer requirement >=1.11.0", "suggestion": "Run `npm install @ant-design/cssinjs` (requires >=1.11.0)"},
    {"name": "icons-compat", "status": "warn", "severity": "warning", "message": "@ant-design/icons 5.0.0 does not satisfy antd peer requirement >=5.1.0", "suggestion": "Run `npm install @ant-design/icons` (requires >=5.1.0)"}
  ],
  "summary": {"pass": 2, "warn": 2, "fail": 3}
}
```

#### `antd usage [dir]`

Scan project for antd component/API usage statistics using AST-based analysis (powered by `oxc-parser`). Detects direct imports (`import { Button } from 'antd'`), default component imports from sub-paths (`import Button from 'antd/es/button'` / `antd/lib/button`), sub-component JSX usage (`<Form.Item>`, `<Table.Column>`), and named imports from sub-paths.

```bash
antd usage                          # scan current directory
antd usage ./src                    # scan specific directory
antd usage --filter Button          # filter results to a specific component (short: -f)
antd usage ./src -f Form            # combine directory and filter
antd usage --format json
```

Imports are cross-referenced against the antd metadata for the detected version. Known antd component exports (e.g. `Button`, `Form`, `Row`, `Col`) appear in `components`. Non-component antd exports (e.g. `message`, `notification`, `theme`) are reported separately in `nonComponents`. TypeScript `import { type X }` syntax is handled — type-only imports are excluded entirely (they are not runtime values and have no component usage to track). Sub-component usage detection uses AST traversal to precisely identify JSX elements (e.g. `<Form.Item>`, `<Table.Column>`), automatically excluding method or hook calls (e.g. `Form.useForm()`, `Modal.confirm()`). Files ending in `.js` are first parsed as standard JavaScript and retried in JSX mode only when that parse fails, supporting projects that intentionally use JSX in `.js` files without changing normal JavaScript parsing.

The scanner skips directories named `node_modules`, `dist`, `build`, `.next`, `.git`, and any directory whose name starts with `.umi` (covers `.umi`, `.umi-production`, `.umi-test`, etc.).

The scanner follows local import names when counting sub-components. For example, `import { Form as AForm } from 'antd'` with `<AForm.Item />` counts as `Form.Item`. A separate `Form` imported from another library does not count.

`usage`, `lint` and `migrate --apply` load `oxc-parser` on demand. Missing targets and directory traversal errors return `INVALID_ARGUMENT` on stderr and exit code 1. An empty directory is a valid target.

JSON output:
```json
{
  "scanned": 42,
  "components": [
    {"name": "Button", "imports": 18, "files": ["src/pages/home.tsx", "src/components/Header.tsx"]},
    {"name": "Form", "imports": 12, "subComponents": {"Form.Item": 35, "Form.List": 3}},
    {"name": "Table", "imports": 8, "files": ["src/pages/list.tsx"]}
  ],
  "nonComponents": [
    {"name": "message", "imports": 5, "files": ["src/utils/notify.ts"]},
    {"name": "theme", "imports": 2, "files": ["src/theme.ts"]}
  ],
  "summary": {"totalComponents": 15, "totalImports": 87}
}
```

#### `antd lint [targets...]`

Check antd usage against best practices. Uses AST-based analysis (powered by `oxc-parser`) on source files for precise detection. It uses the same JSX-in-`.js` fallback as `antd usage`; files that remain invalid in JSX mode are still reported in `skippedFiles` as parse errors.

Pass any combination of files and directories, or omit targets to scan the current directory. Overlapping disk targets scan each real file once and report the first path encountered. A missing target or unreadable directory fails the entire command with `INVALID_ARGUMENT` on stderr. Individual unreadable files appear in `skippedFiles`. Each invocation reuses Git root lookups per physical directory and diff bases per repository while preserving target order.

For `--diff` and `--staged`, directory symlinks resolve to the physical repository path. Git treats filenames with brackets (such as `[id].tsx`), non-ASCII characters or embedded newlines literally and preserves the final filename when the file is a symlink.

```bash
antd lint ./src
antd lint ./src ./scripts
antd lint ./src/pages/home.tsx
antd lint --only deprecated         # only check deprecated APIs
antd lint --only a11y               # only check accessibility
antd lint --only usage              # only check usage mistakes
antd lint --only performance        # only check performance
antd lint --diff                    # only check files changed from origin/main (fallback: HEAD)
antd lint --diff main               # only check files changed from a specific git base
antd lint --staged                  # only check staged git files
antd lint --format json
antd lint --only deprecated --format json --antd-alias @shared-components
```

Options:
- `--only <category>` — limit checks to `deprecated`, `a11y`, `usage`, or `performance`. Other values return `INVALID_ARGUMENT` and exit code 1.
- `--antd-alias <source>` — treat additional package names as aliases of `antd`; repeat the flag for multiple wrapper packages. `antd` remains enabled by default.
- `--diff [base]` — limit checks to changed git files. Without `base`, compares against the merge-base of `origin/main` and `HEAD`; if `origin/main` is unavailable, falls back to `HEAD`. When `base` is provided, compares against the merge-base of that ref and `HEAD`, falling back to the provided ref if no merge-base can be computed. Includes staged and unstaged working tree changes relative to the base.
- `--staged` — read content from each repository's Git index and scan each index path once per repository. A staged path takes precedence over a replacement symlink and remains available after its working tree file or parent directory is removed. Cannot be combined with `--diff`.

Component rules resolve named aliases, component subpaths and root namespace/default imports using their local bindings. Local declarations that shadow an import are excluded. A `switch` expression uses the enclosing scope. Its cases share a separate scope. Deprecated prop checks use the same versioned API tables as `info` and `changelog`, so a warning for `Avatar.Group.maxCount` only applies to the owning component.

JSON output:
```json
{
  "issues": [
    {
      "file": "src/pages/home.tsx",
      "line": 12,
      "rule": "deprecated",
      "severity": "warning",
      "message": "Button `ghost` is deprecated (since 5.12.0). Please use `variant` instead"
    }
  ],
  "skippedFiles": [
    {
      "file": "src/pages/broken.tsx",
      "reason": "parse-error",
      "message": "Unexpected token"
    }
  ],
  "partial": true,
  "summary": {"total": 1, "deprecated": 1, "a11y": 0, "usage": 0, "performance": 0, "skipped": 1}
}
```

When a file cannot be read or parsed, `antd lint` reports it in `skippedFiles` instead of silently dropping it. `partial` is `true` whenever at least one file was skipped. Text and markdown output include a skipped-files section with the reason and parser/read error message.

Note: This is complementary to ESLint. `antd lint` focuses on antd-specific knowledge (deprecated APIs per version, prop combination mistakes, antd accessibility) that generic ESLint rules cannot cover.

**Rule categories:**

- **deprecated** — Deprecated props (with replacement info from metadata) and deprecated components. Component-level `Deprecated Notice` blocks in bundled metadata are reported automatically and localized by `--lang` (for example, `List` in antd v6); named aliases, root namespace/default imports, component subpath imports, and member usage resolve to their canonical antd component. Legacy structural rules include `BackTop` → `FloatButton.BackTop` and `Button.Group` / `Input.Group` → `Space.Compact`. Deprecated prop detection uses AST traversal to precisely match props to their owning JSX element, eliminating false positives from sibling components.
- **a11y** — Accessibility: missing `alt` on Image, missing `aria-label` on clickable icons
- **usage** — Prop combination mistakes detected from antd runtime warnings:
  - Form.Item `shouldUpdate` + `dependencies` conflict unless `shouldUpdate={false}`
  - Button `ghost` + `type="link"` / `type="text"` conflict unless `ghost={false}`
  - Checkbox `value` prop outside Checkbox.Group (should be `checked`; `value` is valid inside Checkbox.Group)
  - Divider `type="vertical"` with children
  - Select `maxCount` without `mode="multiple"` / `mode="tags"`
  - Menu `inlineCollapsed` without `mode="inline"`, even when `inlineCollapsed={false}`
  - QRCode missing `value` prop
  - Typography.Link `ellipsis` as object (only boolean supported)
  - Typography.Text `ellipsis` with `expandable` / `rows` (not supported)
  - Radio `optionType` outside Radio.Group (only valid inside Radio.Group)
  - TreeSelect `multiple={false}` + `treeCheckable` conflict unless `treeCheckable={false}`
  - antd v5+ static feedback APIs (`message.*`, `notification.*`, `Modal.confirm` / `Modal.info` / `Modal.success` / `Modal.error` / `Modal.warning` / `Modal.warn`) that cannot consume `ConfigProvider` context; use `App.useApp()` instead
  - antd v5+ Upload controlled/uncontrolled conflicts: using both `fileList` and `defaultFileList`, or using controlled `fileList` without `onChange`
  - antd v5+ Select children APIs (`Select.Option`, `Select.OptGroup`); use the `options` prop instead
- **performance** — Wildcard imports (`import * as`) from `antd`, configured `--antd-alias` packages, or their subpaths; default imports; disabling virtual scroll on Select. Locale paths (`antd/locale/*`, `antd/es/locale/*`, `antd/lib/locale/*`) are excluded since their default import is the documented pattern and there is no tree-shaking benefit to be gained. Non-module asset sources (any extension other than `.js/.jsx/.ts/.tsx/.mjs/.cjs/.mts/.cts`, e.g. `.css/.svg/.ttf/.woff2/.png`) are also excluded, since they resolve to a bundler asset with only a default export and have no named exports.

#### `antd migrate <from> <to>`

Version migration guide with optional auto-fix.

```bash
antd migrate 3 4                    # v3 → v4 migration checklist
antd migrate 4 5                    # v4 → v5 migration checklist
antd migrate 5 6                    # v5 → v6 migration checklist
antd migrate v4 v5                  # v prefix is accepted and normalized
antd migrate 4 5 --component Select # Select-specific migration
antd migrate 4 5 --apply ./src      # scan ./src and generate targeted migration prompts
antd migrate --format json
```

**Available migration paths:** v3→v4, v4→v5, v5→v6. Multi-version migrations (e.g., v3→v6) are not supported directly — migrate step by step.

The v5→v6 Button guidance keeps `danger` and `ghost` as supported syntactic-sugar props. It may recommend the newer `color` and `variant` APIs through the general `type` migration, but must not report `danger` or `ghost` as removed breaking changes.

Behavior of `--apply <dir>`:
- Scans the target directory using the same import resolution as `usage`, including default imports from component subpaths of the source major version
- Filters migration steps to only those relevant to the project's actual component usage
- Subcomponent steps use resolved JSX names, including aliases like `<A.Group />` for `import { Avatar as A } from 'antd'`. Parent-only and shadowed uses do not count. The v3→v4 `Form.Item` label step checks for an explicit `id` and recommends `htmlFor`. The v5→v6 `Avatar.Group` step checks for explicit legacy max props. Neither infers prop names from spreads.
- Component patterns are matched in files importing the corresponding component. In files with no component imports, global patterns check only side-effect imports from `antd/` and `@ant-design/`, including `import 'antd/dist/antd.css'`.
- Outputs a targeted, agent-consumable migration prompt with `**Affected files:**` listed per step
- `Global` steps (design token migration, etc.) are always included regardless of component usage
- Components not imported in the project are excluded from the output

JSON output (guide mode):
```json
{
  "from": "4",
  "to": "5",
  "steps": [
    {
      "component": "Select",
      "breaking": true,
      "description": "Prop `dropdownClassName` renamed to `popupClassName`",
      "autoFixable": true,
      "codemod": "v5-props-changed-migration"
    },
    {
      "component": "Global",
      "breaking": true,
      "description": "Less variables removed, use Design Token instead",
      "autoFixable": false,
      "guide": "See https://ant.design/docs/react/migrate-less-variables"
    }
  ],
  "summary": {"total": 42, "autoFixable": 28, "manual": 14}
}
```

#### `antd env [dir]`

Collect all antd-related environment information for bug reporting or AI-assisted diagnosis.

```bash
antd env                           # text output (copy-paste to GitHub Issues)
antd env --format json             # structured JSON for AI consumption
antd env --format markdown         # markdown tables
antd env /path/to/project          # scan a specific project directory
```

Collects six categories of information:

1. **System** — OS name and version, CPU, memory and shell
2. **Binaries** — Node.js version, package managers (npm/pnpm/yarn/bun), npm registry URL
3. **Browsers** — Installed system browser versions (Chrome, Firefox, Safari, Edge)
4. **Dependencies** — Core antd-related packages (antd, react, react-dom, dayjs, @ant-design/cssinjs, @ant-design/icons)
5. **Ecosystem** — Installed `@ant-design/*`, `@rc-component/*` and `rc-*` packages in the project's top-level `node_modules`, excluding core dependencies
6. **Build Tools** — Frameworks (umi, next, remix, gatsby, taro, etc.), bundlers (webpack, vite, rspack, turbopack, farm), compilers (typescript, babel, swc), CSS tools (less, sass, tailwindcss)

Text output example:
```text
Environment

  System:
    OS        macOS 15.3

  Binaries:
    Node      20.11.0
    pnpm      9.1.0
    Registry  https://registry.npmmirror.com/

  Browsers:
    Chrome    131.0.6778.86
    Safari    18.3

  Dependencies:
    antd                 5.22.0
    react                18.3.1
    react-dom            18.3.1
    dayjs                1.11.13
    @ant-design/cssinjs  1.22.1
    @ant-design/icons    5.5.2

  Ecosystem:
    @ant-design/pro-components  2.8.1
    rc-field-form               2.7.0

  Build Tools:
    umi         4.3.0
    typescript  5.6.3
    less        4.2.0
```

JSON output:
```json
{
  "envinfo": {
    "System": {"OS": "macOS 15.3", "CPU": "(8) arm64 Apple M1", "Memory": "2.30 GB / 16.00 GB", "Shell": {"version": "5.9", "path": "/bin/zsh"}},
    "Binaries": {"Node": {"version": "20.11.0", "path": "/usr/local/bin/node"}, "pnpm": {"version": "9.1.0"}, "Registry": "https://registry.npmmirror.com/"},
    "Browsers": {"Chrome": {"version": "131.0.6778.86"}, "Safari": {"version": "18.3"}}
  },
  "dependencies": {"antd": "5.22.0", "react": "18.3.1", "react-dom": "18.3.1", "dayjs": "1.11.13", "@ant-design/cssinjs": "1.22.1", "@ant-design/icons": "5.5.2"},
  "ecosystem": {"@ant-design/pro-components": "2.8.1", "rc-field-form": "2.7.0"},
  "buildTools": {"umi": "4.3.0", "typescript": "5.6.3", "less": "4.2.0"}
}
```

Notes:
- Project dependencies are read from package manifests. System details come from Node.js and local version commands. Each subprocess has a five-second timeout. Probes skip relative paths, the selected project and `node_modules` entries in `PATH`. When no usable search path remains, only built-in checks run. The npm registry is read in the selected directory and is `null` if unavailable.
- Uninstalled core deps show as "Not found" (text) or `null` (JSON)
- Scoped and legacy packages such as `@rc-component/select` and `rc-select` are listed separately when both are installed.
- The JSON key `envinfo` groups system details, binaries, browsers and any detected managers, utilities, servers, IDEs, languages and databases. Browser versions come from macOS application metadata, Windows registry entries or Linux version commands. Unavailable tools are omitted.

### Issue Reporting

#### `antd bug`

Report a bug to the antd repository (`ant-design/ant-design`). Auto-collects environment info and generates issue content in the antd-issue-helper format.

```bash
antd bug --title "DatePicker crashes with dayjs 2.0"
antd bug --title "..." --steps "1. Click button" --expected "Works" --actual "Crashes"
antd bug --title "..." --reproduction "https://codesandbox.io/s/xxx"
antd bug --title "..." --submit          # submit via gh CLI
antd bug --title "..." --format json     # structured output for agent preview
```

Preview mode (default) outputs the assembled issue for review. `--submit` creates the issue via `gh issue create`. Returns error `GH_NOT_FOUND` if `gh` is not available.

JSON output (preview):
```json
{
  "repo": "ant-design/ant-design",
  "title": "DatePicker crashes",
  "body": "<!-- generated by @ant-design/cli... -->",
  "url": "https://github.com/ant-design/ant-design/issues/new?..."
}
```

#### `antd bug-cli`

Report a bug to the CLI repository (`ant-design/ant-design-cli`). Same interface as `antd bug` but with `--description` instead of `--reproduction`, targeting the CLI repo.

```bash
antd bug-cli --title "antd info crashes on v4 components"
antd bug-cli --title "..." --description "Detailed description..."
antd bug-cli --title "..." --submit
```

### CLI Management

#### `antd upgrade`

Upgrade the CLI itself to the latest version published on npm.

```bash
antd upgrade                        # upgrade to latest version
antd upgrade --package-manager pnpm # select and remember the package manager
antd upgrade --format json          # structured JSON output
antd upgrade --lang zh              # Chinese output
```

The command accepts `--package-manager npm|yarn|pnpm|bun|cnpm|utoo`. An explicit selection is saved in the user config and reused by later upgrades. Without a saved selection, the command detects which package manager was used to install the CLI by resolving the binary path (`which antd` on Unix, `where antd` on Windows) and matching path keywords:

| Path Keyword | Package Manager |
|---|---|
| `.utoo` or `utoo/global` | `utoo` |
| `.cnpm` or `cnpm/global` | `cnpm` |
| `yarn/global` | `yarn` |
| `.pnpm-global` or `pnpm/global` | `pnpm` |
| `.bun` or `bun/install/global` | `bun` |
| Other (path recognized) | `npm` (fallback) |

> If `which`/`where` fails entirely (binary not in PATH), detection returns `null` and the command exits with `PM_NOT_FOUND`.

Each package manager uses its own global upgrade command:

| Package Manager | Upgrade Command |
|---|---|
| `npm` | `npm install -g @ant-design/cli@latest` |
| `yarn` | `yarn global add @ant-design/cli@latest` |
| `pnpm` | `pnpm add -g @ant-design/cli@latest` |
| `bun` | `bun add -g @ant-design/cli@latest` |
| `cnpm` | `cnpm install -g @ant-design/cli@latest` |
| `utoo` | `ut install -g @ant-design/cli@latest` |

**Flow:**

1. Fetch the latest version from npm (reuses the existing `fetchLatestVersion()` with 3-mirror race: npmjs, npmmirror, unpkg)
2. Compare with current CLI version (`__CLI_VERSION__`)
3. If already up to date, output and exit 0
4. Resolve the package manager from an explicit option, then saved user config, then the binary path; if all methods fail, print an error with a manual command suggestion and exit 1
5. Execute the upgrade command via `child_process.spawn` with a 120s timeout and `shell: true` on Windows for `.cmd` compatibility. JSON mode suppresses package manager output so the CLI emits one JSON result on stdout or one JSON error on stderr. Other formats inherit the terminal.
6. Run `antd --cli-version` with a 10s timeout. Report the version read from the active binary only if it is a valid semver at least as recent as the requested release. An unchanged version returns `VERSION_UNCHANGED`. A failed check, invalid output or a version below the target returns `UPGRADE_FAILED`.

**Exit codes:**
- `0` — success (upgraded or already up to date)
- `1` — user error (network error, package manager not detected)
- `2` — system error (upgrade command failed or the active CLI could not be verified at the target version or newer)

**Error codes:** `NETWORK_ERROR`, `PM_NOT_FOUND`, `UPGRADE_FAILED`, `VERSION_UNCHANGED`

**Output (already up to date, text):**
```text
Already up to date: v6.4.3
```

**Output (already up to date, json):**
```json
{"currentVersion":"6.4.3","message":"Already up to date"}
```

**Output (upgrade succeeded, text):**
```text
Upgrading @ant-design/cli: v6.4.3 → v6.4.4
Running: npm install -g @ant-design/cli@latest
... (passthrough package manager output) ...
Successfully upgraded to v6.4.4
```

**Output (upgrade succeeded, json):**
```json
{"previousVersion":"6.4.3","newVersion":"6.4.4","packageManager":"npm"}
```

**Output (upgrade succeeded, markdown):**
```markdown
## Upgrade

| Field | Value |
|---|---|
| Previous Version | 6.4.3 |
| New Version | 6.4.4 |
| Package Manager | npm |
```

## Global Flags

| Flag | Description | Default |
|---|---|---|
| `--format json\|text\|markdown` | Output format. `json` includes all data with no decoration. | `text` |
| `--version <v>` | Target antd version (full semver, e.g. `5.20.0`) | auto-detect from project |
| `--lang en\|zh` | Output language | `en` |
| `--detail` | Full information output (more fields in response) | `false` |
| `-V`, `--cli-version` | Print the raw CLI package version and exit | - |

Note: `--quiet` removed. `--format json` already provides clean structured output for agents. `--format text` is for human-readable output and always includes formatting.

## Version Detection

Priority order:

1. `--version` flag (highest)
2. Installed version in `node_modules/antd/package.json`
3. Declared version in project `package.json` dependencies
4. Latest bundled release by semver in `data/versions.json`

Snapshots represent minor series. The CLI excludes props introduced after the requested version when the entire `since` value is an exact semver. Deprecation alone does not imply removal. API rows without a version annotation also follow patch history. Prose, examples, semantic structure and tokens reflect the selected minor snapshot. Successful `list`, `info`, `doc`, `demo`, `token` and `semantic` commands report the actual snapshot on stderr when it differs from an explicit full `--version`, ignoring a leading `v` and build metadata. If no snapshot is bundled, the notice says so. JSON stdout and structured errors remain parseable.

## Error Handling

All commands return a standard error shape when they fail:

```json
{
  "error": true,
  "code": "COMPONENT_NOT_FOUND",
  "message": "Component 'Btn' not found",
  "suggestion": "Did you mean 'Button'?"
}
```

Exit codes:
- `0` — success
- `1` — user error (invalid args, component not found)
- `2` — system error (file read failure, data corruption)

Common error codes: `COMPONENT_NOT_FOUND`, `VERSION_NOT_FOUND`, `NO_PROJECT_DETECTED`, `UNSUPPORTED_VERSION_FEATURE` (e.g. tokens for v3/v4), `NETWORK_ERROR`, `PM_NOT_FOUND`, `UPGRADE_FAILED`, `VERSION_UNCHANGED`.

Before running a command, the CLI validates the final parsed values of `--format` and `--lang`. Omitted options use their defaults. For repeated options, the last value wins. If either final value is empty or unsupported, the CLI exits with code `1` and prints only the validation message to stderr, without internal errors or stack traces. Help and CLI version requests exit before this validation.

## Technical Architecture

```
┌─────────────┐     ┌──────────────┐     ┌──────────────────┐
│  CLI Layer   │────>│  Data Layer  │────>│  Data Sources    │
│              │     │              │     │                  │
│  Commands    │     │  Version     │     │  Bundled data    │
│  Flag parse  │     │   routing    │     │  data/v4,v5,v6   │
│  Output fmt  │     │  Filtering   │     │  (JSON files)    │
└─────────────┘     └──────────────┘     └──────────────────┘
```

### Tech Stack

- TypeScript 7 checks the project, extracts source types, validates published APIs and emits the CLI entry declaration.
- `npm run build` runs `npm run typecheck` first. Type errors stop the build before tsup writes any files.
- CLI framework: `commander`
- Terminal help effects: `cfonts` for the root help banner
- Supported runtime versions match `oxc-parser` (`^20.19.0 || >=22.12.0`). The CLI bundles `string-width` at build time. CI installs the package with `--engine-strict` on Node 20.19.0 and checks Chinese table output, component lookup and linting.
- The CLI initializes the MCP SDK only for `mcp` and loads the native parser only when scanning source code.
- Package name: `@ant-design/cli`
- Global command: `antd`

### Data Extraction Pipeline

The extraction script `scripts/extract.ts` runs against an antd source checkout to produce bundled JSON files:

```bash
npx tsx scripts/extract.ts --antd-dir ~/Projects/ant-design --output data/v6.json
```

Extraction sources:

| Data | Source | Method |
|------|--------|--------|
| Component list, category, description | `components/*/index.{en-US,zh-CN}.md` frontmatter | `gray-matter` YAML parsing |
| When To Use | `index.{en-US,zh-CN}.md` `## When To Use` section | Markdown section extraction |
| Props | `index.{en-US,zh-CN}.md` `## API` tables | remark GFM syntax tree and bilingual section matching |
| Demos | `components/*/demo/*.tsx` + `*.md` | File read + bilingual md parsing |
| Tokens | `components/version/token-meta.json` | Direct JSON read |
| Semantic | `components/*/demo/_semantic.tsx` | Regex extraction of identifier or quoted/dotted locale keys and dot/bracket semantic references |
| Changelog | `CHANGELOG.{en-US,zh-CN}.md` | Markdown heading, Unicode emoji, and indentation-aware component parsing |
| FAQ | `index.{en-US,zh-CN}.md` `## FAQ` section | Markdown section extraction |

Extractors are organized as `scripts/extractors/*.ts` modules (components, props, api-doc, api-history, demos, tokens, semantic, changelog, faq).

CI runs `npm run validate:api -- <antd-package-dir>` against the latest indexed snapshot. Sync always validates the data and runs this additional declaration check only when `data/v6.json` differs from `HEAD`. The directory must contain the matching published antd package with its dependencies and React types installed. Each component must have a nonempty main table. Grid, Icon and Typography may have an empty main table when they have a nonempty subtable. Empty mapped subtables also fail validation.

The TypeScript checker resolves aliases, inheritance, union members and nested paths. It checks main props, both Slider variants, global settings and Color methods. Missing declarations, missing members or a version mismatch fail validation. A main prop marked deprecated only in TypeScript and incompatible simple primitive types produce warnings. The check reports skipped tables and the deprecated `DatePicker.onSelect` compatibility case. It never adds undocumented members to the snapshot.

### Update Check

After a command completes, the CLI checks whether a newer version is available on npm and prints a notice to **stderr** if so. The automatic check runs at most once per 24 hours. Root help and `upgrade` skip this check.

**Cache file:** `~/.config/antd-cli/update-check.json`

```json
{ "lastChecked": 1710000000000, "latestVersion": "0.2.0" }
```

**Notice format (stderr only):**

```
╭─────────────────────────────────────────────╮
│  Update available: 0.1.1 → 0.2.0            │
│  Running: /path/to/antd                      │
│  Run: antd upgrade                           │
│  Or: npm install -g @ant-design/cli@latest  │
╰─────────────────────────────────────────────╯
```

**Behavior details:**

- Skipped when `CI=1` or `NO_UPDATE_CHECK=1` is set
- Bug-reporting suggestions in SKILL.md and MCP prompts are skipped when `ANTD_NO_AUTO_REPORT=1` is set
- Races npmjs, npmmirror and unpkg under one 3 s timeout covering both headers and the JSON body. The first successful JSON response cancels outstanding requests. Automatic check failures are silent.
- Output goes to **stderr**, so `--format json` stdout is never polluted
- The notice shows the active `antd` binary path when it can be resolved and derives the manual install command from that path, making stale PATH entries and mixed global package-manager installs visible
- No new production dependencies — uses the existing `string-width` package and built-in Node modules (`node:child_process`, `node:https`, `node:fs`, `node:os`, `node:path`)

### Self-Upgrade

The `antd upgrade` command upgrades the CLI to the latest version. It detects the package manager from the binary path and executes the matching global install command. Key modules:

| Module | Purpose |
|---|---|
| `src/commands/upgrade.ts` | Command registration + main flow |
| `src/utils/detect-pm.ts` | Package manager detection from binary path |
| `src/utils/update-check.ts` | `fetchLatestVersion()` reused for version check |

The command calls `fetchLatestVersion()` directly, bypassing the automatic check's cache. It uses `compare()` from `src/data/version.ts` for semver comparison.

### Automated Data Sync

GitHub Actions workflow `.github/workflows/sync.yml` runs hourly:

1. For each major version (v4, v5, v6), find the latest antd release tag via `git ls-remote`
2. Before syncing, compare each bundled primary snapshot with the latest stable npm version for that major line
3. Check out each required release tag in a temporary detached worktree
4. Run `scripts/extract.ts` for missing snapshots and copy the latest snapshot to the primary file
5. Run `scripts/validate-data.ts --quiet` to fail on critical data formatting issues while reporting known upstream snapshot gaps as warnings
6. If data changed, commit and push
7. Align CLI version with the latest antd version and publish to npm

The CLI version is kept in sync with antd — e.g., when antd publishes v6.3.2, the CLI is also published as v6.3.2.
If sync produces data-only changes while the current CLI version has already been published, the workflow commits and pushes those data changes without attempting to republish the same npm version.
When data is current, the workflow checks npm, the remote tag and GitHub Release and retries missing steps without a version bump. New data for any major proceeds directly to sync. A missing release for an older version cannot block the new sync.

After the CLI version advances, maintainers can run `npx tsx scripts/publish.ts --recover-release 6.7.4` for a specific missing GitHub Release. This requires an existing remote tag, matching changelog section and verified npm publication. It leaves an existing release untouched, never pushes tags or publishes to npm, and keeps the current latest release.
Npm registry lookups fail closed: only explicit package/version not-found errors are treated as unpublished; network, registry, or auth failures stop the workflow instead of triggering a false recovery.
Write CLI changes under the first `## Unreleased` and `## 未发布` headings in the English and Chinese changelogs. When the version changes, sync moves those notes into the new version alongside links to the changed snapshots and leaves the pending headings empty for the next release. Both headings are checked before either file is written. A missing or misplaced heading stops the update.

Before publishing to npm or creating a GitHub Release, the workflow matches the exact version in a level-two `CHANGELOG.md` heading, ignoring compare URLs. A missing or empty section stops the run before any commit, tag, push or publish. GitHub Releases use that section's body.

After publishing or when recovering a missing GitHub Release, the workflow verifies the exact package name and version on the public npm registry and requests a byte from its tarball before creating the release. It retries HTTP 404 responses for up to ten minutes with delays increasing from 5 to 30 seconds. Each request has a 15-second timeout. Other errors stop the run. Verification never repeats `npm publish`.

## Output Examples

### `antd info Table --format json` (concise)

```json
{
  "name": "Table",
  "description": "A table displays rows of data.",
  "props": [
    {"name": "columns", "type": "ColumnsType<T>", "default": "-"},
    {"name": "dataSource", "type": "T[]", "default": "-"},
    {"name": "loading", "type": "boolean | SpinProps", "default": "false"},
    {"name": "pagination", "type": "false | TablePaginationConfig", "default": "-"},
    {"name": "rowKey", "type": "string | (record) => string", "default": "key"},
    {"name": "rowSelection", "type": "object", "default": "-"},
    {"name": "scroll", "type": "{x, y}", "default": "-"},
    {"name": "size", "type": "large | middle | small", "default": "large"}
  ]
}
```

### `antd changelog 4.24.0 5.0.0 Select --format json`

```json
{
  "component": "Select",
  "from": "4.24.0",
  "to": "5.0.0",
  "added": [
    {"name": "popupClassName", "type": "string"}
  ],
  "removed": [
    {"name": "dropdownClassName", "type": "string"}
  ],
  "changed": []
}
```
