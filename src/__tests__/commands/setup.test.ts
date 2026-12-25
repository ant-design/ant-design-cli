import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runCLI } from '../helper.js';

function withTempProject<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'antd-cli-setup-'));
  return fn(dir).finally(() => {
    rmSync(dir, { recursive: true, force: true });
  });
}

function readJson(path: string): any {
  return JSON.parse(readFileSync(path, 'utf-8'));
}

describe('setup command', () => {
  it('previews Claude Code MCP config without writing files in dry run mode', async () => {
    await withTempProject(async (dir) => {
      const result = await runCLI(
        'setup',
        '--client',
        'claude',
        '--project',
        dir,
        '--dry-run',
        '--format',
        'json',
        '--version',
        '5.29.3',
        '--lang',
        'zh',
      );

      expect(result.exitCode).toBe(0);
      expect(existsSync(join(dir, '.mcp.json'))).toBe(false);

      const data = JSON.parse(result.stdout);
      expect(data.client).toBe('claude');
      expect(data.dryRun).toBe(true);
      expect(data.changed).toBe(true);
      expect(data.file).toBe(join(dir, '.mcp.json'));
      expect(data.config.mcpServers.antd).toEqual({
        command: 'npx',
        args: ['-y', '@ant-design/cli', 'mcp', '--version', '5.29.3', '--lang', 'zh'],
      });
    });
  });

  it('previews a write only when setup would change the config', async () => {
    await withTempProject(async (dir) => {
      const preview = await runCLI('setup', '--client', 'claude', '--project', dir, '--dry-run');
      expect(preview.stdout).toContain(`Would write: ${join(dir, '.mcp.json')}`);
      expect(existsSync(join(dir, '.mcp.json'))).toBe(false);

      await runCLI('setup', '--client', 'claude', '--project', dir);

      const result = await runCLI('setup', '--client', 'claude', '--project', dir, '--dry-run');

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain(`Already configured: ${join(dir, '.mcp.json')}`);
      expect(result.stdout).not.toContain('Would write');
    });
  });

  it('writes Cursor MCP config while preserving existing servers', async () => {
    await withTempProject(async (dir) => {
      const cursorDir = join(dir, '.cursor');
      mkdirSync(cursorDir, { recursive: true });
      writeFileSync(join(cursorDir, 'mcp.json'), JSON.stringify({
        mcpServers: {
          existing: { command: 'node', args: ['server.js'] },
        },
      }));

      const result = await runCLI('setup', '--client', 'cursor', '--project', dir, '--format', 'json');

      expect(result.exitCode).toBe(0);
      const data = JSON.parse(result.stdout);
      expect(data.changed).toBe(true);

      const config = readJson(join(cursorDir, 'mcp.json'));
      expect(config.mcpServers.existing).toEqual({ command: 'node', args: ['server.js'] });
      expect(config.mcpServers.antd).toEqual({
        command: 'npx',
        args: ['-y', '@ant-design/cli', 'mcp'],
      });
    });
  });

  it('writes VS Code MCP config using the servers key', async () => {
    await withTempProject(async (dir) => {
      const result = await runCLI('setup', '--client', 'vscode', '--project', dir, '--format', 'json');

      expect(result.exitCode).toBe(0);
      const data = JSON.parse(result.stdout);
      expect(data.file).toBe(join(dir, '.vscode', 'mcp.json'));

      const config = readJson(join(dir, '.vscode', 'mcp.json'));
      expect(config.servers.antd).toEqual({
        command: 'npx',
        args: ['-y', '@ant-design/cli', 'mcp'],
      });
    });
  });

  it('rejects prototype property names as unsupported clients', async () => {
    await withTempProject(async (dir) => {
      const result = await runCLI('setup', '--client', 'toString', '--project', dir, '--format', 'json');

      expect(result.exitCode).toBe(1);
      const err = JSON.parse(result.stderr);
      expect(err.code).toBe('INVALID_ARGUMENT');
      expect(err.message).toContain("Unsupported agent client 'toString'");
    });
  });

  it('treats an empty existing config file as an empty config', async () => {
    await withTempProject(async (dir) => {
      writeFileSync(join(dir, '.mcp.json'), '   \n');

      const result = await runCLI('setup', '--client', 'claude', '--project', dir, '--format', 'json');

      expect(result.exitCode).toBe(0);
      expect(readJson(join(dir, '.mcp.json')).mcpServers.antd).toEqual({
        command: 'npx',
        args: ['-y', '@ant-design/cli', 'mcp'],
      });
    });
  });

  it('treats a non-object existing config file as an empty config', async () => {
    await withTempProject(async (dir) => {
      writeFileSync(join(dir, '.mcp.json'), '[]');

      const result = await runCLI('setup', '--client', 'claude', '--project', dir, '--format', 'json');

      expect(result.exitCode).toBe(0);
      expect(readJson(join(dir, '.mcp.json')).mcpServers.antd).toEqual({
        command: 'npx',
        args: ['-y', '@ant-design/cli', 'mcp'],
      });
    });
  });

  it('reports invalid JSON config files as setup errors', async () => {
    await withTempProject(async (dir) => {
      writeFileSync(join(dir, '.mcp.json'), '{');

      const result = await runCLI('setup', '--client', 'claude', '--project', dir, '--format', 'json');

      expect(result.exitCode).toBe(1);
      const error = JSON.parse(result.stderr);
      expect(error.code).toBe('INVALID_ARGUMENT');
      expect(error.message).toContain('Failed to configure agent');
      expect(error.suggestion).toContain('valid JSON');
    });
  });

  it('does not report non-JSON setup failures as JSON errors', async () => {
    await withTempProject(async (dir) => {
      writeFileSync(join(dir, '.agents'), 'not a directory');

      const result = await runCLI('setup', '--client', 'cursor', '--project', dir, '--mode', 'skill', '--format', 'json');

      expect(result.exitCode).toBe(1);
      const error = JSON.parse(result.stderr);
      expect(error.code).toBe('INVALID_ARGUMENT');
      expect(error.message).toContain('Failed to configure agent');
      expect(error.suggestion).toContain('read and written');
      expect(error.suggestion).not.toContain('valid JSON');
    });
  });

  it('checks whether the agent MCP config is already installed', async () => {
    await withTempProject(async (dir) => {
      const missing = await runCLI('setup', '--client', 'claude', '--project', dir, '--check', '--format', 'json');
      expect(missing.exitCode).toBe(1);
      const missingData = JSON.parse(missing.stdout);
      expect(missingData.configured).toBe(false);
      expect(missingData.problems).toContain('Config file not found');

      await runCLI('setup', '--client', 'claude', '--project', dir);

      const configured = await runCLI('setup', '--client', 'claude', '--project', dir, '--check', '--format', 'json');
      expect(configured.exitCode).toBe(0);
      const configuredData = JSON.parse(configured.stdout);
      expect(configuredData.configured).toBe(true);
      expect(configuredData.problems).toEqual([]);
    });
  });

  it('reports MCP check problems in text output', async () => {
    await withTempProject(async (dir) => {
      const missing = await runCLI('setup', '--client', 'claude', '--project', dir, '--check');
      expect(missing.exitCode).toBe(1);
      expect(missing.stdout).toContain(`Not configured: ${join(dir, '.mcp.json')}`);
      expect(missing.stdout).toContain('- Config file not found');

      await runCLI('setup', '--client', 'claude', '--project', dir);
      const configured = await runCLI('setup', '--client', 'claude', '--project', dir, '--check');

      expect(configured.exitCode).toBe(0);
      expect(configured.stdout).toContain(`Configured: ${join(dir, '.mcp.json')}`);
    });
  });

  it('checks MCP config semantically regardless of key order', async () => {
    await withTempProject(async (dir) => {
      writeFileSync(join(dir, '.mcp.json'), JSON.stringify({
        mcpServers: {
          antd: {
            args: ['-y', '@ant-design/cli', 'mcp'],
            command: 'npx',
          },
        },
      }));

      const configured = await runCLI('setup', '--client', 'claude', '--project', dir, '--check', '--format', 'json');

      expect(configured.exitCode).toBe(0);
      expect(JSON.parse(configured.stdout).configured).toBe(true);
    });
  });

  it('reports malformed MCP server containers and entries during check', async () => {
    await withTempProject(async (dir) => {
      writeFileSync(join(dir, '.mcp.json'), JSON.stringify({ mcpServers: [] }));

      const missingEntry = await runCLI('setup', '--client', 'claude', '--project', dir, '--check', '--format', 'json');
      expect(missingEntry.exitCode).toBe(1);
      expect(JSON.parse(missingEntry.stdout).problems).toContain('Ant Design MCP server not configured');

      writeFileSync(join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { antd: [] } }));
      const malformedEntry = await runCLI('setup', '--client', 'claude', '--project', dir, '--check', '--format', 'json');

      expect(malformedEntry.exitCode).toBe(1);
      expect(JSON.parse(malformedEntry.stdout).problems).toContain('Ant Design MCP server config does not match expected config');
    });
  });

  it('renders setup and check markdown output', async () => {
    await withTempProject(async (dir) => {
      const setupResult = await runCLI('setup', '--client', 'claude', '--project', dir, '--mode', 'both', '--format', 'markdown');

      expect(setupResult.exitCode).toBe(0);
      expect(setupResult.stdout).toContain('## Setup Agent');
      expect(setupResult.stdout).toContain('| Client | claude |');
      expect(setupResult.stdout).toContain('| Mode | both |');
      expect(setupResult.stdout).toContain('| Instructions Changed | true |');

      const checkResult = await runCLI('setup', '--client', 'claude', '--project', dir, '--mode', 'both', '--check', '--format', 'markdown');
      expect(checkResult.exitCode).toBe(0);
      expect(checkResult.stdout).toContain('## Setup Agent Check');
      expect(checkResult.stdout).toContain('| Configured | true |');
      expect(checkResult.stdout).toContain('| Problems | - |');
    });
  });

  it('rejects unsupported setup modes', async () => {
    await withTempProject(async (dir) => {
      const result = await runCLI('setup', '--client', 'claude', '--project', dir, '--mode', 'invalid', '--format', 'json');

      expect(result.exitCode).toBe(1);
      const error = JSON.parse(result.stderr);
      expect(error.code).toBe('INVALID_ARGUMENT');
      expect(error.message).toContain("Unsupported setup mode 'invalid'");
    });
  });

  it('writes idempotent AGENTS.md instructions when requested', async () => {
    await withTempProject(async (dir) => {
      const original = '# Project Instructions\r\n\r\nKeep this line.  \r\n';
      writeFileSync(join(dir, 'AGENTS.md'), original);

      const result = await runCLI(
        'setup',
        '--client',
        'cursor',
        '--project',
        dir,
        '--write-instructions',
        '--format',
        'json',
      );
      expect(result.exitCode).toBe(0);
      const data = JSON.parse(result.stdout);
      expect(data.instructionsChanged).toBe(true);
      expect(data.instructionsFile).toBe(join(dir, 'AGENTS.md'));

      const first = readFileSync(join(dir, 'AGENTS.md'), 'utf-8');
      expect(first.startsWith(original + '\r\n<!-- antd-cli setup start -->\r\n')).toBe(true);
      expect(first).toContain('use the configured `antd` MCP server');
      expect(first.match(/antd-cli setup start/g)).toHaveLength(1);

      const secondRun = await runCLI(
        'setup',
        '--client',
        'cursor',
        '--project',
        dir,
        '--write-instructions',
        '--format',
        'json',
      );
      expect(secondRun.exitCode).toBe(0);
      const secondData = JSON.parse(secondRun.stdout);
      expect(secondData.instructionsChanged).toBe(false);
      const second = readFileSync(join(dir, 'AGENTS.md'), 'utf-8');
      expect(second.match(/antd-cli setup start/g)).toHaveLength(1);
    });
  });

  it('rejects an incomplete instruction block before writing any setup files', async () => {
    await withTempProject(async (dir) => {
      const file = join(dir, 'CLAUDE.md');
      const original = '<!-- antd-cli setup start -->\n\n# Project rules\nKeep this line.\n';
      writeFileSync(file, original);

      const result = await runCLI('setup', '--client', 'claude', '--mode', 'both', '--project', dir, '--format', 'json');
      expect(result.exitCode).toBe(1);
      expect(JSON.parse(result.stderr).message).toContain('CLAUDE.md');
      expect(readFileSync(file, 'utf-8')).toBe(original);
      expect(existsSync(join(dir, '.mcp.json'))).toBe(false);
      expect(existsSync(join(dir, '.claude'))).toBe(false);
    });
  });

  it('does not accept or overwrite a valid block preceded by a stray start marker', async () => {
    await withTempProject(async (dir) => {
      const args = ['setup', '--client', 'codex', '--project', dir, '--format', 'json'];
      await runCLI(...args);
      const file = join(dir, 'AGENTS.md');
      const original = '<!-- antd-cli setup start -->\nKeep this line.\n' + readFileSync(file, 'utf-8');
      writeFileSync(file, original);

      const check = await runCLI(...args, '--check');
      expect(check.exitCode).toBe(1);
      expect(JSON.parse(check.stdout).configured).toBe(false);
      expect((await runCLI(...args, '--dry-run')).exitCode).toBe(1);
      expect((await runCLI(...args)).exitCode).toBe(1);
      expect(readFileSync(file, 'utf-8')).toBe(original);
    });
  });

  it('keeps matching instructions and skill files with CRLF line endings', async () => {
    await withTempProject(async (dir) => {
      const args = ['setup', '--client', 'codex', '--project', dir, '--format', 'json'];
      await runCLI(...args);
      const files = [join(dir, 'AGENTS.md'), join(dir, '.agents', 'skills', 'antd', 'SKILL.md')];
      for (const file of files) {
        writeFileSync(file, readFileSync(file, 'utf-8').replace(/\r?\n/g, '\r\n'));
      }

      expect((await runCLI(...args, '--check')).exitCode).toBe(0);
      const result = await runCLI(...args);
      expect(JSON.parse(result.stdout)).toMatchObject({ instructionsChanged: false, skillChanged: false });
    });
  });

  it('supports skill mode without writing MCP config', async () => {
    await withTempProject(async (dir) => {
      const result = await runCLI(
        'setup',
        '--client',
        'claude',
        '--project',
        dir,
        '--mode',
        'skill',
        '--format',
        'json',
      );

      expect(result.exitCode).toBe(0);
      expect(existsSync(join(dir, '.mcp.json'))).toBe(false);

      const data = JSON.parse(result.stdout);
      expect(data.mode).toBe('skill');
      expect(data.changed).toBe(false);
      expect(data.skillChanged).toBe(true);
      expect(data.skillDir).toBe(join(dir, '.claude', 'skills', 'antd'));
      expect(data.instructionsChanged).toBe(true);
      expect(data.instructionsFile).toBe(join(dir, 'CLAUDE.md'));

      expect(existsSync(join(dir, '.mcp.json'))).toBe(false);
      expect(readFileSync(join(dir, '.claude', 'skills', 'antd', 'SKILL.md'), 'utf-8')).toContain('name: antd');

      const instructions = readFileSync(join(dir, 'CLAUDE.md'), 'utf-8');
      expect(instructions).toContain('Use the installed Ant Design skill at `.claude/skills/antd/SKILL.md`');
    });
  });

  it('writes Cursor skill references and instructions to generic agent files', async () => {
    await withTempProject(async (dir) => {
      writeFileSync(join(dir, 'CLAUDE.md'), '# Claude Instructions\n');

      const result = await runCLI('setup', '--client', 'cursor', '--project', dir, '--mode', 'skill', '--format', 'json');

      expect(result.exitCode).toBe(0);
      const data = JSON.parse(result.stdout);
      expect(data.skillDir).toBe(join(dir, '.agents', 'skills', 'antd'));
      expect(data.instructionsFile).toBe(join(dir, 'AGENTS.md'));
      expect(existsSync(join(dir, '.claude', 'skills', 'antd', 'SKILL.md'))).toBe(false);
      expect(readFileSync(join(dir, '.agents', 'skills', 'antd', 'SKILL.md'), 'utf-8')).toContain('name: antd');
      expect(readFileSync(join(dir, 'AGENTS.md'), 'utf-8')).toContain('Use the shared Ant Design skill at `.agents/skills/antd/SKILL.md`');
      expect(readFileSync(join(dir, 'CLAUDE.md'), 'utf-8')).toBe('# Claude Instructions\n');
    });
  });

  it('installs Codex shared skills and writes AGENTS.md instructions', async () => {
    await withTempProject(async (dir) => {
      const result = await runCLI('setup', '--client', 'codex', '--project', dir, '--format', 'json');

      expect(result.exitCode).toBe(0);
      const data = JSON.parse(result.stdout);
      expect(data.client).toBe('codex');
      expect(data.mode).toBe('skill');
      expect(data.changed).toBe(false);
      expect(data.skillDir).toBe(join(dir, '.agents', 'skills', 'antd'));
      expect(data.instructionsFile).toBe(join(dir, 'AGENTS.md'));
      expect(existsSync(join(dir, '.agents', 'skills', 'antd', 'SKILL.md'))).toBe(true);
      expect(readFileSync(join(dir, 'AGENTS.md'), 'utf-8')).toContain('Use the shared Ant Design skill at `.agents/skills/antd/SKILL.md`');

      const check = await runCLI('setup', '--client', 'codex', '--project', dir, '--check', '--format', 'json');
      expect(check.exitCode).toBe(0);
      expect(JSON.parse(check.stdout).configured).toBe(true);
    });
  });

  it('rejects Codex MCP setup modes because only skill install is supported', async () => {
    await withTempProject(async (dir) => {
      const result = await runCLI('setup', '--client', 'codex', '--project', dir, '--mode', 'mcp', '--format', 'json');

      expect(result.exitCode).toBe(1);
      const error = JSON.parse(result.stderr);
      expect(error.message).toContain("Codex setup only supports '--mode skill'");
    });
  });

  it('prints the instructions file when only skill instructions change in text mode', async () => {
    await withTempProject(async (dir) => {
      writeFileSync(join(dir, 'CLAUDE.md'), '# Claude Instructions\n');
      await runCLI('setup', '--client', 'claude', '--project', dir, '--mode', 'skill');

      writeFileSync(join(dir, 'CLAUDE.md'), '# Claude Instructions\n');

      const result = await runCLI('setup', '--client', 'claude', '--project', dir, '--mode', 'skill');

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain(join(dir, 'CLAUDE.md'));
      expect(result.stdout).not.toContain(join(dir, '.mcp.json'));
    });
  });

  it('supports both mode by writing MCP config and Claude skill instructions', async () => {
    await withTempProject(async (dir) => {
      const result = await runCLI(
        'setup',
        '--client',
        'claude',
        '--project',
        dir,
        '--mode',
        'both',
        '--format',
        'json',
      );

      expect(result.exitCode).toBe(0);
      const data = JSON.parse(result.stdout);
      expect(data.mode).toBe('both');
      expect(data.changed).toBe(true);
      expect(data.skillChanged).toBe(true);
      expect(data.instructionsChanged).toBe(true);
      expect(readJson(join(dir, '.mcp.json')).mcpServers.antd).toEqual({
        command: 'npx',
        args: ['-y', '@ant-design/cli', 'mcp'],
      });
      expect(readFileSync(join(dir, '.claude', 'skills', 'antd', 'SKILL.md'), 'utf-8')).toContain('name: antd');
      expect(readFileSync(join(dir, 'CLAUDE.md'), 'utf-8')).toContain('Use the installed Ant Design skill at `.claude/skills/antd/SKILL.md`');
    });
  });

  it('prints every changed target in text mode when multiple files are written', async () => {
    await withTempProject(async (dir) => {
      const result = await runCLI('setup', '--client', 'claude', '--project', dir, '--mode', 'both');

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain(`Wrote: ${join(dir, '.mcp.json')}`);
      expect(result.stdout).toContain(`Wrote: ${join(dir, '.claude', 'skills', 'antd')}`);
      expect(result.stdout).toContain(`Wrote: ${join(dir, 'CLAUDE.md')}`);
    });
  });

  it('prints Wrote when only the skill directory changes', async () => {
    await withTempProject(async (dir) => {
      await runCLI('setup', '--client', 'claude', '--project', dir, '--mode', 'skill');
      rmSync(join(dir, '.claude'), { recursive: true, force: true });

      const result = await runCLI('setup', '--client', 'claude', '--project', dir, '--mode', 'skill');

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain(`Wrote: ${join(dir, '.claude', 'skills', 'antd')}`);
      expect(result.stdout).not.toContain('Already configured');
    });
  });

  it('prints skill targets when skill mode is already configured', async () => {
    await withTempProject(async (dir) => {
      await runCLI('setup', '--client', 'cursor', '--project', dir, '--mode', 'skill');

      const result = await runCLI('setup', '--client', 'cursor', '--project', dir, '--mode', 'skill');

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain(`Already configured: ${join(dir, '.agents', 'skills', 'antd')}`);
      expect(result.stdout).toContain(`Already configured: ${join(dir, 'AGENTS.md')}`);
      expect(result.stdout).not.toContain(join(dir, '.cursor', 'mcp.json'));
    });
  });

  it('checks MCP instructions when --check is combined with --write-instructions', async () => {
    await withTempProject(async (dir) => {
      await runCLI('setup', '--client', 'claude', '--project', dir);

      const missingInstructions = await runCLI(
        'setup',
        '--client',
        'claude',
        '--project',
        dir,
        '--check',
        '--write-instructions',
        '--format',
        'json',
      );

      expect(missingInstructions.exitCode).toBe(1);
      expect(JSON.parse(missingInstructions.stdout).problems).toContain('MCP instructions not found');

      await runCLI('setup', '--client', 'claude', '--project', dir, '--write-instructions');
      const configured = await runCLI(
        'setup',
        '--client',
        'claude',
        '--project',
        dir,
        '--check',
        '--write-instructions',
        '--format',
        'json',
      );

      expect(configured.exitCode).toBe(0);
      expect(JSON.parse(configured.stdout).configured).toBe(true);
    });
  });

  it('checks instructions in the same file setup would write', async () => {
    await withTempProject(async (dir) => {
      writeFileSync(join(dir, 'CLAUDE.md'), '# Claude Instructions\n');
      writeFileSync(join(dir, 'AGENTS.md'), '# Project Instructions\n');
      await runCLI('setup', '--client', 'claude', '--project', dir, '--mode', 'both');
      const agentsWithInstructions = readFileSync(join(dir, 'CLAUDE.md'), 'utf-8');
      writeFileSync(join(dir, 'CLAUDE.md'), '# Claude Instructions\n');
      writeFileSync(join(dir, 'AGENTS.md'), agentsWithInstructions);

      const result = await runCLI(
        'setup',
        '--client',
        'claude',
        '--project',
        dir,
        '--mode',
        'both',
        '--check',
        '--format',
        'json',
      );

      expect(result.exitCode).toBe(1);
      expect(JSON.parse(result.stdout).problems).toContain('Skill instructions do not match expected instructions');
    });
  });

  it('checks skill mode installation and instructions', async () => {
    await withTempProject(async (dir) => {
      const missing = await runCLI(
        'setup',
        '--client',
        'claude',
        '--project',
        dir,
        '--mode',
        'skill',
        '--check',
        '--format',
        'json',
      );
      expect(missing.exitCode).toBe(1);
      const missingData = JSON.parse(missing.stdout);
      expect(missingData.targets).toEqual([
        join(dir, '.claude', 'skills', 'antd'),
        join(dir, 'CLAUDE.md'),
      ]);
      expect(missingData.problems).toContain('Ant Design skill not installed');
      expect(missingData.problems).toContain('Skill instructions not found');

      await runCLI('setup', '--client', 'claude', '--project', dir, '--mode', 'skill');

      const configured = await runCLI(
        'setup',
        '--client',
        'claude',
        '--project',
        dir,
        '--mode',
        'skill',
        '--check',
        '--format',
        'json',
      );
      expect(configured.exitCode).toBe(0);
      expect(JSON.parse(configured.stdout).configured).toBe(true);
    });
  });

  it('reports skill check targets in text output', async () => {
    await withTempProject(async (dir) => {
      await runCLI('setup', '--client', 'cursor', '--project', dir, '--mode', 'skill');

      const result = await runCLI('setup', '--client', 'cursor', '--project', dir, '--mode', 'skill', '--check');

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain(`Configured: ${join(dir, '.agents', 'skills', 'antd')}`);
      expect(result.stdout).toContain(`Configured: ${join(dir, 'AGENTS.md')}`);
      expect(result.stdout).not.toContain(join(dir, '.cursor', 'mcp.json'));
    });
  });

  it('reports a mismatched installed skill', async () => {
    await withTempProject(async (dir) => {
      await runCLI('setup', '--client', 'claude', '--project', dir, '--mode', 'skill');
      writeFileSync(join(dir, '.claude', 'skills', 'antd', 'SKILL.md'), 'name: stale\n');

      const result = await runCLI('setup', '--client', 'claude', '--project', dir, '--mode', 'skill', '--check', '--format', 'json');

      expect(result.exitCode).toBe(1);
      expect(JSON.parse(result.stdout).problems).toContain('Ant Design skill does not match bundled skill');
    });
  });

  it('previews shared skill installation during dry run', async () => {
    await withTempProject(async (dir) => {
      const result = await runCLI('setup', '--client', 'cursor', '--project', dir, '--mode', 'skill', '--dry-run', '--format', 'json');

      expect(result.exitCode).toBe(0);
      const data = JSON.parse(result.stdout);
      expect(data.skillDir).toBe(join(dir, '.agents', 'skills', 'antd'));
      expect(data.skillChanged).toBe(true);
      expect(existsSync(join(dir, '.agents', 'skills', 'antd', 'SKILL.md'))).toBe(false);
    });
  });

  it('writes GitHub Actions workflow for Ant Design checks', async () => {
    await withTempProject(async (dir) => {
      const result = await runCLI('setup', '--client', 'github-actions', '--project', dir, '--format', 'json');

      expect(result.exitCode).toBe(0);
      const data = JSON.parse(result.stdout);
      expect(data.client).toBe('github-actions');
      expect(data.mode).toBe('ci');
      expect(data.changed).toBe(true);
      expect(data.file).toBe(join(dir, '.github', 'workflows', 'antd-cli.yml'));

      const workflow = readFileSync(join(dir, '.github', 'workflows', 'antd-cli.yml'), 'utf-8');
      expect(workflow).toContain('name: Ant Design CLI');
      expect(workflow).toContain('uses: actions/checkout@v7');
      expect(workflow).toContain('uses: actions/setup-node@v6');
      expect(workflow).toContain('npx -y @ant-design/cli doctor --format json');
      expect(workflow).toContain('npx -y @ant-design/cli lint ./src --format json');

      const check = await runCLI('setup', '--client', 'github-actions', '--project', dir, '--check', '--format', 'json');
      expect(check.exitCode).toBe(0);
      expect(JSON.parse(check.stdout).configured).toBe(true);
    });
  });

  it('passes global version and language options to the GitHub Actions workflow', async () => {
    await withTempProject(async (dir) => {
      const result = await runCLI(
        'setup',
        '--client',
        'github-actions',
        '--project',
        dir,
        '--format',
        'json',
        '--version',
        '5.29.3',
        '--lang',
        'zh',
      );

      expect(result.exitCode).toBe(0);
      const workflow = readFileSync(join(dir, '.github', 'workflows', 'antd-cli.yml'), 'utf-8');
      expect(workflow).toContain('npx -y @ant-design/cli doctor --format json --version 5.29.3 --lang zh');
      expect(workflow).toContain('npx -y @ant-design/cli lint ./src --format json --version 5.29.3 --lang zh');
    });
  });

  it('reports missing and mismatched GitHub Actions workflows during check', async () => {
    await withTempProject(async (dir) => {
      const missing = await runCLI('setup', '--client', 'github-actions', '--project', dir, '--check', '--format', 'json');
      expect(missing.exitCode).toBe(1);
      expect(JSON.parse(missing.stdout).problems).toContain('GitHub Actions workflow not found');

      const workflowDir = join(dir, '.github', 'workflows');
      mkdirSync(workflowDir, { recursive: true });
      writeFileSync(join(workflowDir, 'antd-cli.yml'), 'name: stale\n');

      const mismatched = await runCLI('setup', '--client', 'github-actions', '--project', dir, '--check', '--format', 'json');
      expect(mismatched.exitCode).toBe(1);
      expect(JSON.parse(mismatched.stdout).problems).toContain('GitHub Actions workflow does not match expected config');
    });
  });

  it('checks GitHub Actions workflow with CRLF line endings', async () => {
    await withTempProject(async (dir) => {
      await runCLI('setup', '--client', 'github-actions', '--project', dir);
      const workflowPath = join(dir, '.github', 'workflows', 'antd-cli.yml');
      writeFileSync(workflowPath, readFileSync(workflowPath, 'utf-8').replace(/\n/g, '\r\n'));

      const check = await runCLI('setup', '--client', 'github-actions', '--project', dir, '--check', '--format', 'json');

      expect(check.exitCode).toBe(0);
      expect(JSON.parse(check.stdout).configured).toBe(true);
    });
  });

  it('does not rewrite a GitHub Actions workflow that only differs by CRLF line endings', async () => {
    await withTempProject(async (dir) => {
      await runCLI('setup', '--client', 'github-actions', '--project', dir);
      const workflowPath = join(dir, '.github', 'workflows', 'antd-cli.yml');
      const workflow = readFileSync(workflowPath, 'utf-8').replace(/\n/g, '\r\n');
      writeFileSync(workflowPath, workflow);

      const result = await runCLI('setup', '--client', 'github-actions', '--project', dir, '--format', 'json');

      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout).changed).toBe(false);
      expect(readFileSync(workflowPath, 'utf-8')).toBe(workflow);
    });
  });

  it('previews GitHub Actions workflow during dry run', async () => {
    await withTempProject(async (dir) => {
      const result = await runCLI('setup', '--client', 'github-actions', '--project', dir, '--dry-run', '--format', 'json');

      expect(result.exitCode).toBe(0);
      const data = JSON.parse(result.stdout);
      expect(data.changed).toBe(true);
      expect(data.config.workflow).toContain('npx -y @ant-design/cli doctor --format json');
      expect(existsSync(join(dir, '.github', 'workflows', 'antd-cli.yml'))).toBe(false);
    });
  });

  it('rejects MCP setup mode for GitHub Actions', async () => {
    await withTempProject(async (dir) => {
      const result = await runCLI('setup', '--client', 'github-actions', '--project', dir, '--mode', 'mcp', '--format', 'json');

      expect(result.exitCode).toBe(1);
      const error = JSON.parse(result.stderr);
      expect(error.message).toContain("GitHub Actions setup only supports '--mode ci'");
    });
  });

  it('rejects ci setup mode for agent clients', async () => {
    await withTempProject(async (dir) => {
      const result = await runCLI('setup', '--client', 'claude', '--project', dir, '--mode', 'ci', '--format', 'json');

      expect(result.exitCode).toBe(1);
      const error = JSON.parse(result.stderr);
      expect(error.message).toContain("'--mode ci' is only supported with --client github-actions");
    });
  });
});
