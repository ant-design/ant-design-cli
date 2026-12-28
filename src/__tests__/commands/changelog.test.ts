import { describe, it, expect } from 'vitest';
import { run, runCLI } from '../helper.js';
import { diffProps } from '../../commands/changelog.js';

describe('changelog', () => {
  it('compares the same qualified subcomponent across snapshots', async () => {
    const diff = JSON.parse(await run('changelog', '6.2.3', '6.3.7', 'Grid', '--format', 'json'));
    expect(diff.removed).toEqual([]);
    expect(diff.added).toContainEqual(expect.objectContaining({ name: 'Grid.Col.xxxl' }));
  });

  it('keeps separate additions with the same name on sibling components', async () => {
    const diff = JSON.parse(await run('changelog', '6.6.8', '6.7.4', 'Typography', '--format', 'json'));
    expect(diff.added.map((prop: { name: string }) => prop.name)).toEqual(expect.arrayContaining([
      'Typography.Text.shimmer', 'Typography.Title.shimmer', 'Typography.Paragraph.shimmer',
    ]));
  });

  it('does not guess a rename from an unrelated prop with the same type', () => {
    const result = diffProps(
      [
        { name: 'autoFocus', type: 'boolean', default: '-' },
        { name: 'value', type: 'string', default: '-' },
      ],
      [
        { name: 'disabled', type: 'boolean', default: '-' },
        { name: 'value', type: 'number', default: '-' },
      ],
    );

    expect(result).toEqual({
      added: [{ name: 'disabled', type: 'boolean' }],
      removed: [{ name: 'autoFocus', type: 'boolean' }],
      changed: [{ name: 'value', change: 'string → number' }],
    });
  });

  it('should show changelog', async () => {
    const out = await run('changelog', '5.21.0');
    expect(out).toContain('5.21.0');
    expect(out).toContain('Segmented');
  });

  it('should show changelog range', async () => {
    const out = await run('changelog', '5.20.0..5.22.0');
    expect(out).toContain('5.20.0');
    expect(out).toContain('5.21.0');
    expect(out).toContain('5.22.0');
  });

  it('should show changelog as JSON', async () => {
    const out = await run('changelog', '5.21.0', '--format', 'json');
    const data = JSON.parse(out);
    expect(Array.isArray(data)).toBe(true);
    expect(data[0].version).toBe('5.21.0');
  });

  it('localizes changelog descriptions without mutating the shared data or returning duplicate fields', async () => {
    const zh = JSON.parse(await run('changelog', '6.7.4', '--lang', 'zh', '--format', 'json'));
    expect(zh[0].changes).toContainEqual({
      component: 'List', type: 'performance', description: expect.stringContaining('优化 List'),
    });
    const en = await run('changelog', '6.7.4');
    expect(en).toContain('Improve List pagination');
    expect(en).not.toContain('🗑');
    expect(await run('changelog', '6.7.4', '--format', 'markdown', '--lang', 'zh')).toContain('性能优化');
  });

  it('limits the shared changelog to the pinned version even within a minor series', async () => {
    const { latest } = JSON.parse(await run('changelog', '--version', '6.7.1', '--format', 'json'));
    expect(latest[0].version).toBe('6.7.1');
  });

  it('should show latest changelog as JSON without version arg', async () => {
    const out = await run('changelog', '--format', 'json');
    const data = JSON.parse(out);
    expect(data).toHaveProperty('latest');
    expect(Array.isArray(data.latest)).toBe(true);
  });

  it('should handle changelog version not found', async () => {
    const result = await runCLI('changelog', '5.99.99');
    expect(result.exitCode).toBe(1);
  });

  it('should error when from > to', async () => {
    const result = await runCLI('changelog', '5.5.0', '5.1.0');
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('newer than');
  });

  it('should show API diff between versions', async () => {
    const out = await run('changelog', '5.0.0', '5.24.0', '--format', 'json');
    const data = JSON.parse(out);
    expect(data).toHaveProperty('from');
    expect(data).toHaveProperty('to');
  });

  it('should print human-readable API diff (non-json)', async () => {
    const out = await run('changelog', '5.0.0', '5.24.0');
    expect(out).toContain('API Diff:');
  });

  it('should error for unknown major version with no changelog data', async () => {
    // Version 999.x has no snapshot data — should use structured error path
    const result = await runCLI('changelog', '999.0.0');
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('No changelog data available');
  });

  it('should error for unknown major version with JSON format', async () => {
    const result = await runCLI('changelog', '999.0.0', '--format', 'json');
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    const err = JSON.parse(result.stderr);
    expect(err.code).toBe('VERSION_NOT_FOUND');
    expect(err.error).toBe(true);
  });

  it('should error in diff mode when v1 version has no data (older major)', async () => {
    const result = await runCLI('changelog', '0.0.1', '5.20.0', '--format', 'json');
    expect(result.exitCode).toBe(1);
    const err = JSON.parse(result.stderr);
    expect(err.code).toBe('VERSION_NOT_FOUND');
  });

  it('should error in diff mode when v2 version has no data (newer major)', async () => {
    const result = await runCLI('changelog', '5.20.0', '999.0.0', '--format', 'json');
    expect(result.exitCode).toBe(1);
    const err = JSON.parse(result.stderr);
    expect(err.code).toBe('VERSION_NOT_FOUND');
  });

  it('should error in diff mode when component is not in either version', async () => {
    const result = await runCLI('changelog', '5.0.0', '5.20.0', 'NonExistent', '--format', 'json');
    expect(result.exitCode).toBe(1);
    const err = JSON.parse(result.stderr);
    expect(err.code).toBe('COMPONENT_NOT_FOUND');
  });

  it('should print "No API differences" when comparing the same version', async () => {
    const out = await run('changelog', '5.20.0', '5.20.0');
    expect(out).toContain('No API differences');
  });

  it('should diff a component removed between major versions', async () => {
    // BackTop existed in v4 but was removed in v5
    const out = await run('changelog', '4.24.0', '5.24.0', 'BackTop', '--format', 'json');
    const data = JSON.parse(out);
    expect(data.component).toBe('BackTop');
    expect(data.removed.length).toBeGreaterThan(0);
  });

  it('should diff a component added between major versions', async () => {
    // FloatButton was added in v5
    const out = await run('changelog', '4.24.0', '5.24.0', 'FloatButton', '--format', 'json');
    const data = JSON.parse(out);
    expect(data.component).toBe('FloatButton');
    expect(data.added.length).toBeGreaterThan(0);
  });

  it('should show "No API differences" in Chinese with --lang zh', async () => {
    const out = await run('changelog', '5.20.0', '5.20.0', '--lang', 'zh');
    expect(out).toContain('没有 API 差异');
  });

  it('should show API Diff label in Chinese with --lang zh', async () => {
    const out = await run('changelog', '5.0.0', '5.24.0', '--lang', 'zh');
    expect(out).toContain('API 差异');
  });

  it('should show changelog entries as markdown', async () => {
    const out = await run('changelog', '5.21.0', '--format', 'markdown');
    expect(out).toContain('### 5.21.0');
    expect(out).toMatch(/\[\*\*feature\*\*\]|\[\*\*fix\*\*\]/);
  });

  it('should show changelog entries as markdown in Chinese', async () => {
    const out = await run('changelog', '5.21.0', '--format', 'markdown', '--lang', 'zh');
    expect(out).toContain('### 5.21.0');
    expect(out).toMatch(/\[\*\*新增\*\*\]|\[\*\*修复\*\*\]/);
  });

  it('should show API diff with removed props as markdown', async () => {
    // BackTop removed in v5 → exercises the markdown "Removed" table branch
    const out = await run('changelog', '4.24.0', '5.24.0', 'BackTop', '--format', 'markdown');
    expect(out).toContain('## API Diff:');
    expect(out).toContain('### BackTop');
    expect(out).toContain('| Prop |');
  });

  it('should show API diff as markdown in Chinese', async () => {
    const out = await run('changelog', '4.24.0', '5.24.0', 'BackTop', '--format', 'markdown', '--lang', 'zh');
    expect(out).toContain('API 差异');
    expect(out).toContain('| 属性 |');
    expect(out).toContain('**移除:**');
  });

  it('should show API diff with changed and added props as markdown', async () => {
    const out = await run('changelog', '5.0.0', '5.24.0', 'Button', '--format', 'markdown');
    expect(out).toContain('**Added:**');
    expect(out).toContain('**Changed:**');
    expect(out).toContain('| Prop | Change |');
  });

  it('should show API diff with changed and added props as markdown in Chinese', async () => {
    const out = await run('changelog', '5.0.0', '5.24.0', 'Button', '--format', 'markdown', '--lang', 'zh');
    expect(out).toContain('**新增:**');
    expect(out).toContain('**变更:**');
    expect(out).toContain('| 属性 | 变更 |');
  });

  it('should show "No API differences" as markdown when versions match', async () => {
    const out = await run('changelog', '5.20.0', '5.20.0', '--format', 'markdown');
    expect(out).toContain('No API differences found');
  });

  it('should show "No API differences" as markdown in Chinese', async () => {
    const out = await run('changelog', '5.20.0', '5.20.0', '--format', 'markdown', '--lang', 'zh');
    expect(out).toContain('没有 API 差异');
  });

});
