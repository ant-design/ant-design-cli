import { describe, it, expect } from 'vitest';
import { run, runCLI } from '../helper.js';

describe('demo', () => {
  it('loads embedded TSX demos for v4', async () => {
    const out = await run('demo', 'Button', 'basic', '--version', '4.24.16', '--format', 'json');
    expect(JSON.parse(out).code).toContain('<Button');
  });

  it('preserves the localized multi-paragraph usage warning', async () => {
    const out = await run('demo', 'Cascader', 'lazy', '--lang', 'zh', '--format', 'json');
    expect(JSON.parse(out).description).toContain('无法一起使用');
    const table = await run('demo', 'Cascader', '--format', 'markdown');
    expect(table).toMatch(/\| lazy \| .*<br>.*showSearch.*\|/);
  });

  it('should list demos', async () => {
    const out = await run('demo', 'Button');
    expect(out).toContain('basic');
    expect(out).toContain('Syntactic sugar');
  });

  it('should get specific demo code', async () => {
    const out = await run('demo', 'Button', 'basic');
    expect(out).toContain('import');
    expect(out).toContain('Button');
  });

  it('should show demo as JSON', async () => {
    const out = await run('demo', 'Button', 'basic', '--format', 'json');
    const data = JSON.parse(out);
    expect(data.component).toBe('Button');
    expect(data.demo).toBe('basic');
    expect(data.code).toContain('import');
  });

  it('should handle demo not found', async () => {
    const result = await runCLI('demo', 'Button', 'nonexistent');
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('not found');
  });

  it('should show demo list in Chinese with --lang zh', async () => {
    const out = await run('demo', 'Button', '--lang', 'zh');
    expect(out).toContain('示例：');
    expect(out).toContain('语法糖');
  });

  it('should list demos as a markdown table', async () => {
    const out = await run('demo', 'Button', '--format', 'markdown');
    expect(out).toContain('## Button');
    expect(out).toContain('| Name | Title | Description |');
    expect(out).toContain('basic');
  });

  it('should list demos as a markdown table in Chinese', async () => {
    const out = await run('demo', 'Button', '--format', 'markdown', '--lang', 'zh');
    expect(out).toContain('| 名称 | 标题 | 描述 |');
  });

  it('should show a single demo as markdown code block', async () => {
    const out = await run('demo', 'Button', 'basic', '--format', 'markdown');
    expect(out).toContain('## Button / ');
    expect(out).toContain('```tsx');
    expect(out).toContain('import');
  });
});
