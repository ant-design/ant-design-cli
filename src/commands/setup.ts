import type { Command } from 'commander';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GlobalOptions, OutputFormat } from '../types.js';
import { localize } from '../types.js';
import { output } from '../output/formatter.js';
import { createError, ErrorCodes, printError } from '../output/error.js';

type AgentClient = 'claude' | 'cursor' | 'vscode' | 'codex' | 'github-actions';
type McpAgentClient = Exclude<AgentClient, 'codex' | 'github-actions'>;
type SetupMode = 'mcp' | 'skill' | 'both' | 'ci';

interface SetupOptions {
  client: AgentClient;
  project: string;
  mode?: SetupMode;
  dryRun?: boolean;
  check?: boolean;
  writeInstructions?: boolean;
}

interface ClientConfig {
  client: McpAgentClient;
  file: string;
  serverKey: 'mcpServers' | 'servers';
}

interface SetupResult {
  client: AgentClient;
  mode: SetupMode;
  file: string;
  changed: boolean;
  dryRun: boolean;
  config: Record<string, unknown>;
  skillDir?: string;
  skillChanged?: boolean;
  instructionsFile?: string;
  instructionsChanged?: boolean;
}

interface CheckAgentResult {
  client: AgentClient;
  mode: SetupMode;
  file: string;
  targets: string[];
  configured: boolean;
  problems: string[];
  expected: Record<string, unknown>;
  actual?: unknown;
}

const CLIENTS: Record<McpAgentClient, Omit<ClientConfig, 'client' | 'file'> & { file: string }> = {
  claude: { file: '.mcp.json', serverKey: 'mcpServers' },
  cursor: { file: '.cursor/mcp.json', serverKey: 'mcpServers' },
  vscode: { file: '.vscode/mcp.json', serverKey: 'servers' },
};

const INSTRUCTIONS_START = '<!-- antd-cli setup start -->';
const INSTRUCTIONS_END = '<!-- antd-cli setup end -->';

function isAgentClient(value: string): value is AgentClient {
  return value === 'codex' || value === 'github-actions' || Object.prototype.hasOwnProperty.call(CLIENTS, value);
}

function isMcpAgentClient(value: AgentClient): value is McpAgentClient {
  return value !== 'codex' && value !== 'github-actions';
}

function isSetupMode(value: string): value is SetupMode {
  return value === 'mcp' || value === 'skill' || value === 'both' || value === 'ci';
}

function buildMcpArgs(opts: GlobalOptions): string[] {
  const args = ['-y', '@ant-design/cli', 'mcp'];
  if (opts.version) {
    args.push('--version', opts.version);
  }
  if (opts.lang && opts.lang !== 'en') {
    args.push('--lang', opts.lang);
  }
  return args;
}

function readConfig(file: string): Record<string, unknown> {
  if (!existsSync(file)) return {};
  const content = readFileSync(file, 'utf-8').trim();
  if (!content) return {};
  const parsed = JSON.parse(content) as unknown;
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    return parsed as Record<string, unknown>;
  }
  return {};
}

function createMergedConfig(
  current: Record<string, unknown>,
  serverKey: 'mcpServers' | 'servers',
  globalOpts: GlobalOptions,
): Record<string, unknown> {
  const existingServers = current[serverKey];
  const servers = existingServers && typeof existingServers === 'object' && !Array.isArray(existingServers)
    ? existingServers as Record<string, unknown>
    : {};

  return {
    ...current,
    [serverKey]: {
      ...servers,
      antd: {
        command: 'npx',
        args: buildMcpArgs(globalOpts),
      },
    },
  };
}

function shellArg(value: string): string {
  return /^[A-Za-z0-9@._/:=-]+$/.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`;
}

function buildCliCommand(command: string, args: string[], opts: GlobalOptions): string {
  const parts = ['npx', '-y', '@ant-design/cli', command, ...args];
  if (opts.version) {
    parts.push('--version', opts.version);
  }
  if (opts.lang && opts.lang !== 'en') {
    parts.push('--lang', opts.lang);
  }
  return parts.map(shellArg).join(' ');
}

function createGitHubActionsWorkflow(globalOpts: GlobalOptions): string {
  return [
    'name: Ant Design CLI',
    '',
    'on:',
    '  pull_request:',
    '',
    'permissions:',
    '  contents: read',
    '',
    'jobs:',
    '  antd:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - uses: actions/checkout@v7',
    '      - uses: actions/setup-node@v6',
    '        with:',
    '          node-version: 20',
    '          cache: npm',
    '      - run: npm ci',
    '      - run: npm run build',
    '      - name: Run antd doctor',
    `        run: ${buildCliCommand('doctor', ['--format', 'json'], globalOpts)}`,
    '      - name: Run antd lint',
    `        run: ${buildCliCommand('lint', ['./src', '--format', 'json'], globalOpts)}`,
    '',
  ].join('\n');
}

function normalizeTextFile(content: string): string {
  return content.replace(/\r\n/g, '\n');
}

function stableJson(value: unknown): string {
  return JSON.stringify(value, null, 2) + '\n';
}

function createMcpInstructionsBlock(): string {
  return [
    INSTRUCTIONS_START,
    '## Ant Design CLI MCP',
    '',
    'When working with Ant Design in this repository, use the configured `antd` MCP server before writing component code:',
    '',
    '- Use `antd_info` for component props, defaults, common props, and native HTML element hints.',
    '- Use `antd_doc` when you need the full component API documentation.',
    '- Use `antd_demo` before generating non-trivial usage examples.',
    '- Use `antd_token` and `antd_design_md` for theme, token, and design-language work.',
    '- Use `antd_semantic` when customizing `classNames` or `styles` slots.',
    '- Use `antd_changelog` for version migration or API-diff questions.',
    '',
    INSTRUCTIONS_END,
  ].join('\n');
}

function getSkillDir(projectDir: string, client: AgentClient): string {
  if (client === 'claude') return join(projectDir, '.claude', 'skills', 'antd');
  return join(projectDir, '.agents', 'skills', 'antd');
}

function getSkillInstructionsPath(client: AgentClient): string {
  if (client === 'claude') return '.claude/skills/antd/SKILL.md';
  return '.agents/skills/antd/SKILL.md';
}

function createSkillInstructionsBlock(client: AgentClient): string {
  const skillPath = getSkillInstructionsPath(client);
  const label = client === 'claude' ? 'installed Ant Design skill' : 'shared Ant Design skill';
  return [
    INSTRUCTIONS_START,
    '## Ant Design CLI Skill',
    '',
    `Use the ${label} at \`${skillPath}\` before working on Ant Design code in this repository.`,
    '',
    'The skill teaches agents when and how to call `@ant-design/cli` commands such as `antd info`, `antd doc`, `antd demo`, `antd token`, `antd semantic`, and `antd changelog`.',
    '',
    INSTRUCTIONS_END,
  ].join('\n');
}

function createInstructionsBlock(mode: SetupMode, client: AgentClient): string {
  if (mode === 'skill') return createSkillInstructionsBlock(client);
  if (mode === 'both') {
    const skillPath = getSkillInstructionsPath(client);
    const label = client === 'claude' ? 'installed Ant Design skill' : 'shared Ant Design skill';
    return createMcpInstructionsBlock().replace(
      INSTRUCTIONS_END,
      [
        `Use the ${label} at \`${skillPath}\` for CLI fallback guidance and project-local agent instructions.`,
        '',
        INSTRUCTIONS_END,
      ].join('\n'),
    );
  }
  return createMcpInstructionsBlock();
}

function chooseInstructionsFile(projectDir: string, client: AgentClient): string {
  if (client === 'github-actions') return join(projectDir, '.github', 'workflows', 'antd-cli.yml');
  return join(projectDir, client === 'claude' ? 'CLAUDE.md' : 'AGENTS.md');
}

class InvalidInstructionMarkersError extends Error {}

function instructionMarkerProblem(content: string, file: string): string | undefined {
  const markers = content.match(new RegExp(`${INSTRUCTIONS_START}|${INSTRUCTIONS_END}`, 'g'));
  if (markers && (markers.length !== 2 || markers[0] !== INSTRUCTIONS_START || markers[1] !== INSTRUCTIONS_END)) {
    return `Invalid antd-cli setup markers in ${file}`;
  }
}

function readInstructions(file: string): string {
  const current = existsSync(file) ? readFileSync(file, 'utf-8') : '';
  const problem = instructionMarkerProblem(current, file);
  if (problem) throw new InvalidInstructionMarkersError(problem);
  return current;
}

function writeInstructions(file: string, dryRun: boolean, mode: SetupMode, client: AgentClient) {
  const current = readInstructions(file);
  const eol = current.includes('\r\n') ? '\r\n' : '\n';
  const block = createInstructionsBlock(mode, client).replaceAll('\n', eol);
  let next = current;
  if (current.includes(INSTRUCTIONS_START)) {
    next = current.replace(new RegExp(`${INSTRUCTIONS_START}[\\s\\S]*?${INSTRUCTIONS_END}`), block);
  } else {
    if (next && !next.endsWith('\n')) next += eol;
    if (next && !/\n\r?\n$/.test(next)) next += eol;
    next += block + eol;
  }

  const changed = normalizeTextFile(current) !== normalizeTextFile(next);
  if (!dryRun && changed) writeFileSync(file, next);
  return { file, changed };
}

function resolveBundledSkillDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, '../../skills/antd'),
    resolve(here, '../skills/antd'),
    resolve(process.cwd(), 'skills/antd'),
  ];

  const found = candidates.find((dir) => existsSync(join(dir, 'SKILL.md')));
  /* v8 ignore next 3 -- package.json includes skills/antd; this only guards broken installs */
  if (!found) {
    throw new Error('Bundled Ant Design skill not found');
  }
  return found;
}

function skillMatches(sourceSkill: string, targetSkill: string): boolean {
  return normalizeTextFile(readFileSync(sourceSkill, 'utf-8')) === normalizeTextFile(readFileSync(targetSkill, 'utf-8'));
}

function installSkill(projectDir: string, dryRun: boolean, client: AgentClient): { dir: string; changed: boolean } {
  const source = resolveBundledSkillDir();
  const target = getSkillDir(projectDir, client);
  const sourceSkill = join(source, 'SKILL.md');
  const targetSkill = join(target, 'SKILL.md');

  const changed = !existsSync(targetSkill) || !skillMatches(sourceSkill, targetSkill);
  if (changed && !dryRun) {
    mkdirSync(dirname(target), { recursive: true });
    cpSync(source, target, { recursive: true, force: true });
  }

  return { dir: target, changed };
}

function getServerEntry(config: Record<string, unknown>, serverKey: 'mcpServers' | 'servers'): unknown {
  const servers = config[serverKey];
  if (!servers || typeof servers !== 'object' || Array.isArray(servers)) return undefined;
  return (servers as Record<string, unknown>).antd;
}

function isMatchingServerEntry(actual: unknown, expected: Record<string, unknown>): boolean {
  if (!actual || typeof actual !== 'object' || Array.isArray(actual)) return false;
  const entry = actual as Record<string, unknown>;
  const expectedArgs = expected.args;
  return entry.command === expected.command
    && Array.isArray(entry.args)
    && Array.isArray(expectedArgs)
    && entry.args.length === expectedArgs.length
    && entry.args.every((arg, index) => arg === expectedArgs[index]);
}

function checkInstructions(projectDir: string, mode: SetupMode, client: AgentClient): string[] {
  const expected = createInstructionsBlock(mode, client);
  const file = chooseInstructionsFile(projectDir, client);

  if (!existsSync(file)) {
    return [mode === 'mcp' ? 'MCP instructions not found' : 'Skill instructions not found'];
  }
  const current = normalizeTextFile(readFileSync(file, 'utf-8'));
  const problem = instructionMarkerProblem(current, file);
  if (problem) return [problem];
  if (!current.includes(expected)) {
    return [mode === 'mcp' ? 'MCP instructions do not match expected instructions' : 'Skill instructions do not match expected instructions'];
  }
  return [];
}

function checkSkill(projectDir: string, client: AgentClient): string[] {
  const source = resolveBundledSkillDir();
  const sourceSkill = join(source, 'SKILL.md');
  const targetSkill = join(getSkillDir(projectDir, client), 'SKILL.md');

  if (!existsSync(targetSkill)) return ['Ant Design skill not installed'];
  if (!skillMatches(sourceSkill, targetSkill)) {
    return ['Ant Design skill does not match bundled skill'];
  }
  return [];
}

function checkAgent(
  client: AgentClient,
  projectDir: string,
  globalOpts: GlobalOptions,
  mode: SetupMode,
  shouldCheckInstructions = false,
): CheckAgentResult {
  const isGitHubActions = client === 'github-actions';
  const clientConfig = isMcpAgentClient(client) ? CLIENTS[client] : undefined;
  const file = isGitHubActions
    ? resolve(projectDir, '.github', 'workflows', 'antd-cli.yml')
    : clientConfig ? resolve(projectDir, clientConfig.file) : chooseInstructionsFile(projectDir, client);
  const targets = [
    ...(isGitHubActions ? [file] : []),
    ...((mode === 'mcp' || mode === 'both') && clientConfig ? [file] : []),
    ...(mode === 'skill' || mode === 'both' ? [getSkillDir(projectDir, client)] : []),
    ...(mode === 'skill' || mode === 'both' || shouldCheckInstructions ? [chooseInstructionsFile(projectDir, client)] : []),
  ];
  const expectedConfig = clientConfig ? createMergedConfig({}, clientConfig.serverKey, globalOpts) : {};
  const expected = clientConfig ? getServerEntry(expectedConfig, clientConfig.serverKey) as Record<string, unknown> : {};
  const problems: string[] = [];
  let actual: unknown;

  if (isGitHubActions) {
    const expectedWorkflow = createGitHubActionsWorkflow(globalOpts);
    if (!existsSync(file)) {
      problems.push('GitHub Actions workflow not found');
    } else {
      actual = normalizeTextFile(readFileSync(file, 'utf-8'));
      if (actual !== expectedWorkflow) {
        problems.push('GitHub Actions workflow does not match expected config');
      }
    }
    return {
      client,
      mode,
      file,
      targets,
      configured: problems.length === 0,
      problems,
      expected: { workflow: expectedWorkflow },
      actual,
    };
  }

  if ((mode === 'mcp' || mode === 'both') && clientConfig) {
    if (!existsSync(file)) {
      problems.push('Config file not found');
    } else {
      const current = readConfig(file);
      actual = getServerEntry(current, clientConfig.serverKey);
      if (!actual) {
        problems.push('Ant Design MCP server not configured');
      } else if (!isMatchingServerEntry(actual, expected)) {
        problems.push('Ant Design MCP server config does not match expected config');
      }
    }
  }

  if (mode === 'skill' || mode === 'both') {
    problems.push(...checkSkill(projectDir, client));
  }

  if (mode === 'skill' || mode === 'both' || shouldCheckInstructions) {
    problems.push(...checkInstructions(projectDir, mode, client));
  }

  return {
    client,
    mode,
    file,
    targets,
    configured: problems.length === 0,
    problems,
    expected,
    actual,
  };
}

function formatSetupMarkdown(result: SetupResult, lang: string): string {
  return [
    `## ${localize('Setup Agent', '配置 Agent', lang)}`,
    '',
    `| ${localize('Field', '字段', lang)} | ${localize('Value', '值', lang)} |`,
    '|---|---|',
    `| ${localize('Client', '客户端', lang)} | ${result.client} |`,
    `| ${localize('Mode', '模式', lang)} | ${result.mode} |`,
    `| ${localize('File', '文件', lang)} | ${result.file} |`,
    `| ${localize('Changed', '已变更', lang)} | ${String(result.changed)} |`,
    `| ${localize('Instructions Changed', '指令已变更', lang)} | ${String(result.instructionsChanged ?? false)} |`,
    `| ${localize('Dry Run', '预览模式', lang)} | ${String(result.dryRun)} |`,
  ].join('\n');
}

function printSetupResult(result: SetupResult | CheckAgentResult, format: OutputFormat, lang: string): void {
  if (format === 'json') {
    output(result, 'json');
    return;
  }
  if (format === 'markdown') {
    if ('configured' in result) {
      console.log(formatCheckAgentMarkdown(result, lang));
    } else {
      console.log(formatSetupMarkdown(result, lang));
    }
    return;
  }

  if ('configured' in result) {
    if (result.configured) {
      for (const target of result.targets) {
        console.log(localize(`Configured: ${target}`, `已配置: ${target}`, lang));
      }
    } else {
      for (const target of result.targets) {
        console.log(localize(`Not configured: ${target}`, `未配置: ${target}`, lang));
      }
      for (const problem of result.problems) {
        console.log(`- ${problem}`);
      }
    }
    return;
  }

  const changedTargets = [
    ...(result.changed ? [result.file] : []),
    ...(result.skillChanged && result.skillDir ? [result.skillDir] : []),
    ...(result.instructionsChanged && result.instructionsFile ? [result.instructionsFile] : []),
  ];
  const hasChanges = changedTargets.length > 0;
  const action = hasChanges
    ? result.dryRun
      ? localize('Would write', '将写入', lang)
      : localize('Wrote', '已写入', lang)
    : localize('Already configured', '已配置', lang);
  const fallbackTargets = [
    ...(result.mode === 'skill' ? [] : [result.file]),
    ...(result.skillDir ? [result.skillDir] : []),
    ...(result.instructionsFile ? [result.instructionsFile] : []),
  ];
  const targets = changedTargets.length > 0 ? changedTargets : fallbackTargets;
  for (const target of targets) {
    console.log(`${action}: ${target}`);
  }
}

function formatCheckAgentMarkdown(result: CheckAgentResult, lang: string): string {
  return [
    `## ${localize('Setup Agent Check', 'Agent 配置检查', lang)}`,
    '',
    `| ${localize('Field', '字段', lang)} | ${localize('Value', '值', lang)} |`,
    '|---|---|',
    `| ${localize('Client', '客户端', lang)} | ${result.client} |`,
    `| ${localize('Mode', '模式', lang)} | ${result.mode} |`,
    `| ${localize('File', '文件', lang)} | ${result.file} |`,
    `| ${localize('Targets', '目标', lang)} | ${result.targets.join('<br>')} |`,
    `| ${localize('Configured', '已配置', lang)} | ${String(result.configured)} |`,
    `| ${localize('Problems', '问题', lang)} | ${result.problems.join('; ') || '-'} |`,
  ].join('\n');
}

function getSetupErrorSuggestion(error: unknown, lang: string): string {
  if (error instanceof InvalidInstructionMarkersError) {
    return localize(
      'Check that the antd-cli setup block has a single start marker followed by a single end marker.',
      '请检查 antd-cli 指令块，确保只有一对标记，且 start 在 end 之前。',
      lang,
    );
  }
  if (error instanceof SyntaxError) {
    return localize(
      'Check that the target config file contains valid JSON.',
      '请检查目标配置文件是否为有效 JSON。',
      lang,
    );
  }
  return localize(
    'Check that the target files can be read and written, then retry.',
    '请检查目标文件是否可读写，然后重试。',
    lang,
  );
}

export function setup(
  client: AgentClient,
  projectDir: string,
  globalOpts: GlobalOptions,
  dryRun = false,
  mode: SetupMode = 'mcp',
  shouldWriteInstructions = false,
): SetupResult {
  const isGitHubActions = client === 'github-actions';
  const clientConfig = isMcpAgentClient(client) ? CLIENTS[client] : undefined;
  const file = isGitHubActions
    ? resolve(projectDir, '.github', 'workflows', 'antd-cli.yml')
    : clientConfig ? resolve(projectDir, clientConfig.file) : chooseInstructionsFile(projectDir, client);
  if (isGitHubActions) {
    const workflow = createGitHubActionsWorkflow(globalOpts);
    const current = existsSync(file) ? normalizeTextFile(readFileSync(file, 'utf-8')) : '';
    const changed = current !== workflow;
    if (!dryRun && changed) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, workflow);
    }
    return {
      client,
      mode,
      file,
      changed,
      dryRun,
      config: { workflow },
    };
  }

  const shouldWriteMcp = mode === 'mcp' || mode === 'both';
  const current = shouldWriteMcp && clientConfig ? readConfig(file) : {};
  const config = shouldWriteMcp && clientConfig ? createMergedConfig(current, clientConfig.serverKey, globalOpts) : {};
  const changed = shouldWriteMcp && stableJson(current) !== stableJson(config);
  const instructionsFile = mode === 'skill' || mode === 'both' || shouldWriteInstructions
    ? chooseInstructionsFile(projectDir, client)
    : undefined;
  let skill: { dir: string; changed: boolean } | undefined;

  // Validate before other writes, then re-read to preserve edits made during installation.
  if (!dryRun && instructionsFile) readInstructions(instructionsFile);

  if (!dryRun && changed) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, stableJson(config));
  }

  if (mode === 'skill' || mode === 'both') {
    skill = installSkill(projectDir, dryRun, client);
  }

  const instructions = instructionsFile ? writeInstructions(instructionsFile, dryRun, mode, client) : undefined;

  return {
    client,
    mode,
    file,
    changed,
    dryRun,
    config,
    ...(skill
      ? {
          skillDir: skill.dir,
          skillChanged: skill.changed,
        }
      : {}),
    ...(instructions
      ? {
          instructionsFile: instructions.file,
          instructionsChanged: instructions.changed,
        }
      : {}),
  };
}

export function registerSetupCommand(program: Command): void {
  program
    .command('setup')
    .description('Set up Ant Design MCP/Skill for AI agents or GitHub Actions')
    .requiredOption('--client <client>', 'Agent client: claude, cursor, vscode, codex, or github-actions')
    .option('--mode <mode>', 'Setup mode: mcp, skill, both, or ci')
    .option('--project <dir>', 'Project directory to write config into', process.cwd())
    .option('--dry-run', 'Preview the config without writing files')
    .option('--check', 'Check whether the agent is already configured')
    .option('--write-instructions', 'Write agent instructions for using the antd MCP server')
    .action((cmdOpts: SetupOptions) => {
      const opts = program.opts<GlobalOptions>();
      if (!isAgentClient(cmdOpts.client)) {
        const err = createError(
          ErrorCodes.INVALID_ARGUMENT,
          localize(
            `Unsupported agent client '${cmdOpts.client}'`,
            `不支持的 Agent 客户端 '${cmdOpts.client}'`,
            opts.lang,
          ),
          localize(
            'Use one of: claude, cursor, vscode, codex, github-actions.',
            '请使用: claude, cursor, vscode, codex, github-actions。',
            opts.lang,
          ),
        );
        printError(err, opts.format);
        process.exitCode = 1;
        return;
      }
      if (!isSetupMode(cmdOpts.mode ?? 'mcp')) {
        const err = createError(
          ErrorCodes.INVALID_ARGUMENT,
          localize(
            `Unsupported setup mode '${cmdOpts.mode}'`,
            `不支持的配置模式 '${cmdOpts.mode}'`,
            opts.lang,
          ),
          localize(
            'Use one of: mcp, skill, both, ci.',
            '请使用: mcp, skill, both, ci。',
            opts.lang,
          ),
        );
        printError(err, opts.format);
        process.exitCode = 1;
        return;
      }

      const mode = cmdOpts.mode ?? (cmdOpts.client === 'codex' ? 'skill' : cmdOpts.client === 'github-actions' ? 'ci' : 'mcp');
      if (cmdOpts.client === 'codex' && mode !== 'skill') {
        const err = createError(
          ErrorCodes.INVALID_ARGUMENT,
          localize(
            "Codex setup only supports '--mode skill'",
            "Codex setup 目前只支持 '--mode skill'",
            opts.lang,
          ),
          localize(
            'Use `antd setup --client codex --mode skill` to install the project skill.',
            '请使用 `antd setup --client codex --mode skill` 安装项目技能。',
            opts.lang,
          ),
        );
        printError(err, opts.format);
        process.exitCode = 1;
        return;
      }
      if (cmdOpts.client === 'github-actions' && mode !== 'ci') {
        const err = createError(
          ErrorCodes.INVALID_ARGUMENT,
          localize(
            "GitHub Actions setup only supports '--mode ci'",
            "GitHub Actions setup 目前只支持 '--mode ci'",
            opts.lang,
          ),
          localize(
            'Use `antd setup --client github-actions --mode ci` to write the workflow.',
            '请使用 `antd setup --client github-actions --mode ci` 写入 workflow。',
            opts.lang,
          ),
        );
        printError(err, opts.format);
        process.exitCode = 1;
        return;
      }
      if (cmdOpts.client !== 'github-actions' && mode === 'ci') {
        const err = createError(
          ErrorCodes.INVALID_ARGUMENT,
          localize(
            "'--mode ci' is only supported with --client github-actions",
            "'--mode ci' 仅支持与 --client github-actions 一起使用",
            opts.lang,
          ),
          localize(
            'Use `--mode mcp`, `--mode skill`, or `--mode both` for agent clients.',
            'Agent 客户端请使用 `--mode mcp`、`--mode skill` 或 `--mode both`。',
            opts.lang,
          ),
        );
        printError(err, opts.format);
        process.exitCode = 1;
        return;
      }

      try {
        const result = cmdOpts.check
          ? checkAgent(cmdOpts.client, cmdOpts.project, opts, mode, Boolean(cmdOpts.writeInstructions))
          : setup(
              cmdOpts.client,
              cmdOpts.project,
              opts,
              Boolean(cmdOpts.dryRun),
              mode,
              Boolean(cmdOpts.writeInstructions),
            );
        printSetupResult(result, opts.format, opts.lang);
        if ('configured' in result && !result.configured) {
          process.exitCode = 1;
        }
      } catch (error) {
        const err = createError(
          ErrorCodes.INVALID_ARGUMENT,
          localize(
            `Failed to configure agent: ${error instanceof Error ? error.message : String(error)}`,
            `配置 Agent 失败: ${error instanceof Error ? error.message : String(error)}`,
            opts.lang,
          ),
          getSetupErrorSuggestion(error, opts.lang),
        );
        printError(err, opts.format);
        process.exitCode = 1;
      }
    });
}
