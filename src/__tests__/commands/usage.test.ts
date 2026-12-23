import { describe, it, expect } from 'vitest';
import { run, runCLI } from '../helper.js';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

describe('usage', () => {
  it('should scan usage in current directory', { timeout: 30000 }, async () => {
    const out = await run('usage', '--format', 'json');
    const data = JSON.parse(out);
    expect(data).toHaveProperty('components');
  });

  it('should display text output when components are found', async () => {
    const tmpDir = join(__dirname, '__tmp_usage_text__');
    const fixture = join(tmpDir, 'test.tsx');
    try {
      mkdirSync(tmpDir, { recursive: true });
      writeFileSync(fixture, `import { Button, Form } from 'antd';\nconst App = () => <Form><Form.Item><Button>Test</Button></Form.Item></Form>;`);
      const out = await run('usage', tmpDir);
      expect(out).toContain('Scanned');
      expect(out).toContain('Button');
      expect(out).toContain('Form');
      expect(out).toContain('Total:');
      expect(out).toContain('Form.Item');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should count default imports from antd component subpaths', async () => {
    const tmpDir = join(__dirname, '__tmp_usage_subpath__');
    const fixture = join(tmpDir, 'test.tsx');
    try {
      mkdirSync(tmpDir, { recursive: true });
      writeFileSync(fixture, `import Button from 'antd/es/button';\nimport DatePicker from 'antd/lib/date-picker';\nimport Row from 'antd/es/grid/row';\nimport Col from 'antd/es/grid/col';\nimport InternalThing from 'antd/es/_util/thing';\nconst App = () => <><Button>Test</Button><DatePicker /><Row><Col /></Row></>;`);
      const out = await run('usage', tmpDir, '--format', 'json');
      const data = JSON.parse(out);
      const components = data.components.map((c: { name: string }) => c.name);
      expect(components).toContain('Button');
      expect(components).toContain('DatePicker');
      expect(components).toContain('Row');
      expect(components).toContain('Col');
      expect(components).not.toContain('Grid');
      expect(components).not.toContain('InternalThing');
      expect(data.summary.totalImports).toBe(4);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('counts aliased subcomponents by canonical name and ignores unrelated imports', async () => {
    const dir = join(__dirname, '__tmp_usage_alias__');
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'app.tsx'), `import { Form as AForm, Pagination } from 'antd';
import Tooltip from 'antd/es/tooltip';
import Form from './other';
import T from 'antd/es/table';
const child = (AForm) => <AForm.Item />;
export default <><AForm.Item /><Form.Item /><Form.Item /><T.Column /><Pagination /><Tooltip /></>;`);
      const { components } = JSON.parse(await run('usage', dir, '--format', 'json'));
      expect(components.map((c: any) => c.name)).toEqual(expect.arrayContaining(['Pagination', 'Tooltip']));
      expect(components.find((c: any) => c.name === 'Form').subComponents).toEqual({ 'Form.Item': 1 });
      expect(components.find((c: any) => c.name === 'Table').subComponents).toEqual({ 'Table.Column': 1 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('should show message when no antd imports found', async () => {
    const tmpDir = join(__dirname, '__tmp_usage_empty__');
    const fixture = join(tmpDir, 'test.tsx');
    try {
      mkdirSync(tmpDir, { recursive: true });
      writeFileSync(fixture, `const App = () => <div>No antd here</div>;`);
      const out = await run('usage', tmpDir);
      expect(out).toContain('No antd imports found');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should display non-components section when present', async () => {
    const tmpDir = join(__dirname, '__tmp_usage_noncomp__');
    const fixture = join(tmpDir, 'test.tsx');
    try {
      mkdirSync(tmpDir, { recursive: true });
      writeFileSync(fixture, `import { Button, theme } from 'antd';\nconst { useToken } = theme;\nconst App = () => <Button>Test</Button>;`);
      const out = await run('usage', tmpDir);
      expect(out).toContain('Non-component antd exports');
      expect(out).toContain('theme');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should filter results to a specific component', async () => {
    const tmpDir = join(__dirname, '__tmp_usage_filter__');
    const fixture = join(tmpDir, 'test.tsx');
    try {
      mkdirSync(tmpDir, { recursive: true });
      writeFileSync(fixture, `import { Button, Input } from 'antd';\nconst App = () => <><Button>Test</Button><Input /></>;`);
      const out = await run('usage', tmpDir, '--filter', 'Button', '--format', 'json');
      const data = JSON.parse(out);
      expect(data.components).toHaveLength(1);
      expect(data.components[0].name).toBe('Button');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should skip type-only antd imports', async () => {
    const tmpDir = join(__dirname, '__tmp_usage_type__');
    const fixture = join(tmpDir, 'test.tsx');
    try {
      mkdirSync(tmpDir, { recursive: true });
      writeFileSync(fixture, `import type { ButtonProps } from 'antd';\nimport { type FormProps, Button } from 'antd';\nconst x: ButtonProps = {};\nconst y: FormProps = {};\nconst App = () => <Button>x</Button>;\nvoid x; void y;`);
      const out = await run('usage', tmpDir, '--format', 'json');
      const data = JSON.parse(out);
      // type-only imports are excluded from the import count; only Button (value import) shows
      const button = data.components.find((c: { name: string }) => c.name === 'Button');
      expect(button).toBeDefined();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should scan JSX in .js files', async () => {
    const tmpDir = join(__dirname, '__tmp_usage_jsx_in_js__');
    const fixture = join(tmpDir, 'component.js');
    try {
      mkdirSync(tmpDir, { recursive: true });
      writeFileSync(
        fixture,
        `import { Button } from 'antd';\nexport const App = () => <Button>Test</Button>;`,
      );
      const out = await run('usage', tmpDir, '--format', 'json');
      const data = JSON.parse(out);

      expect(data.components).toEqual([
        expect.objectContaining({ name: 'Button', imports: 1 }),
      ]);
      expect(data.summary.totalImports).toBe(1);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should skip files with parse errors', async () => {
    const tmpDir = join(__dirname, '__tmp_usage_broken__');
    const fixture = join(tmpDir, 'test.tsx');
    try {
      mkdirSync(tmpDir, { recursive: true });
      writeFileSync(fixture, `import { Button } from 'antd';\nconst App = () => { broken( <Button };`);
      const out = await run('usage', tmpDir, '--format', 'json');
      const data = JSON.parse(out);
      // Parser error → file is skipped, components empty
      expect(data.components).toEqual([]);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should display markdown table when components are found', async () => {
    const tmpDir = join(__dirname, '__tmp_usage_md__');
    const fixture = join(tmpDir, 'test.tsx');
    try {
      mkdirSync(tmpDir, { recursive: true });
      writeFileSync(fixture, `import { Button, Form } from 'antd';\nconst App = () => <Form><Form.Item><Button>Test</Button></Form.Item></Form>;`);
      const out = await run('usage', tmpDir, '--format', 'markdown');
      expect(out).toContain('## antd Usage');
      expect(out).toContain('### Components');
      expect(out).toContain('| Component | Imports | Files |');
      expect(out).toContain('Button');
      expect(out).toContain('Form');
      expect(out).toContain('**Total:**');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should show "No antd imports" as markdown when none found', async () => {
    const tmpDir = join(__dirname, '__tmp_usage_md_empty__');
    const fixture = join(tmpDir, 'test.tsx');
    try {
      mkdirSync(tmpDir, { recursive: true });
      writeFileSync(fixture, `const App = () => <div>No antd here</div>;`);
      const out = await run('usage', tmpDir, '--format', 'markdown');
      expect(out).toContain('No antd imports found');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should display non-component exports section as markdown', async () => {
    const tmpDir = join(__dirname, '__tmp_usage_md_noncomp__');
    const fixture = join(tmpDir, 'test.tsx');
    try {
      mkdirSync(tmpDir, { recursive: true });
      writeFileSync(fixture, `import { Button, theme } from 'antd';\nconst { useToken } = theme;\nconst App = () => <Button>Test</Button>;`);
      const out = await run('usage', tmpDir, '--format', 'markdown');
      expect(out).toContain('### Non-component exports');
      expect(out).toContain('theme');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should display markdown table in Chinese with --lang zh', async () => {
    const tmpDir = join(__dirname, '__tmp_usage_md_zh__');
    const fixture = join(tmpDir, 'test.tsx');
    try {
      mkdirSync(tmpDir, { recursive: true });
      writeFileSync(fixture, `import { Button } from 'antd';\nconst App = () => <Button>Test</Button>;`);
      const out = await run('usage', tmpDir, '--format', 'markdown', '--lang', 'zh');
      expect(out).toContain('### 组件');
      expect(out).toContain('| 组件 | 导入次数 | 文件数 |');
      expect(out).toContain('**合计：**');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should display non-component exports in Chinese markdown', async () => {
    const tmpDir = join(__dirname, '__tmp_usage_md_zh_nc__');
    const fixture = join(tmpDir, 'test.tsx');
    try {
      mkdirSync(tmpDir, { recursive: true });
      writeFileSync(fixture, `import { Button, theme } from 'antd';\nconst { useToken } = theme;\nconst App = () => <Button>Test</Button>;`);
      const out = await run('usage', tmpDir, '--format', 'markdown', '--lang', 'zh');
      expect(out).toContain('### 非组件导出');
      expect(out).toContain('| 导出 | 导入次数 | 文件数 |');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
