import { listComponents } from '../commands/list.js';
import { getComponentInfo } from '../commands/info.js';
import { getComponentDoc } from '../commands/doc.js';
import { getComponentDemo } from '../commands/demo.js';
import { getTokens } from '../commands/token.js';
import { getDesign } from '../commands/design.js';
import { getSemanticStructure } from '../commands/semantic.js';
import { queryChangelog, diffChangelog } from '../commands/changelog.js';
import { snapshotLookups } from '../data/loader.js';
import { createError, ErrorCodes } from '../output/error.js';
import { formatSnapshotNotice } from '../output/formatter.js';
import type { MetadataStore } from '../types.js';

export interface McpContext {
  version: string;
  pinned?: boolean;
  lang: string;
}

function colorizeStderrWarning(message: string): string {
  const { NO_COLOR, FORCE_COLOR, TERM } = process.env;
  if (NO_COLOR || FORCE_COLOR === '0') return message;
  if (!FORCE_COLOR && (!process.stderr.isTTY || TERM === 'dumb')) return message;
  return `\x1b[1m\x1b[33m${message}\x1b[0m`;
}

function toMcpResult(data: unknown) {
  const isError = typeof data === 'object' && data !== null && 'error' in data && data.error === true;
  if (isError) {
    return { content: [{ type: 'text' as const, text: JSON.stringify(data) }], isError: true };
  }
  return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
}

/** Common annotations for all antd tools: read-only, non-destructive, idempotent, no external access. */
const TOOL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export const TOOL_DEFINITIONS = [
  {
    name: 'antd_list',
    description: 'List all available antd components with names, categories, and descriptions.',
    inputSchema: {
      type: 'object' as const,
      properties: {},
      required: [] as string[],
    },
    annotations: { title: 'List Components', ...TOOL_ANNOTATIONS },
  },
  {
    name: 'antd_info',
    description: 'Get component API information including props, types, and default values.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        component: { type: 'string', description: 'Component name (e.g. Button, Table)' },
        detail: { type: 'boolean', description: 'Include full detail (whenToUse, faq)' },
      },
      required: ['component'],
    },
    annotations: { title: 'Get Component Info', ...TOOL_ANNOTATIONS },
  },
  {
    name: 'antd_doc',
    description: 'Get the full markdown documentation for a component.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        component: { type: 'string', description: 'Component name (e.g. Button, Table)' },
      },
      required: ['component'],
    },
    annotations: { title: 'Get Component Doc', ...TOOL_ANNOTATIONS },
  },
  {
    name: 'antd_demo',
    description: 'Get demo source code for a component. Without a name, lists all demos; with a name, returns specific demo code.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        component: { type: 'string', description: 'Component name (e.g. Button, Table)' },
        name: { type: 'string', description: 'Demo name to get specific demo code' },
      },
      required: ['component'],
    },
    annotations: { title: 'Get Component Demo', ...TOOL_ANNOTATIONS },
  },
  {
    name: 'antd_token',
    description: 'Query design tokens. Without a component, returns global tokens; with a component, returns component-level tokens.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        component: { type: 'string', description: 'Component name for component-level tokens' },
      },
      required: [] as string[],
    },
    annotations: { title: 'Query Design Tokens', ...TOOL_ANNOTATIONS },
  },
  {
    name: 'antd_design_md',
    description: "Get the antd design-language document (design.md) for the target major version: YAML front-matter with the full color, typography, radius, spacing, and component token values for the default light theme, plus prose on the design principles. Use to understand antd's overall design language or to feed AI design tools (Figma Make, Stitch, etc.). A design.md is currently published only for antd v6.",
    inputSchema: {
      type: 'object' as const,
      properties: {},
      required: [] as string[],
    },
    annotations: { title: 'Get Design Language', ...TOOL_ANNOTATIONS },
  },
  {
    name: 'antd_semantic',
    description: 'Query the semantic customization structure (classNames/styles) of a component.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        component: { type: 'string', description: 'Component name (e.g. Button, Table)' },
      },
      required: ['component'],
    },
    annotations: { title: 'Query Semantic Structure', ...TOOL_ANNOTATIONS },
  },
  {
    name: 'antd_changelog',
    description: 'Query changelog entries or diff API between two versions. Provide v1+v2 for diff mode, or version for changelog query mode.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        version: { type: 'string', description: 'Version or range filter for changelog query (e.g. 5.20.0 or 5.18.0..5.20.0)' },
        v1: { type: 'string', description: 'Start version for API diff (e.g. 5.18.0)' },
        v2: { type: 'string', description: 'End version for API diff (e.g. 5.20.0)' },
        component: { type: 'string', description: 'Filter diff to a specific component' },
      },
      required: [] as string[],
    },
    annotations: { title: 'Query Changelog', ...TOOL_ANNOTATIONS },
  },
];

export function createToolHandler(ctx: McpContext) {
  const handleTool = async (name: string, params: Record<string, unknown>) => {
    switch (name) {
      case 'antd_list': {
        const components = listComponents({ version: ctx.version });
        // Trim to MCP-friendly fields only
        const trimmed = components.map(({ name, nameZh, category, description, since }) => ({
          name,
          nameZh,
          category,
          description,
          since,
        }));
        return toMcpResult(trimmed);
      }

      case 'antd_info': {
        const result = getComponentInfo(params.component as string, {
          lang: ctx.lang,
          version: ctx.version,
          detail: (params.detail as boolean) ?? false,
        });
        return toMcpResult(result);
      }

      case 'antd_doc': {
        const result = getComponentDoc(params.component as string, {
          lang: ctx.lang,
          version: ctx.version,
        });
        return toMcpResult(result);
      }

      case 'antd_demo': {
        const result = getComponentDemo(params.component as string, {
          version: ctx.version,
          lang: ctx.lang,
          name: params.name as string | undefined,
        });
        return toMcpResult(result);
      }

      case 'antd_token': {
        const result = getTokens(params.component as string | undefined, {
          lang: ctx.lang,
          version: ctx.version,
        });
        return toMcpResult(result);
      }

      case 'antd_design_md': {
        const result = getDesign({ version: ctx.version });
        return toMcpResult(result);
      }

      case 'antd_semantic': {
        const result = getSemanticStructure(params.component as string, {
          version: ctx.version,
        });
        return toMcpResult(result);
      }

      case 'antd_changelog': {
        const v1 = params.v1 as string | undefined;
        const v2 = params.v2 as string | undefined;

        if ((v1 && !v2) || (!v1 && v2)) {
          return toMcpResult(
            createError(
              ErrorCodes.INVALID_ARGUMENT,
              'Both v1 and v2 are required for diff mode',
              'Provide both versions (v1 + v2), or omit both to use query mode',
            ),
          );
        }

        if (v1 && v2) {
          const result = diffChangelog({
            v1,
            v2,
            component: params.component as string | undefined,
          });
          return toMcpResult(result);
        }

        // Changelog query mode
        const result = queryChangelog({
          snapshotVersion: ctx.pinned ? ctx.version : undefined,
          defaultVersion: ctx.version,
          entryFilter: params.version as string | undefined,
          lang: ctx.lang,
        });
        return toMcpResult(result);
      }

      default:
        return toMcpResult(
          createError(ErrorCodes.UNKNOWN_TOOL, `Unknown tool: ${name}`),
        );
    }
  };

  if (!ctx.pinned) return handleTool;
  return async (...args: Parameters<typeof handleTool>) => {
    const snapshots = new Map<string, MetadataStore>();
    const result = await snapshotLookups.run(snapshots, handleTool, ...args);
    if (!result.isError) {
      for (const [version, snapshot] of snapshots) {
        const notice = formatSnapshotNotice(version, snapshot, ctx.lang);
        if (notice) process.stderr.write(colorizeStderrWarning(notice) + '\n');
      }
    }
    return result;
  };
}
