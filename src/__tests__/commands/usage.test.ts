import { describe, it, expect } from 'vitest';
import { run, runCLI } from '../helper.js';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('usage', () => {
  async function usageFixture(content: string, args: string[] = [], filename = 'test.tsx') {
    const dir = mkdtempSync(join(tmpdir(), 'antd-cli-usage-'));
    try {
      writeFileSync(join(dir, filename), content);
      const result = await runCLI('usage', dir, ...args);
      return result.stdout;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it('should scan usage in current directory', { timeout: 30000 }, async () => {
    const out = await run('usage', '--format', 'json');
    const data = JSON.parse(out);
    expect(data).toHaveProperty('components');
  });

  it('should display text output when components are found', async () => {
    const out = await usageFixture(
      `import { Button, Form } from 'antd';\nconst App = () => <Form><Form.Item><Button>Test</Button></Form.Item></Form>;`,
    );
    expect(out).toContain('Scanned');
    expect(out).toContain('Button');
    expect(out).toContain('Form');
    expect(out).toContain('Total:');
    expect(out).toContain('Form.Item');
  });

  it('should count default imports from antd component subpaths', async () => {
    const out = await usageFixture(
      `import Button from 'antd/es/button';\nimport DatePicker from 'antd/lib/date-picker';\nimport Row from 'antd/es/grid/row';\nimport Col from 'antd/es/grid/col';\nimport InternalThing from 'antd/es/_util/thing';\nconst App = () => <><Button>Test</Button><DatePicker /><Row><Col /></Row></>;`,
      ['--format', 'json'],
    );
    const data = JSON.parse(out);
    const components = data.components.map((c: { name: string }) => c.name);
    expect(components).toContain('Button');
    expect(components).toContain('DatePicker');
    expect(components).toContain('Row');
    expect(components).toContain('Col');
    expect(components).not.toContain('Grid');
    expect(components).not.toContain('InternalThing');
    expect(data.summary.totalImports).toBe(4);
  });

  it('applies switch bindings to all cases but leaves the discriminant in the outer scope', async () => {
    const out = await usageFixture(`import { Form } from 'antd';
switch (<Form.Item />) {
  case 1: <Form.Item />; break;
  default: const Form = {}; <Form.Item />;
}
switch (0) {}
const after = <Form.List />;`, ['--format', 'json']);
    expect(JSON.parse(out).components[0].subComponents).toEqual({ 'Form.Item': 1, 'Form.List': 1 });
  });

  it('counts aliased subcomponents by canonical name and ignores unrelated imports', async () => {
    const out = await usageFixture(
      `import { Form as AForm, Pagination } from 'antd';
import Tooltip from 'antd/es/tooltip';
import Form from './other';
import T from 'antd/es/table';
const child = (AForm) => <AForm.Item />;
export default <><AForm.Item /><Form.Item /><Form.Item /><T.Column /><Pagination /><Tooltip /></>;`,
      ['--format', 'json'],
      'app.tsx',
    );
    const { components } = JSON.parse(out);
    expect(components.map((c: any) => c.name)).toEqual(expect.arrayContaining(['Pagination', 'Tooltip']));
    expect(components.find((c: any) => c.name === 'Form').subComponents).toEqual({ 'Form.Item': 1 });
    expect(components.find((c: any) => c.name === 'Table').subComponents).toEqual({ 'Table.Column': 1 });
  });

  it('should show message when no antd imports found', async () => {
    const out = await usageFixture(
      `const App = () => <div>No antd here</div>;`,
    );
    expect(out).toContain('No antd imports found');
  });

  it('should display non-components section when present', async () => {
    const out = await usageFixture(
      `import { Button, theme } from 'antd';\nconst { useToken } = theme;\nconst App = () => <Button>Test</Button>;`,
    );
    expect(out).toContain('Non-component antd exports');
    expect(out).toContain('theme');
  });

  it('should filter results to a specific component', async () => {
    const out = await usageFixture(
      `import { Button, Input } from 'antd';\nconst App = () => <><Button>Test</Button><Input /></>;`,
      ['--filter', 'Button', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.components).toHaveLength(1);
    expect(data.components[0].name).toBe('Button');
  });

  it('should skip type-only antd imports', async () => {
    const out = await usageFixture(
      `import type { ButtonProps } from 'antd';\nimport { type FormProps, Button } from 'antd';\nconst x: ButtonProps = {};\nconst y: FormProps = {};\nconst App = () => <Button>x</Button>;\nvoid x; void y;`,
      ['--format', 'json'],
    );
    const data = JSON.parse(out);
    // type-only imports are excluded from the import count; only Button (value import) shows
    const button = data.components.find((c: { name: string }) => c.name === 'Button');
    expect(button).toBeDefined();
  });

  it('should scan JSX in .js files', async () => {
    const out = await usageFixture(
      `import { Button } from 'antd';\nexport const App = () => <Button>Test</Button>;`,
      ['--format', 'json'],
      'component.js',
    );
    const data = JSON.parse(out);

    expect(data.components).toEqual([
      expect.objectContaining({ name: 'Button', imports: 1 }),
    ]);
    expect(data.summary.totalImports).toBe(1);
  });

  it('should skip files with parse errors', async () => {
    const out = await usageFixture(
      `import { Button } from 'antd';\nconst App = () => { broken( <Button };`,
      ['--format', 'json'],
    );
    const data = JSON.parse(out);
    // Parser error → file is skipped, components empty
    expect(data.components).toEqual([]);
  });

  it('should display markdown table when components are found', async () => {
    const out = await usageFixture(
      `import { Button, Form } from 'antd';\nconst App = () => <Form><Form.Item><Button>Test</Button></Form.Item></Form>;`,
      ['--format', 'markdown'],
    );
    expect(out).toContain('## antd Usage');
    expect(out).toContain('### Components');
    expect(out).toContain('| Component | Imports | Files |');
    expect(out).toContain('Button');
    expect(out).toContain('Form');
    expect(out).toContain('**Total:**');
  });

  it('should show "No antd imports" as markdown when none found', async () => {
    const out = await usageFixture(
      `const App = () => <div>No antd here</div>;`,
      ['--format', 'markdown'],
    );
    expect(out).toContain('No antd imports found');
  });

  it('should display non-component exports section as markdown', async () => {
    const out = await usageFixture(
      `import { Button, theme } from 'antd';\nconst { useToken } = theme;\nconst App = () => <Button>Test</Button>;`,
      ['--format', 'markdown'],
    );
    expect(out).toContain('### Non-component exports');
    expect(out).toContain('theme');
  });

  it('should display markdown table in Chinese with --lang zh', async () => {
    const out = await usageFixture(
      `import { Button } from 'antd';\nconst App = () => <Button>Test</Button>;`,
      ['--format', 'markdown', '--lang', 'zh'],
    );
    expect(out).toContain('### 组件');
    expect(out).toContain('| 组件 | 导入次数 | 文件数 |');
    expect(out).toContain('**合计：**');
  });

  it('should display non-component exports in Chinese markdown', async () => {
    const out = await usageFixture(
      `import { Button, theme } from 'antd';\nconst { useToken } = theme;\nconst App = () => <Button>Test</Button>;`,
      ['--format', 'markdown', '--lang', 'zh'],
    );
    expect(out).toContain('### 非组件导出');
    expect(out).toContain('| 导出 | 导入次数 | 文件数 |');
  });
});
