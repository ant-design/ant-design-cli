import { Command, Option } from 'commander';
import { registerListCommand } from './commands/list.js';
import { registerInfoCommand } from './commands/info.js';
import { registerDocCommand } from './commands/doc.js';
import { registerDemoCommand } from './commands/demo.js';
import { registerTokenCommand } from './commands/token.js';
import { registerDesignCommand } from './commands/design.js';
import { registerSemanticCommand } from './commands/semantic.js';
import { registerChangelogCommand } from './commands/changelog.js';
import { registerDoctorCommand } from './commands/doctor.js';
import { registerUsageCommand } from './commands/usage.js';
import { registerLintCommand } from './commands/lint.js';
import { registerMigrateCommand } from './commands/migrate.js';
import { registerBugCommand, registerBugCliCommand } from './commands/bug.js';
import { registerEnvCommand } from './commands/env.js';
import { registerUpgradeCommand } from './commands/upgrade.js';
import { registerMcpCommand } from './commands/mcp.js';
import { registerSetupCommand } from './commands/setup.js';
import { checkForUpdate } from './utils/update-check.js';
import { createHelpBanner } from './output/banner.js';
import { enableVersionFallbackWarning, loadMetadataForVersion } from './data/loader.js';
import { compare, valid } from './data/version.js';
import { localize, type GlobalOptions } from './types.js';
declare const __CLI_VERSION__: string;
const CLI_VERSION = __CLI_VERSION__;

export function createProgram(): Command {
  const program = new Command();
  let displayedRootHelp = false;

  program
    .name('antd')
    .description('CLI tool for querying antd knowledge and analyzing antd usage')
    .addHelpCommand('help [command]', 'display help for command')
    .option('--format <format>', 'Output format: json, text, or markdown', 'text')
    .option('--version <version>', 'Target antd version (e.g. 5.20.0)')
    .option('--lang <lang>', 'Output language: en or zh', 'en')
    .option('--detail', 'Full information output', false);

  program.addHelpText('before', () => createHelpBanner(CLI_VERSION));

  // -V for CLI version (--version is used for antd version targeting)
  program.addOption(new Option('-V, --cli-version', 'Output the CLI version number'));

  // Handle -V/--cli-version via Commander event (fires before subcommand dispatch)
  program.on('option:cli-version', () => {
    // eslint-disable-next-line no-console
    console.log(CLI_VERSION);
    process.exit(0);
  });

  // Knowledge Query commands
  registerListCommand(program);
  registerInfoCommand(program);
  registerDocCommand(program);
  registerDemoCommand(program);
  registerTokenCommand(program);
  registerDesignCommand(program);
  registerSemanticCommand(program);
  registerChangelogCommand(program);

  // Project Analysis commands
  registerDoctorCommand(program);
  registerUsageCommand(program);
  registerLintCommand(program);
  registerMigrateCommand(program);
  registerEnvCommand(program);

  // MCP server
  registerMcpCommand(program);
  registerSetupCommand(program);

  // CLI Management commands
  registerUpgradeCommand(program);

  // Issue Reporting commands
  registerBugCommand(program);
  registerBugCliCommand(program);

  program.action(() => {
    displayedRootHelp = true;
    program.outputHelp();
  });

  // Validate global options before any command runs
  program.hook('preAction', (_, actionCommand) => {
    const opts = program.opts<GlobalOptions>();
    enableVersionFallbackWarning(actionCommand.name() === 'mcp' && Boolean(opts.version));
    const validFormats = ['json', 'text', 'markdown'];
    const validLangs = ['en', 'zh'];
    if (!validFormats.includes(opts.format)) {
      program.error(`Error: Invalid format '${opts.format}'. Must be one of: ${validFormats.join(', ')}`);
    }
    if (!validLangs.includes(opts.lang)) {
      program.error(`Error: Invalid language '${opts.lang}'. Must be one of: ${validLangs.join(', ')}`);
    }
  });

  program.hook('postAction', async (_, actionCommand) => {
    if (displayedRootHelp || actionCommand.name() === 'upgrade') {
      return;
    }
    const { version, lang } = program.opts<GlobalOptions>();
    if (version && valid(version) && !process.exitCode &&
      ['list', 'info', 'doc', 'demo', 'token', 'semantic'].includes(actionCommand.name())) {
      const snapshot = loadMetadataForVersion(version);
      if (!snapshot.components.length) {
        console.error(localize(
          `[antd-cli] No bundled snapshot for antd ${version}.`,
          `[antd-cli] 未内置 antd ${version} 的快照。`,
          lang,
        ));
      } else if (compare(version, snapshot.version) !== 0) {
        console.error(localize(
          `[antd-cli] Using the ${snapshot.version} snapshot for antd ${version}.`,
          `[antd-cli] 查询 antd ${version} 使用的是 ${snapshot.version} 快照。`,
          lang,
        ));
      }
    }
    await checkForUpdate();
  });

  return program;
}

// Auto-run when executed as CLI (skip when imported by tests)
/* v8 ignore next 3 -- entry point; only runs when invoked as a binary, not under vitest */
if (!process.env.VITEST) {
  await createProgram().parseAsync();
}
