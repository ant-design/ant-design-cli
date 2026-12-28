import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { run, runCLI } from '../helper.js';

let FIXTURE_DIR: string;

beforeEach(() => {
  FIXTURE_DIR = mkdtempSync(join(tmpdir(), 'antd-cli-migrate-'));
  writeFileSync(join(FIXTURE_DIR, 'App.tsx'), `
import { Button, Select, Form } from 'antd';
const App = () => (
  <Form>
    <Select dropdownClassName="old" />
    <Button type="primary">OK</Button>
  </Form>
);
`);
  writeFileSync(join(FIXTURE_DIR, 'Other.tsx'), `
import { Input } from 'antd';
const Other = () => <Input />;
`);
});

afterEach(() => {
  rmSync(FIXTURE_DIR, { recursive: true, force: true });
});

describe('migrate', () => {
  it('should show migration guide', async () => {
    const out = await run('migrate', '4', '5');
    expect(out).toContain('Migration Guide');
    expect(out).toContain('Select');
    expect(out).toContain('popupClassName');
  });

  it('should show migration guide in Chinese with --lang zh', async () => {
    const out = await run('migrate', '4', '5', '--lang', 'zh');
    expect(out).toContain('迁移指南');
    expect(out).toContain('合计');
  });

  it('should show migration guide as JSON', async () => {
    const out = await run('migrate', '4', '5', '--format', 'json');
    const data = JSON.parse(out);
    expect(data.from).toBe('4');
    expect(data.to).toBe('5');
    expect(data.steps.length).toBeGreaterThan(0);
  });

  it('should show migrate --apply as agent prompt', async () => {
    const out = await run('migrate', '4', '5', '--apply', FIXTURE_DIR);
    expect(out).toContain('Auto-Migration Prompt');
    expect(out).toContain(FIXTURE_DIR);
    expect(out).toContain('Auto-fixable Changes');
    expect(out).toContain('Manual Changes');
  });

  it('should show migrate --apply as JSON', async () => {
    const out = await run('migrate', '4', '5', '--apply', FIXTURE_DIR, '--format', 'json');
    const data = JSON.parse(out);
    expect(data.from).toBe('4');
    expect(data.to).toBe('5');
    expect(data.targetDir).toBe(FIXTURE_DIR);
    expect(data.autoFixSteps.length).toBeGreaterThan(0);
    expect(data.manualSteps.length).toBeGreaterThan(0);
  });

  it('should show migrate --component filter', async () => {
    const out = await run('migrate', '4', '5', '--component', 'Select');
    expect(out).toContain('Select');
    expect(out).toContain('popupClassName');
    expect(out).not.toContain('BackTop');
  });

  it('should show migrate as markdown', async () => {
    const out = await run('migrate', '4', '5', '--format', 'markdown');
    expect(out).toContain('# Migration Guide');
    expect(out).toContain('## ');
    expect(out).toContain('```tsx');
  });

  it('should show migrate v5 to v6', async () => {
    const out = await run('migrate', '5', '6');
    expect(out).toContain('Button');
    expect(out).toContain('variant');
  });

  it('should not report supported Button props as removed in v6', async () => {
    const info = JSON.parse(await run('info', 'Button', '--version', '6', '--detail', '--format', 'json'));
    for (const propName of ['danger', 'ghost']) {
      const prop = info.props.find((item: any) => item.name === propName);
      expect(prop, `${propName} should remain in the v6 Button metadata`).toBeDefined();
      expect(prop.deprecated, `${propName} should not be deprecated`).toBeFalsy();
    }

    const migration = JSON.parse(
      await run('migrate', '5', '6', '--component', 'Button', '--format', 'json'),
    );
    const invalidSteps = migration.steps.filter(
      (step: any) => {
        const guidance = `${step.description ?? ''} ${step.migrationGuide ?? ''}`;
        return /\b(?:danger|ghost)\b/i.test(guidance)
          && (step.breaking || /\b(?:removed|unsupported|no longer supported)\b/i.test(guidance));
      },
    );
    expect(invalidSteps).toEqual([]);
  });

  it('should handle invalid migration path', async () => {
    const result = await runCLI('migrate', '3', '6');
    expect(result.exitCode).toBe(1);
  });

  it('should show v5 to v6 migration with many steps', async () => {
    const out = await run('migrate', '5', '6', '--format', 'json');
    const data = JSON.parse(out);
    expect(data.steps.length).toBeGreaterThan(10);
    const breaking = data.steps.filter((s: any) => s.breaking);
    const nonBreaking = data.steps.filter((s: any) => !s.breaking);
    expect(breaking.length).toBeGreaterThan(0);
    expect(nonBreaking.length).toBeGreaterThan(0);
  });

  it('should show v4 to v5 migration with 30+ steps', async () => {
    const out = await run('migrate', '4', '5', '--format', 'json');
    const data = JSON.parse(out);
    expect(data.steps.length).toBeGreaterThanOrEqual(30);
  });

  it('should error when --component filters out everything', async () => {
    const result = await runCLI('migrate', '4', '5', '--component', 'NonExistentComponent', '--format', 'json');
    expect(result.exitCode).toBe(1);
    const err = JSON.parse(result.stderr);
    expect(err.code).toBe('COMPONENT_NOT_FOUND');
  });

  describe('--apply with antd components', () => {
    it('targets old props on direct and aliased subcomponents only', async () => {
      writeFileSync(join(FIXTURE_DIR, 'Group.tsx'), "import { Avatar } from 'antd'; export default <Avatar.Group maxCount={3} />;");
      writeFileSync(join(FIXTURE_DIR, 'Alias.tsx'), `import { Avatar as A } from 'antd';
export default <><A.Group onClick={() => {}} maxStyle={{}} /><A.Group maxCount={2} /></>;`);
      writeFileSync(join(FIXTURE_DIR, 'Parent.tsx'), `
import { Avatar } from 'antd';
const Local = (Avatar) => <Avatar.Group maxCount={2} />;
export default <><Avatar maxCount={2} /><Avatar.Group max={{ count: 3 }} title="maxCount" data-maxCount="3" /></>;`);
      const out = await run('migrate', '5', '6', '--apply', FIXTURE_DIR, '--component', 'Avatar.Group', '--format', 'json');
      const { manualSteps } = JSON.parse(out);
      expect(manualSteps).toHaveLength(1);
      expect(manualSteps[0].affectedFiles.map((file: string) => basename(file)).sort()).toEqual(['Alias.tsx', 'Group.tsx']);
    });

    it('checks label ids and keeps group guidance for v3 users', async () => {
      writeFileSync(join(FIXTURE_DIR, 'Legacy.tsx'), `import { Form as F, Button, Input } from 'antd';
export default <><F.Item id="name" /><Button.Group /><Input.Group /></>;`);
      writeFileSync(join(FIXTURE_DIR, 'Current.tsx'), `import { Form } from 'antd';
export default <Form.Item htmlFor="name" data-id="name" />;`);
      const { manualSteps } = JSON.parse(await run('migrate', '3', '4', '--apply', FIXTURE_DIR, '--format', 'json'));
      const item = manualSteps.find((step: any) => step.component === 'Form.Item');
      expect(item.description).toContain('htmlFor');
      expect(item.affectedFiles).toEqual([expect.stringContaining('Legacy.tsx')]);
      for (const component of ['Button.Group', 'Input.Group']) {
        const group = manualSteps.find((step: any) => step.component === component);
        expect(group.migrationGuide).toContain('Space.Compact');
        expect(group.migrationGuide).not.toContain('removed');
      }
    });

    it('matches subpath components and standalone global imports without targeting unrelated JSX', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'antd-cli-migration-imports-'));
      try {
        writeFileSync(join(dir, 'modal.tsx'), "import Modal from 'antd/es/modal'; export default <Modal visible />;");
        writeFileSync(join(dir, 'other.tsx'), "import Modal from 'elsewhere'; export default <Modal visible />;");
        writeFileSync(join(dir, 'style.ts'), "import 'antd/dist/antd.css';");
        writeFileSync(join(dir, 'dates.ts'), "import moment from 'moment';\n// import 'antd/dist/antd.css';");
        const data = JSON.parse(await run('migrate', '4', '5', '--apply', dir, '--format', 'json'));
        const modal = data.autoFixSteps.find((step: any) => step.component === 'Modal');
        const style = data.autoFixSteps.find((step: any) => step.description.includes('antd/dist/antd.css'));
        const moment = data.autoFixSteps.find((step: any) => step.description.includes('Moment.js'));
        expect(modal.affectedFiles).toEqual([expect.stringContaining('modal.tsx')]);
        expect(style.affectedFiles).toEqual([expect.stringContaining('style.ts')]);
        expect(moment.affectedFiles).toEqual([]);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('should filter steps to only used components', async () => {
      const out = await run('migrate', '5', '6', '--apply', FIXTURE_DIR);
      expect(out).toContain('Detected antd components:');
      expect(out).toContain('Button');
      expect(out).toContain('Select');
      expect(out).toContain('Form');
      // DatePicker is not imported, should not appear as a step
      expect(out).not.toContain('DatePicker:');
      expect(out).not.toContain('Drawer:');
    });

    it('should list affected files for pattern-matched steps', async () => {
      const out = await run('migrate', '5', '6', '--apply', FIXTURE_DIR);
      // Button type="primary" pattern should match App.tsx
      expect(out).toContain('App.tsx');
      expect(out).toContain('Affected files:');
    });

    it('should list component files as fallback when no pattern match', async () => {
      const out = await run('migrate', '5', '6', '--apply', FIXTURE_DIR);
      expect(out).toContain('Files using this component:');
    });

    it('should include scan results in JSON format', async () => {
      const out = await run('migrate', '5', '6', '--apply', FIXTURE_DIR, '--format', 'json');
      const data = JSON.parse(out);
      expect(data.scan.fileCount).toBe(2);
      expect(data.scan.components).toHaveProperty('Button');
      expect(data.scan.components).toHaveProperty('Select');
      expect(data.scan.components).not.toHaveProperty('DatePicker');
    });

    it('should include affectedFiles in JSON steps', async () => {
      const out = await run('migrate', '5', '6', '--apply', FIXTURE_DIR, '--format', 'json');
      const data = JSON.parse(out);
      const buttonStep = data.autoFixSteps.find((s: any) => s.component === 'Button');
      expect(buttonStep).toBeDefined();
      expect(buttonStep.affectedFiles.length).toBeGreaterThan(0);
      expect(buttonStep.affectedFiles.some((f: string) => f.includes('App.tsx'))).toBe(true);
    });

    it('should work with --component filter combined with --apply', async () => {
      const out = await run('migrate', '5', '6', '--apply', FIXTURE_DIR, '--component', 'Button');
      expect(out).toContain('Button');
      expect(out).not.toContain('Select:');
      expect(out).not.toContain('Form:');
      // Global steps should still be excluded when --component is used
      expect(out).not.toContain('Global:');
    });
  });
});
