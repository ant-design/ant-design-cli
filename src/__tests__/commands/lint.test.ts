import { describe, it, expect } from 'vitest';
import { chmodSync, writeFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { getDeprecatedComponents, realpathOrResolve, type LintIssue } from '../../commands/lint.js';
import { run, runCLI } from '../helper.js';

describe('lint', () => {
  it('should lint current directory', { timeout: 30000 }, async () => {
    const out = await run('lint', '--format', 'json');
    const data = JSON.parse(out);
    expect(data).toHaveProperty('issues');
  });

  /** Create a temp fixture, run lint, and clean up. */
  async function lintFixture(
    name: string,
    content: string,
    extraArgs: string[] = [],
    version = '6.3.1',
    extension = 'tsx',
  ): Promise<string> {
    const tmpDir = mkdtempSync(join(tmpdir(), `antd-cli-lint-${name}-`));
    const fixture = join(tmpDir, `${name}.${extension}`);
    try {
      writeFileSync(fixture, content);
      const result = await runCLI('lint', fixture, '--version', version, ...extraArgs);
      return result.stdout;
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  function lintTempDir(prefix = 'antd-lint-'): string {
    return mkdtempSync(join(realpathSync(tmpdir()), prefix));
  }

  function commitFixture(dir: string) {
    execFileSync('git', ['add', '.'], { cwd: dir });
    execFileSync('git', [
      '-c', 'user.email=test@example.com', '-c', 'user.name=Test User',
      '-c', 'core.hooksPath=.git/hooks', 'commit', '--no-gpg-sign', '-qm', 'initial',
    ], { cwd: dir });
  }

  function gitFixture(name: string, fixtureDir?: string): string {
    const dir = fixtureDir ?? lintTempDir(`antd-lint-git-${name}-`);
    try {
      mkdirSync(dir, { recursive: true });
      execFileSync('git', ['init', '--template='], { cwd: dir, stdio: 'ignore' });
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { antd: '6.3.1' } }));
      return dir;
    } catch (error) {
      rmSync(dir, { recursive: true, force: true });
      throw error;
    }
  }

  it('checks a deprecated prop only on its owning subcomponent', async () => {
    const output = await lintFixture('group', `import { Avatar as A } from 'antd';
      export default <><A.Group maxCount={3} /><A maxCount={3} /></>;`, ['--only', 'deprecated', '--format', 'json']);
    const { issues } = JSON.parse(output);
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain('Avatar.Group `maxCount` is deprecated');
  });

  it('warns on dateRender in both pickers starting with antd 5.4.0', async () => {
    const code = `import { DatePicker as Picker } from 'antd';
      export default <><Picker dateRender={render} /><Picker.RangePicker dateRender={render} /><Picker cellRender={render} /></>;`;
    const lint = async (version: string) =>
      JSON.parse(await lintFixture('date-render', code, ['--only', 'deprecated', '--format', 'json'], version)).issues;
    expect(await lint('5.3.3')).toEqual([]);
    expect(await lint('5.4.0-beta.1')).toEqual([]);
    expect(await lint('5.4.0')).toMatchObject([
      { message: expect.stringMatching(/^DatePicker `dateRender` is deprecated \(since 5\.4\.0\).*cellRender/) },
      { message: expect.stringMatching(/^DatePicker\.RangePicker `dateRender` is deprecated \(since 5\.4\.0\).*cellRender/) },
    ]);
  });

  it('lint deprecated message includes replacement hint from description', async () => {
    const out = await lintFixture('card', `import { Card } from 'antd';\nconst App = () => <Card bordered={false}>x</Card>;\n`);
    expect(out).toMatch(/bordered.*deprecated/i);
    expect(out).toMatch(/variant/i);
  });

  it('lint deprecated prop should not flag same prop name on unrelated components', async () => {
    const out = await lintFixture(
      'button',
      `import { Button, Divider } from 'antd';\nconst App = () => <Button type="primary">Click</Button>;\n`,
      ['--format', 'json'],
    );
    const data = JSON.parse(out);
    const dividerTypeIssues = data.issues.filter(
      (i: LintIssue) => i.rule === 'deprecated' && i.message.includes('Divider') && i.message.includes('type'),
    );
    expect(dividerTypeIssues).toHaveLength(0);
  });

  it('lint deprecated prop should still flag when used on the correct component', async () => {
    const out = await lintFixture(
      'divider',
      `import { Divider } from 'antd';\nconst App = () => <Divider type="vertical" />;\n`,
      ['--format', 'json'],
    );
    const data = JSON.parse(out);
    const dividerTypeIssues = data.issues.filter(
      (i: LintIssue) => i.rule === 'deprecated' && i.message.includes('Divider') && i.message.includes('type'),
    );
    expect(dividerTypeIssues.length).toBeGreaterThan(0);
  });

  // Issue #35: false positives when sibling components share prop names
  it.each([
    {
      name: 'Button sibling',
      code: `import { Button, Divider, Dropdown } from 'antd';
import { MenuOutlined } from '@ant-design/icons';
const App = () => (
  <>
    <Divider orientation="vertical" />
    <Dropdown arrow placement="bottomRight" trigger={['click']} menu={{ items: [] }}>
      <Button icon={<MenuOutlined />} type="text" />
    </Dropdown>
  </>
);`,
    },
    {
      name: 'Typography.Text sibling',
      code: `import { Divider, Typography } from 'antd';
const App = () => (
  <>
    <Divider plain style={{ marginTop: 2, marginBottom: 2 }}>
      Section
    </Divider>
    <Typography.Text type="secondary">
      Some text
    </Typography.Text>
  </>
);`,
    },
    {
      name: 'Button sibling (dashed)',
      code: `import { Button, Divider } from 'antd';
import { EyeFilled } from '@ant-design/icons';
const App = () => (
  <>
    <Divider style={{ margin: '10px 0' }} />
    <Button block type="dashed" icon={<EyeFilled />}>
      Preview
    </Button>
  </>
);`,
    },
  ])('lint should not flag deprecated Divider.type on siblings: $name (#35)', async ({ name, code }) => {
    const fixture = name.replace(/[^a-z0-9]/gi, '-').toLowerCase();
    const out = await lintFixture(`issue35-${fixture}`, code, ['--format', 'json']);
    const data = JSON.parse(out);
    const dividerTypeIssues = data.issues.filter(
      (i: LintIssue) => i.rule === 'deprecated' && i.message.includes('Divider') && i.message.includes('type'),
    );
    expect(dividerTypeIssues).toHaveLength(0);
  });

  it('should support --only flag for filtering specific rule categories', async () => {
    const out = await lintFixture(
      'only-deprecated',
      `import { BackTop, Button } from 'antd';\nconst App = () => <><BackTop /><Button ghost type="link" /></>;`,
      ['--only', 'deprecated', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.every((i: LintIssue) => i.rule === 'deprecated')).toBe(true);
    expect(data.issues.some((i: LintIssue) => i.message.includes('BackTop'))).toBe(true);
  });

  it('should show no issues message when no issues found', async () => {
    const out = await lintFixture(
      'clean',
      `import { Button } from 'antd';\nconst App = () => <Button>OK</Button>;`,
    );
    expect(out).toContain('No issues found');
  });

  it('should accept multiple file path arguments (#236)', async () => {
    const tmpDir = lintTempDir();
    try {
      const fileA = relative(process.cwd(), join(tmpDir, 'a.tsx'));
      const fileB = join(tmpDir, 'b.tsx');
      writeFileSync(fileA, `import { Image as Photo } from 'antd';\nconst App = () => <Photo src="a.png" />;\n`);
      writeFileSync(fileB, `import { Button } from 'antd';\nconst App = () => <Button ghost type="link" />;\n`);

      const single = JSON.parse(await run('lint', fileA, '--format', 'json'));
      expect(single.issues[0].file).toBe(fileA);
      const result = await runCLI('lint', fileA, fileB, resolve(fileA), '--format', 'json');
      expect(result.exitCode).toBe(0);
      const data = JSON.parse(result.stdout);

      expect(data.issues).toHaveLength(2);
      expect(data.issues.some((i: LintIssue) => i.file === fileA && i.rule === 'a11y')).toBe(true);
      expect(data.issues.some((i: LintIssue) => i.file === fileB && i.rule === 'usage')).toBe(true);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should error when a normal-mode lint target does not exist', async () => {
    const tmpDir = lintTempDir();
    try {
      const missing = join(tmpDir, 'missing.tsx');
      const result = await runCLI('lint', missing);

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain('Lint target not found');
      expect(result.stderr).not.toContain('at ');

      const json = await runCLI('lint', __filename, missing, '--format', 'json');
      expect(json.exitCode).toBe(1);
      expect(json.stdout).toBe('');
      expect(JSON.parse(json.stderr)).toMatchObject({
        error: true, code: 'INVALID_ARGUMENT', message: expect.stringContaining(missing),
      });
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')('reports an unreadable directory even alongside a readable target', async (ctx) => {
    if (process.getuid?.() === 0) ctx.skip();
    const dir = lintTempDir();
    try {
      chmodSync(dir, 0o000);
      const result = await runCLI('lint', __filename, dir, '--format', 'json');
      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe('');
      expect(JSON.parse(result.stderr)).toMatchObject({ code: 'INVALID_ARGUMENT', message: expect.stringContaining(dir) });
    } finally {
      chmodSync(dir, 0o700);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')('should dedupe symlink and real path targets via realpath', async () => {
    const tmpDir = lintTempDir();
    try {
      const file = join(tmpDir, 'real.tsx');
      const link = join(tmpDir, 'link.tsx');
      writeFileSync(file, `import { Button } from 'antd';\nconst App = () => <Button ghost type="link" />;\n`);
      symlinkSync(file, link);

      const result = await runCLI('lint', file, link, '--format', 'json');
      expect(result.exitCode).toBe(0);
      const data = JSON.parse(result.stdout);

      expect(data.summary.total).toBe(1);
      expect(data.issues).toHaveLength(1);
      expect(data.issues[0].file).toBe(file);
      expect(data.issues[0].rule).toBe('usage');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')('should keep first symlink path but parse with real file extension', async () => {
    const tmpDir = lintTempDir();
    try {
      const real = join(tmpDir, 'real.tsx');
      const alias = join(tmpDir, 'alias.ts');
      writeFileSync(real, `import { Button } from 'antd';\nconst App = () => <Button ghost type="link" />;\n`);
      symlinkSync(real, alias);

      // First path is .ts alias; real file is .tsx with JSX. Output keeps alias, parse uses real ext.
      const result = await runCLI('lint', alias, real, '--format', 'json');
      expect(result.exitCode).toBe(0);
      const data = JSON.parse(result.stdout);

      expect(data.summary.total).toBe(1);
      expect(data.summary.skipped).toBe(0);
      expect(data.issues).toHaveLength(1);
      expect(data.issues[0].file).toBe(alias);
      expect(data.issues[0].rule).toBe('usage');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')('should fall back to resolve when realpathSync fails', () => {
    const tmpDir = lintTempDir();
    try {
      const a = join(tmpDir, 'a.tsx');
      const b = join(tmpDir, 'b.tsx');
      symlinkSync(b, a);
      symlinkSync(a, b);

      expect(realpathOrResolve(a)).toBe(resolve(a));
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should keep linting other files when one path is unreadable', async (ctx) => {
    const tmpDir = lintTempDir();
    const good = join(tmpDir, 'good.tsx');
    const bad = join(tmpDir, 'bad.tsx');
    try {
      writeFileSync(good, `import { Button } from 'antd';\nconst App = () => <Button ghost type="link" />;\n`);
      writeFileSync(bad, `import { Image } from 'antd';\nconst App = () => <Image src="x.png" />;\n`);
      chmodSync(bad, 0o000);
      // chmod(0o000) does not remove read access on Windows, and may be ignored for
      // privileged processes — skip when unreadability cannot be guaranteed.
      // Vitest implements ctx.skip() by throwing; keep that throw outside try/catch.
      let stillReadable = false;
      try {
        readFileSync(bad);
        stillReadable = true;
      } catch {
        // File is unreadable as required for this regression.
      }
      if (stillReadable) {
        ctx.skip();
      }

      const result = await runCLI('lint', bad, good, '--format', 'json');
      expect(result.exitCode).toBe(0);
      const data = JSON.parse(result.stdout);

      expect(data.partial).toBe(true);
      expect(data.skippedFiles).toEqual(expect.arrayContaining([
        expect.objectContaining({ file: bad, reason: 'read-error' }),
      ]));
      expect(data.issues.some((i: LintIssue) => i.file === good && i.rule === 'usage')).toBe(true);
    } finally {
      try {
        chmodSync(bad, 0o600);
      } catch {
        // ignore restore failures during cleanup
      }
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should dedupe overlapping directory and file targets before linting', async () => {
    const tmpDir = lintTempDir();
    try {
      const file = join(tmpDir, 'dup.tsx');
      writeFileSync(file, `import { Button } from 'antd';\nconst App = () => <Button ghost type="link" />;\n`);

      const result = await runCLI('lint', tmpDir, file, '--format', 'json');
      expect(result.exitCode).toBe(0);
      const data = JSON.parse(result.stdout);

      expect(data.summary.total).toBe(1);
      expect(data.issues).toHaveLength(1);
      expect(data.issues[0].file).toBe(file);
      expect(data.issues[0].rule).toBe('usage');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should support --antd-alias flag for custom import paths', async () => {
    const out = await lintFixture(
      'alias',
      `import { Button } from '@my/antd';\nconst App = () => <Button ghost type="link" />;`,
      ['--antd-alias', '@my/antd', '--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'usage')).toBe(true);
  });

  it('checks the actual antd binding across aliases, namespaces and shadowed names', async () => {
    const out = await lintFixture(
      'binding',
      `import { Image as AntImage, Image as img, Form as AForm, Checkbox as Check } from 'antd';
import Image from 'next/image';
import * as UI from 'antd';
const child = (AntImage, UI) => <><AntImage /><UI.LocalOnly /><img /></>;
const App = () => <>
  <AntImage />
  <Image />
  <AForm.Item dependencies={[]} shouldUpdate />
  <Check.Group><Check value="a" /></Check.Group>
  <UI.Select virtual={false} />
</>;
UI.Modal.confirm({});`,
      ['--format', 'json'],
    );
    const issues = JSON.parse(out).issues as LintIssue[];
    expect(issues.filter((i) => i.rule === 'a11y').map((i) => i.line)).toEqual([6]);
    expect(issues.filter((i) => i.rule === 'usage').map((i) => i.line)).toEqual([8, 12]);
    expect(issues.some((i) => i.rule === 'performance' && i.line === 10)).toBe(true);
    expect(issues.find((i) => i.line === 3)?.message).toContain("import { Select } from 'antd'");
  });

  const missing = join(tmpdir(), `antd-cli-missing-${randomUUID()}.tsx`);
  it.each([
    ['lint', '--only', 'invalid'],
    ['lint', missing],
    ['usage', missing],
    ['migrate', '4', '5', '--apply', missing],
  ])('rejects invalid scan arguments for %s (case %#)', async (...args) => {
    const result = await runCLI(...args, '--format', 'json');
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(JSON.parse(result.stderr).code).toBe('INVALID_ARGUMENT');
  });

  it('limits Git scans to overlapping targets without losing Unicode paths', async () => {
    const tmpDir = lintTempDir();
    try {
      const dir = gitFixture('multiple-paths', join(tmpDir, 'repo'));
      const src = join(dir, 'src');
      mkdirSync(src);
      const files = [join(src, '组件.tsx'), join(dir, '[id].tsx'), join(dir, 'i.tsx')];
      for (const file of files) writeFileSync(file, '');
      commitFixture(dir);
      for (const file of files) writeFileSync(file, `import { Button } from 'antd';\nconst App = () => <Button ghost type="link" />;\n`);
      execFileSync('git', ['add', '.'], { cwd: dir });

      for (const mode of [['--diff', 'HEAD'], ['--staged']]) {
        const data = JSON.parse(await run('lint', src, files[0], files[1], ...mode, '--format', 'json'));
        expect(data.issues.map((issue: LintIssue) => issue.file)).toEqual(files.slice(0, 2));
      }
      rmSync(files[1]);
      rmSync(src, { recursive: true });
      const staged = JSON.parse(await run('lint', files[0], files[1], '--staged', '--format', 'json'));
      expect(staged.issues.map((issue: LintIssue) => issue.file)).toEqual(files.slice(0, 2));
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')('matches a literal Git target under a repository directory symlink', async () => {
    const tmpDir = lintTempDir();
    try {
      const dir = gitFixture('repo-alias', join(tmpDir, 'repo'));
      const alias = join(tmpDir, 'alias');
      symlinkSync(dir, alias, 'dir');
      commitFixture(dir);
      for (const name of ['[id].tsx', 'i.tsx']) {
        writeFileSync(join(dir, name), `import { Image } from 'antd'; const App = () => <Image src="x.png" />;`);
      }
      execFileSync('git', ['add', '.'], { cwd: dir });

      for (const mode of [['--diff', 'HEAD'], ['--staged']]) {
        const result = await runCLI('lint', join(alias, '[id].tsx'), ...mode, '--format', 'json');
        expect(result.exitCode, result.stderr).toBe(0);
        expect(JSON.parse(result.stdout).issues).toMatchObject([{ file: join(dir, '[id].tsx') }]);
      }
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should lint only files changed from the diff base with --diff', async () => {
    const dir = gitFixture('diff');
    try {
      writeFileSync(join(dir, 'changed.tsx'), `import { Button } from 'antd';\nconst App = () => <Button>OK</Button>;\n`);
      writeFileSync(join(dir, 'unchanged.tsx'), `import { Image } from 'antd';\nconst App = () => <Image src="x.png" />;\n`);
      commitFixture(dir);

      writeFileSync(join(dir, 'changed.tsx'), `import { Button } from 'antd';\nconst App = () => <Button ghost type="link" />;\n`);

      const result = await runCLI('lint', dir, '--diff', 'HEAD', '--format', 'json');
      const data = JSON.parse(result.stdout);

      expect(data.summary.total).toBe(1);
      expect(data.issues[0].file).toBe(join(dir, 'changed.tsx'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('should default --diff to HEAD when origin/main is unavailable', async () => {
    const dir = gitFixture('diff-default');
    try {
      writeFileSync(join(dir, 'changed.tsx'), `import { Button } from 'antd';\nconst App = () => <Button>OK</Button>;\n`);
      commitFixture(dir);

      writeFileSync(join(dir, 'changed.tsx'), `import { Button } from 'antd';\nconst App = () => <Button ghost type="link" />;\n`);

      const result = await runCLI('lint', dir, '--diff', '--format', 'json');
      const data = JSON.parse(result.stdout);

      expect(data.summary.total).toBe(1);
      expect(data.issues[0].file).toBe(join(dir, 'changed.tsx'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('should support --diff when the lint target is a file', async () => {
    const dir = gitFixture('diff-file-target');
    try {
      const changedFile = join(dir, 'changed.tsx');
      writeFileSync(changedFile, `import { Button } from 'antd';\nconst App = () => <Button>OK</Button>;\n`);
      commitFixture(dir);

      writeFileSync(changedFile, `import { Button } from 'antd';\nconst App = () => <Button ghost type="link" />;\n`);

      const result = await runCLI('lint', changedFile, '--diff', 'HEAD', '--format', 'json');
      const data = JSON.parse(result.stdout);

      expect(data.summary.total).toBe(1);
      expect(data.issues[0].file).toBe(changedFile);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('should ignore non-source files selected by --diff', async () => {
    const dir = gitFixture('diff-non-source');
    try {
      writeFileSync(join(dir, 'notes.md'), '# notes\n');
      commitFixture(dir);

      writeFileSync(join(dir, 'notes.md'), '# changed notes\n');

      const result = await runCLI('lint', dir, '--diff', 'HEAD', '--format', 'json');
      const data = JSON.parse(result.stdout);

      expect(data.summary.total).toBe(0);
      expect(data.issues).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')('should ignore changed git symlinks that do not resolve to files', async () => {
    const dir = gitFixture('diff-symlink-filters');
    try {
      mkdirSync(join(dir, 'target-a'));
      mkdirSync(join(dir, 'target-b'));
      symlinkSync('target-a', join(dir, 'linked-dir.tsx'), 'dir');
      symlinkSync('missing-a', join(dir, 'missing-link.tsx'));
      commitFixture(dir);

      rmSync(join(dir, 'linked-dir.tsx'), { force: true });
      rmSync(join(dir, 'missing-link.tsx'), { force: true });
      symlinkSync('target-b', join(dir, 'linked-dir.tsx'), 'dir');
      symlinkSync('missing-b', join(dir, 'missing-link.tsx'));

      const result = await runCLI('lint', dir, '--diff', 'HEAD', '--format', 'json');
      const data = JSON.parse(result.stdout);

      expect(data.summary.total).toBe(0);
      expect(data.issues).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('should include git stderr when --diff uses an invalid ref', async () => {
    const dir = gitFixture('diff-invalid-ref');
    try {
      writeFileSync(join(dir, 'changed.tsx'), `import { Button } from 'antd';\nconst App = () => <Button ghost type="link" />;\n`);
      commitFixture(dir);

      const result = await runCLI('lint', dir, '--diff', 'not-a-real-ref');

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain('not-a-real-ref');
      expect(result.stderr).not.toContain('Command failed');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('should fall back to git process error messages when stderr is unavailable', async () => {
    const dir = gitFixture('diff-git-missing');
    const originalPath = process.env.PATH;
    try {
      process.env.PATH = '';
      const result = await runCLI('lint', dir, '--diff', 'HEAD');

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain('git');
      expect(result.stderr).not.toContain('git command failed');
    } finally {
      process.env.PATH = originalPath;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('should lint only staged files with --staged', async () => {
    const dir = gitFixture('staged');
    try {
      writeFileSync(join(dir, 'staged.tsx'), `import { Button } from 'antd';\nconst App = () => <Button>OK</Button>;\n`);
      writeFileSync(join(dir, 'unstaged.tsx'), `import { Image } from 'antd';\nconst App = () => <Image src="x.png" />;\n`);
      commitFixture(dir);

      writeFileSync(join(dir, 'staged.tsx'), `import { Button } from 'antd';\nconst App = () => <Button ghost type="link" />;\n`);
      writeFileSync(join(dir, 'unstaged.tsx'), `import { Image } from 'antd';\nconst App = () => <Image src="x.png" />;\n`);
      execFileSync('git', ['add', 'staged.tsx'], { cwd: dir });

      const result = await runCLI('lint', dir, '--staged', '--format', 'json');
      const data = JSON.parse(result.stdout);

      expect(data.summary.total).toBe(1);
      expect(data.issues[0].file).toBe(join(dir, 'staged.tsx'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads staged blobs even after worktree edits or removal, preserving non-ASCII paths', async () => {
    const dir = gitFixture('index');
    try {
      const file = join(dir, '头像.tsx');
      const removed = join(dir, process.platform === 'win32' ? 'removed.tsx' : 'removed\nfile.tsx');
      const bad = "import { Image } from 'antd'; export default <Image src='图片' />;";
      writeFileSync(file, bad);
      writeFileSync(removed, bad);
      execFileSync('git', ['add', '.'], { cwd: dir });
      writeFileSync(file, "import { Image } from 'antd'; export default <Image alt=\"\" />;");
      rmSync(removed);
      const data = JSON.parse(await run('lint', dir, '--staged', '--format', 'json'));
      expect(data.issues.map((i: LintIssue) => i.file).sort()).toEqual([file, removed].sort());
      expect(data.partial).toBe(false);
      const targeted = JSON.parse(await run('lint', removed, '--staged', '--format', 'json'));
      expect(targeted.issues.map((i: LintIssue) => i.file)).toEqual([removed]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')('keeps distinct staged files when worktree targets become aliases', async () => {
    const tmpDir = lintTempDir();
    try {
      const dir = gitFixture('staged-alias', join(tmpDir, 'repo'));
      const a = join(dir, 'a.tsx');
      const b = join(dir, 'b.tsx');
      const c = join(dir, 'c.tsx');
      const other = join(dir, 'other');
      const alias = join(dir, 'alias');
      mkdirSync(other);
      symlinkSync(other, alias, 'dir');
      writeFileSync(a, `import { Image } from 'antd'; const App = () => <Image src="a.png" />;`);
      writeFileSync(b, `import { Button } from 'antd'; const App = () => <Button ghost type="link" />;`);
      writeFileSync(c, readFileSync(b));
      writeFileSync(join(other, 'other.tsx'), readFileSync(a));
      execFileSync('git', ['add', '.'], { cwd: dir });
      rmSync(b);
      symlinkSync(a, b);
      rmSync(c);
      symlinkSync(other, c, 'dir');

      const data = JSON.parse(await run('lint', a, b, c, alias, '--staged', '--format', 'json'));
      expect(data.issues).toMatchObject([
        { file: a, rule: 'a11y' },
        { file: b, rule: 'usage' },
        { file: c, rule: 'usage' },
        { file: join(other, 'other.tsx'), rule: 'a11y' },
      ]);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('deduplicates staged paths per repository when nested indexes share a file', async () => {
    const tmpDir = lintTempDir();
    try {
      const outer = gitFixture('outer', join(tmpDir, 'repo'));
      const inner = join(outer, 'nested');
      mkdirSync(inner);
      const file = join(inner, 'shared.tsx');
      writeFileSync(file, `import { Image } from 'antd'; const App = () => <Image src="a.png" />;`);
      execFileSync('git', ['add', '.'], { cwd: outer });
      gitFixture('inner', inner);
      writeFileSync(file, `import { Button } from 'antd'; const App = () => <Button ghost type="link" />;`);
      execFileSync('git', ['add', '.'], { cwd: inner });

      const data = JSON.parse(await run('lint', outer, inner, file, '--staged', '--format', 'json'));
      expect(data.issues).toMatchObject([{ file, rule: 'a11y' }, { file, rule: 'usage' }]);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should reject --diff and --staged without duplicating the error prefix', async () => {
    const result = await runCLI('lint', '--diff', 'HEAD', '--staged');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('--diff and --staged cannot be used together');
    expect(result.stderr).not.toContain('Error: Error:');
  });

  it('should report missing git lint targets without an internal stack trace', async () => {
    const result = await runCLI('lint', missing, '--diff', 'HEAD');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Lint target not found');
    expect(result.stderr).not.toContain('at ');
  });

  it('should not skip changed files when the repo parent path includes a skipped directory name', async () => {
    const parent = realpathSync(mkdtempSync(join(tmpdir(), 'antd-cli-git-parent-')));
    const dir = join(parent, 'build', 'repo');
    try {
      gitFixture('parent-skip', dir);
      writeFileSync(join(dir, 'changed.tsx'), `import { Button } from 'antd';\nconst App = () => <Button>OK</Button>;\n`);
      commitFixture(dir);

      writeFileSync(join(dir, 'changed.tsx'), `import { Button } from 'antd';\nconst App = () => <Button ghost type="link" />;\n`);

      const result = await runCLI('lint', dir, '--diff', 'HEAD', '--format', 'json');
      const data = JSON.parse(result.stdout);
      expect(data.summary.total).toBe(1);
      expect(data.issues[0].file).toBe(join(dir, 'changed.tsx'));
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  });

  it('should detect namespace import performance issues', async () => {
    const out = await lintFixture(
      'namespace',
      `import * as Antd from 'antd';\nconst App = () => <Antd.Button>Test</Antd.Button>;`,
      ['--only', 'performance', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'performance' && i.message.includes('wildcard'))).toBe(true);
  });

  it('ignores disabled prop conflicts but still checks the presence of Menu.inlineCollapsed', async () => {
    const out = await lintFixture(
      'disabled-props',
      `import { Button, Form, Menu, TreeSelect } from 'antd';
const App = () => <>
  <Button type="link" ghost={false} />
  <Form.Item shouldUpdate={false} dependencies={['a']} />
  <TreeSelect multiple={false} treeCheckable={false} />
  <Menu mode="horizontal" inlineCollapsed={false} />
</>;`,
      ['--only', 'usage', '--format', 'json'],
    );
    expect(JSON.parse(out).issues).toMatchObject([{ message: expect.stringContaining('inlineCollapsed') }]);
  });

  it('should warn on TreeSelect multiple={false} with treeCheckable', async () => {
    const out = await lintFixture(
      'treeselect',
      `import { TreeSelect } from 'antd';\nconst App = () => <TreeSelect multiple={false} treeCheckable />;`,
      ['--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'usage' && i.message.includes('TreeSelect'))).toBe(true);
  });

  it('should warn on Select virtual={false}', async () => {
    const out = await lintFixture(
      'select-virtual',
      `import { Select } from 'antd';\nconst App = () => <Select virtual={false} />;`,
      ['--only', 'performance', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'performance' && i.message.includes('virtual'))).toBe(true);
  });

  it('should warn on TreeSelect virtual={false} (performance)', async () => {
    const out = await lintFixture(
      'treeselect-virtual',
      `import { TreeSelect } from 'antd';\nconst App = () => <TreeSelect virtual={false} />;`,
      ['--only', 'performance', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'performance' && i.message.includes('virtual'))).toBe(true);
  });

  it('should warn on Typography.Text ellipsis with expandable', async () => {
    const out = await lintFixture(
      'typography-text-ellipsis',
      `import { Typography } from 'antd';\nconst App = () => <Typography.Text ellipsis={{ expandable: true }}>x</Typography.Text>;`,
      ['--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'usage' && i.message.includes('expandable'))).toBe(true);
  });

  it('should warn on Radio optionType outside Radio.Group', async () => {
    const out = await lintFixture(
      'radio-optiontype',
      `import { Radio } from 'antd';\nconst App = () => <Radio optionType="button" />;`,
      ['--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'usage' && i.message.includes('optionType'))).toBe(true);
  });

  it('should print human summary when issues found (non-json)', async () => {
    const out = await lintFixture(
      'human-output',
      `import { Image } from 'antd';\nconst App = () => <Image src="x.png" />;`,
    );
    expect(out).toMatch(/Scanned \d+ files/);
    expect(out).toContain('[a11y]');
    expect(out).toContain('Summary');
  });

  it('should warn on QRCode missing value prop', async () => {
    const out = await lintFixture(
      'qrcode',
      `import { QRCode } from 'antd';\nconst App = () => <QRCode />;`,
      ['--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'usage' && i.message.includes('QRCode'))).toBe(true);
  });

  it('should warn on Typography.Link with object ellipsis', async () => {
    const out = await lintFixture(
      'typography-link',
      `import { Typography } from 'antd';\nconst App = () => <Typography.Link ellipsis={{ rows: 2 }}>x</Typography.Link>;`,
      ['--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'usage' && i.message.includes('Typography.Link'))).toBe(true);
  });

  it('should recognise string attribute values inside JSX expression containers', async () => {
    // type={"link"} (braced form) should match same way as type="link"
    const out = await lintFixture(
      'button-braced',
      `import { Button } from 'antd';\nconst App = () => <Button ghost type={"link"} />;`,
      ['--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'usage' && i.message.includes('ghost'))).toBe(true);
  });

  it('should warn on legacy BackTop usage', async () => {
    const out = await lintFixture(
      'backtop',
      `import { BackTop } from 'antd';\nconst App = () => <BackTop />;`,
      ['--only', 'deprecated', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'deprecated' && i.message.includes('BackTop'))).toBe(true);
  });

  it('should report components marked by a metadata deprecation notice', async () => {
    const out = await lintFixture(
      'deprecated-list-v6',
      `import { List } from 'antd';\nconst App = () => <List />;`,
      ['--only', 'deprecated', '--format', 'json'],
      '6.5.3',
    );
    const data = JSON.parse(out);
    const issue = data.issues.find(
      (item: LintIssue) => item.rule === 'deprecated' && item.message.includes('List'),
    );
    expect(issue).toBeDefined();
    expect(issue.message).toContain('removed in the next major version');
  });

  it.each([
    {
      name: 'named-alias',
      code: `import { List as AntList } from 'antd';\nconst App = () => <AntList />;`,
    },
    {
      name: 'namespace',
      code: `import * as Antd from 'antd';\nconst App = () => <Antd.List />;`,
    },
    {
      name: 'default-root',
      code: `import Antd from 'antd';\nconst App = () => <Antd.List />;`,
    },
    {
      name: 'default-subpath',
      code: `import AntList from 'antd/es/list';\nconst App = () => <AntList />;`,
    },
    {
      name: 'member',
      code: `import { List } from 'antd';\nconst App = () => <List.Item />;`,
    },
  ])('should resolve deprecated components through $name imports', async ({ name, code }) => {
    const out = await lintFixture(
      `deprecated-list-${name}`,
      code,
      ['--only', 'deprecated', '--format', 'json'],
      '6.5.3',
    );
    const data = JSON.parse(out);
    const listIssues = data.issues.filter(
      (item: LintIssue) => item.rule === 'deprecated' && item.message.includes('List'),
    );
    expect(listIssues).toHaveLength(1);
  });

  it('should resolve a deprecated component from a custom alias subpath', async () => {
    const out = await lintFixture(
      'deprecated-list-custom-subpath',
      `import AntList from '@my/antd/es/list';\nconst App = () => <AntList />;`,
      ['--antd-alias', '@my/antd', '--only', 'deprecated', '--format', 'json'],
      '6.5.3',
    );
    const data = JSON.parse(out);
    expect(data.issues).toHaveLength(1);
    expect(data.issues[0].message).toContain('List');
  });

  it('should not treat a component style subpath as the component', async () => {
    const out = await lintFixture(
      'deprecated-list-style-subpath',
      `import ListStyles from 'antd/es/list/style';\nconst App = () => <ListStyles />;`,
      ['--only', 'deprecated', '--format', 'json'],
      '6.5.3',
    );
    const data = JSON.parse(out);
    expect(data.issues).toHaveLength(0);
  });

  it('should not report a shadowing local List component as deprecated', async () => {
    const out = await lintFixture(
      'deprecated-list-shadowed',
      `import { List } from 'antd';\nconst App = ({ List }: { List: React.ComponentType }) => <List />;`,
      ['--only', 'deprecated', '--format', 'json'],
      '6.5.3',
    );
    const data = JSON.parse(out);
    expect(data.issues).toHaveLength(0);
  });

  it.each([
    {
      name: 'function',
      code: `import { List } from 'antd';\nconst App = () => { function List() { return null; } return <List />; };`,
    },
    {
      name: 'class',
      code: `import { List } from 'antd';\nconst App = () => { class List {} return <List />; };`,
    },
    {
      name: 'namespace-function',
      code: `import * as Antd from 'antd';\nconst App = () => { function Antd() { return null; } return <Antd.List />; };`,
    },
    {
      name: 'hoisted-function-after-jsx',
      code: `import { List } from 'antd';\nconst App = () => { const node = <List />; function List() { return null; } return node; };`,
    },
    {
      name: 'function-scoped-var',
      code: `import { List } from 'antd';\nconst App = () => { if (true) { var List = () => null; } return <List />; };`,
    },
    {
      name: 'named-function-expression',
      code: `import { List } from 'antd';\nconst App = function List() { return <List />; };`,
    },
    {
      name: 'named-class-expression',
      code: `import { List } from 'antd';\nconst App = class List { render() { return <List />; } };`,
    },
  ])('should not report components shadowed by a $name declaration', async ({ name, code }) => {
    const out = await lintFixture(
      `deprecated-list-shadowed-${name}`,
      code,
      ['--only', 'deprecated', '--format', 'json'],
      '6.5.3',
    );
    const data = JSON.parse(out);
    expect(data.issues).toHaveLength(0);
  });

  it.each([
    {
      name: 'for-loop',
      code: `import { List } from 'antd';\nconst App = ({ items }: any) => { for (let List of items) {} return <List />; };`,
    },
    {
      name: 'for-in-loop',
      code: `import { List } from 'antd';\nconst App = ({ items }: any) => { for (let List in items) {} return <List />; };`,
    },
    {
      name: 'switch',
      code: `import { List } from 'antd';\nconst App = () => { switch (1) { case 1: let List = 1; break; } return <List />; };`,
    },
    {
      name: 'static-block',
      code: `import { List } from 'antd';\nclass Holder { static { let List = 1; } }\nconst App = () => <List />;`,
    },
    {
      name: 'import-after-jsx',
      code: `const App = () => <List />;\nimport { List } from 'antd';`,
    },
  ])('should keep antd imports visible outside a $name scope', async ({ name, code }) => {
    const out = await lintFixture(
      `deprecated-list-scope-${name}`,
      code,
      ['--only', 'deprecated', '--format', 'json'],
      '6.5.3',
    );
    const data = JSON.parse(out);
    expect(data.issues).toHaveLength(1);
    expect(data.issues[0].message).toContain('List');
  });

  it('should localize metadata component deprecation notices', async () => {
    const out = await lintFixture(
      'deprecated-list-zh',
      `import { List } from 'antd';\nconst App = () => <List />;`,
      ['--only', 'deprecated', '--format', 'json', '--lang', 'zh'],
      '6.5.3',
    );
    const data = JSON.parse(out);
    expect(data.issues).toHaveLength(1);
    expect(data.issues[0].message).toContain('List 组件已经进入废弃阶段');
  });

  it('should keep fallback component deprecation messages in one language', () => {
    const englishOnly = {
      components: [{
        name: 'Legacy',
        whenToUse: ':::warning{ title = "Deprecated Notice" }\nEnglish detail.\n:::',
      }],
    } as any;
    const chineseOnly = {
      components: [{
        name: 'Legacy',
        whenToUseZh: ':::warning{title=废弃提示}\n中文详情。\n:::',
      }],
    } as any;

    expect(getDeprecatedComponents(englishOnly, 'zh').get('Legacy'))
      .toBe('`Legacy` is deprecated. English detail.');
    expect(getDeprecatedComponents(chineseOnly, 'en').get('Legacy'))
      .toBe('`Legacy` 已废弃。中文详情。');
  });

  it('should not report List as deprecated when its metadata has no deprecation notice', async () => {
    const out = await lintFixture(
      'list-v5',
      `import { List } from 'antd';\nconst App = () => <List />;`,
      ['--only', 'deprecated', '--format', 'json'],
      '5.29.3',
    );
    const data = JSON.parse(out);
    expect(data.issues).toHaveLength(0);
  });

  it('should warn on Button.Group deprecation', async () => {
    const out = await lintFixture(
      'button-group',
      `import { Button } from 'antd';\nconst App = () => <Button.Group><Button>x</Button></Button.Group>;`,
      ['--only', 'deprecated', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'deprecated' && i.message.includes('Button.Group'))).toBe(true);
  });

  it('should warn on Input.Group deprecation', async () => {
    const out = await lintFixture(
      'input-group',
      `import { Input } from 'antd';\nconst App = () => <Input.Group><Input /></Input.Group>;`,
      ['--only', 'deprecated', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'deprecated' && i.message.includes('Input.Group'))).toBe(true);
  });

  it('should warn on Menu inlineCollapsed without mode="inline"', async () => {
    const out = await lintFixture(
      'menu',
      `import { Menu } from 'antd';\nconst App = () => <Menu inlineCollapsed mode="horizontal" items={[]} />;`,
      ['--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'usage' && i.message.includes('Menu'))).toBe(true);
  });

  it('should warn on Select maxCount without mode=multiple/tags', async () => {
    const out = await lintFixture(
      'select-maxcount',
      `import { Select } from 'antd';\nconst App = () => <Select maxCount={5} mode="single" />;`,
      ['--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'usage' && i.message.includes('maxCount'))).toBe(true);
  });

  it('should warn on Form.Item using both shouldUpdate and dependencies', async () => {
    const out = await lintFixture(
      'form-item',
      `import { Form } from 'antd';\nconst App = () => <Form.Item shouldUpdate dependencies={['a']} />;`,
      ['--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'usage' && i.message.includes('shouldUpdate'))).toBe(true);
  });

  it('should warn on static feedback APIs in antd v5+', async () => {
    const out = await lintFixture(
      'static-feedback',
      `import { message, notification, Modal } from 'antd';
message.success('Saved');
message['success']('Saved');
notification.open({ message: 'Saved' });
Modal.confirm({ title: 'Confirm' });
`,
      ['--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.filter((i: LintIssue) => i.rule === 'usage' && i.message.includes('message.success'))).toHaveLength(2);
    expect(data.issues.some((i: LintIssue) => i.rule === 'usage' && i.message.includes('notification.open'))).toBe(true);
    expect(data.issues.some((i: LintIssue) => i.rule === 'usage' && i.message.includes('Modal.confirm'))).toBe(true);
  });

  it('should not warn on dynamic or non-imported feedback member calls', async () => {
    const out = await lintFixture(
      'static-feedback-false-positives',
      `import { message } from 'antd';
const method = 'success';
message[method]('Saved');
const [api] = message.useMessage();
api.success('Saved');
getFeedback().message.success('Saved');
class Demo {
  run() {
    this.message.success('Saved');
  }
}
`,
      ['--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.filter((i: LintIssue) => i.rule === 'usage' && i.message.includes('feedback API'))).toHaveLength(0);
  });

  it('should not warn on App.useApp feedback instances shadowing static imports', async () => {
    const out = await lintFixture(
      'static-feedback-shadowed',
      `import { App, message, notification, Modal } from 'antd';
function Demo({ message: propMessage }) {
  const { message, notification, modal: Modal } = App.useApp();
  message.success('Saved');
  notification.open({ message: 'Saved' });
  Modal.confirm({ title: 'Confirm' });
  propMessage.success('Saved');
}
`,
      ['--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.filter((i: LintIssue) => i.rule === 'usage' && i.message.includes('feedback API'))).toHaveLength(0);
  });

  it('should not run v5 usage rules for antd v4', async () => {
    const out = await lintFixture(
      'v4-usage-rules',
      `import { message, notification, Modal, Select, Upload } from 'antd';
message.success('Saved');
notification.open({ message: 'Saved' });
Modal.confirm({ title: 'Confirm' });
const App = () => (
  <>
    <Upload fileList={[]} defaultFileList={[]} />
    <Select><Select.Option value="a">A</Select.Option></Select>
  </>
);
`,
      ['--only', 'usage', '--format', 'json'],
      '4.24.16',
    );
    const data = JSON.parse(out);
    expect(data.issues).toHaveLength(0);
  });

  it('should warn on Upload controlled value conflicts', async () => {
    const out = await lintFixture(
      'upload-control',
      `import { Upload } from 'antd';
const App = () => (
  <>
    <Upload fileList={[]} defaultFileList={[]} />
    <Upload fileList={[]} />
    <Upload.Dragger fileList={[]} defaultFileList={[]} />
    <Upload.Dragger fileList={[]} />
  </>
);
`,
      ['--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.filter((i: LintIssue) => i.rule === 'usage' && i.message.includes('Upload'))).toHaveLength(4);
  });

  it('should warn on Select.Option children in antd v5+', async () => {
    const out = await lintFixture(
      'select-option-children',
      `import { Select } from 'antd';
const App = () => (
  <Select>
    <Select.Option value="a">A</Select.Option>
    <Select.OptGroup label="Group">
      <Select.Option value="b">B</Select.Option>
    </Select.OptGroup>
  </Select>
);
`,
      ['--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'usage' && i.message.includes('Select.Option'))).toBe(true);
    expect(data.issues.some((i: LintIssue) => i.rule === 'usage' && i.message.includes('Select.OptGroup'))).toBe(true);
  });

  it('should warn on icon onClick without aria-label', async () => {
    const out = await lintFixture(
      'icon-aria',
      `import { Button } from 'antd';\nimport CustomIcon from './icon';\nconst App = () => <><Button>X</Button><CustomIcon onClick={() => {}} /></>;`,
      ['--only', 'a11y', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'a11y' && i.message.includes('aria-label'))).toBe(true);
  });

  it('should detect default import performance issues', async () => {
    const out = await lintFixture(
      'default-import',
      `import antd from 'antd';\nconst App = () => <antd.Button>x</antd.Button>;`,
      ['--only', 'performance', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'performance' && i.message.includes('default'))).toBe(true);
  });

  it('should use generic named import suggestion when default import members are unknown', async () => {
    const out = await lintFixture(
      'default-import-unused',
      `import antd from 'antd';\nconst App = () => <div>{String(Boolean(antd))}</div>;`,
      ['--only', 'performance', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'performance' && i.message.includes('Use named imports instead'))).toBe(true);
  });

  it('should not flag default/namespace imports of non-JS assets (#185)', async () => {
    const out = await lintFixture(
      'asset-import',
      `import resetStyles from 'antd/dist/reset.css';\nimport iconUrl from 'antd/es/some-icon.svg';\nimport fontUrl from 'antd/fonts/icon.woff2';\nimport * as styles from 'antd/dist/styles.png';\nconst App = () => <div className={resetStyles}>{iconUrl}{fontUrl}{styles}</div>;`,
      ['--only', 'performance', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'performance')).toBe(false);
  });

  it('should still flag bare antd default import alongside asset imports (#185)', async () => {
    const out = await lintFixture(
      'asset-and-module-import',
      `import resetStyles from 'antd/dist/reset.css';\nimport antd from 'antd';\nconst App = () => <antd.Button>{resetStyles}</antd.Button>;`,
      ['--only', 'performance', '--format', 'json'],
    );
    const data = JSON.parse(out);
    const perfIssues = data.issues.filter((i: LintIssue) => i.rule === 'performance');
    expect(perfIssues.some((i: LintIssue) => i.message.includes('antd/dist/reset.css'))).toBe(false);
    expect(perfIssues.some((i: LintIssue) => i.message.includes('default') && i.message.includes("from antd."))).toBe(true);
  });

  it('should warn on Checkbox value outside Checkbox.Group', async () => {
    const out = await lintFixture(
      'checkbox-value',
      `import { Checkbox } from 'antd';\nconst App = () => <Checkbox value="x" />;`,
      ['--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'usage' && i.message.includes('Checkbox'))).toBe(true);
  });

  it('should warn on Divider type="vertical" with children', async () => {
    const out = await lintFixture(
      'divider-vertical',
      `import { Divider } from 'antd';\nconst App = () => <Divider type="vertical">label</Divider>;`,
      ['--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'usage' && i.message.includes('Divider'))).toBe(true);
  });

  it('should treat non-string Button type as null and skip ghost warning', async () => {
    // type={someVariable} is not a string literal — getStringAttrValue returns null,
    // so the ghost+type-link check should NOT fire.
    const out = await lintFixture(
      'button-non-literal',
      `import { Button } from 'antd';\nconst btnType = 'primary';\nconst App = () => <Button ghost type={btnType} />;`,
      ['--only', 'usage', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'usage' && i.message.includes('ghost'))).toBe(false);
  });

  it('should skip type-only antd imports (TS import type)', async () => {
    const out = await lintFixture(
      'type-only-import',
      `import type { ButtonProps } from 'antd';\nconst noop = (_p: ButtonProps) => null;\nexport default noop;`,
    );
    expect(out).toContain('No issues found');
  });

  it('should skip type-only named import specifiers (TS import { type X })', async () => {
    const out = await lintFixture(
      'type-only-specifier',
      `import { type ButtonProps, Button } from 'antd';\nconst noop = (_p: ButtonProps) => <Button>x</Button>;\nexport default noop;`,
      ['--format', 'json'],
    );
    const data = JSON.parse(out);
    // Should not throw and should produce 0 issues (no deprecations on this minimal usage)
    expect(Array.isArray(data.issues)).toBe(true);
  });

  it('should not crash on JSX with spread attributes', async () => {
    const out = await lintFixture(
      'jsx-spread',
      `import { Button } from 'antd';\nconst extra = { type: 'primary' };\nconst App = () => <Button {...extra} ghost />;`,
      ['--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(Array.isArray(data.issues)).toBe(true);
  });

  it('should not crash on member-expression JSX without dot fallback (single ident)', async () => {
    // Exercises the JSXOpeningElement path when compName is empty (rare).
    const out = await lintFixture(
      'jsx-unusual',
      `import { Button } from 'antd';\nconst App = () => (<><Button>OK</Button></>);`,
      ['--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(Array.isArray(data.issues)).toBe(true);
  });

  it('should still process Select without virtual attr in performance mode', async () => {
    // No virtual attr — exercises the isBooleanFalse(attrs, "virtual") false branch.
    const out = await lintFixture(
      'select-no-virtual',
      `import { Select } from 'antd';\nconst App = () => <Select mode="multiple" />;`,
      ['--only', 'performance', '--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues.some((i: LintIssue) => i.rule === 'performance' && i.message.includes('virtual'))).toBe(false);
  });

  it('should handle JSX namespaced element names (e.g. <svg:circle />)', async () => {
    // JSXNamespacedName produces an empty compName from getJSXElementName,
    // exercising the `if (!compName) return` early-out in the visitor.
    const out = await lintFixture(
      'jsx-namespaced',
      `import { Button } from 'antd';\nconst App = () => (<><Button>x</Button><svg:circle /></>);`,
      ['--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(Array.isArray(data.issues)).toBe(true);
  });

  it('should lint JSX in .js files', async () => {
    const out = await lintFixture(
      'jsx-in-js',
      `import { Image } from 'antd';\nexport const App = () => <Image src="x.png" />;`,
      ['--only', 'a11y', '--format', 'json'],
      '6.3.1',
      'js',
    );
    const data = JSON.parse(out);

    expect(data.summary.skipped).toBe(0);
    expect(data.skippedFiles).toEqual([]);
    expect(
      data.issues.some(
        (issue: LintIssue) =>
          issue.rule === 'a11y' && issue.message.includes('alt'),
      ),
    ).toBe(true);
  });

  it('should still report genuine syntax errors in .js files', async () => {
    const out = await lintFixture(
      'unparseable-js',
      `import { Button } from 'antd';\nconst App = () => { broken( <Button };`,
      ['--format', 'json'],
      '6.3.1',
      'js',
    );
    const data = JSON.parse(out);

    expect(data.summary.skipped).toBe(1);
    expect(data.skippedFiles).toEqual([
      expect.objectContaining({
        reason: 'parse-error',
        file: expect.stringContaining('unparseable-js.js'),
      }),
    ]);
  });

  it('should skip files that cannot be parsed (syntax error)', async () => {
    const out = await lintFixture(
      'unparseable',
      `import { Button } from 'antd';\nconst App = () => { broken( <Button };`,
      ['--format', 'json'],
    );
    const data = JSON.parse(out);
    expect(data.issues).toEqual([]);
    expect(data.summary.skipped).toBe(1);
    expect(data.skippedFiles).toEqual([
      expect.objectContaining({
        reason: 'parse-error',
        file: expect.stringContaining('unparseable.tsx'),
      }),
    ]);
  });

  it('should show skipped files in text output', async () => {
    const out = await lintFixture(
      'unparseable-text',
      `import { Button } from 'antd';\nconst App = () => { broken( <Button };`,
    );
    expect(out).toContain('Skipped 1 file');
    expect(out).toContain('[parse-error]');
    expect(out).toContain('unparseable-text.tsx');
  });

  it('should show skipped files alongside text issues', async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'antd-cli-lint-mixed-'));
    try {
      writeFileSync(join(tmpDir, 'issue.tsx'), `import { Image } from 'antd';\nconst App = () => <Image src="x.png" />;\n`);
      writeFileSync(join(tmpDir, 'broken.tsx'), `import { Button } from 'antd';\nconst App = () => { broken( <Button };\n`);

      const result = await runCLI('lint', tmpDir);

      expect(result.stdout).toContain('Found 1 issues');
      expect(result.stdout).toContain('Skipped files:');
      expect(result.stdout).toContain('broken.tsx');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should report files that cannot be read as skipped', async (ctx) => {
    const tmpDir = lintTempDir();
    const fixture = join(tmpDir, 'unreadable.tsx');
    try {
      writeFileSync(fixture, `import { Button } from 'antd';\nconst App = () => <Button>OK</Button>;\n`);
      chmodSync(fixture, 0o000);
      // chmod(0o000) is unreliable on Windows / privileged processes — skip then.
      // Vitest implements ctx.skip() by throwing; keep that throw outside try/catch.
      let stillReadable = false;
      try {
        readFileSync(fixture);
        stillReadable = true;
      } catch {
        // File is unreadable as required for this regression.
      }
      if (stillReadable) {
        ctx.skip();
      }

      const result = await runCLI('lint', fixture, '--format', 'json');
      const data = JSON.parse(result.stdout);

      expect(data.summary.skipped).toBe(1);
      expect(data.skippedFiles[0]).toEqual(expect.objectContaining({
        file: fixture,
        reason: 'read-error',
      }));
    } finally {
      try {
        chmodSync(fixture, 0o600);
      } catch {
        // File may not exist if setup failed before writeFileSync.
      }
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('should show skipped files in markdown output', async () => {
    const out = await lintFixture(
      'unparseable-markdown',
      `import { Button } from 'antd';\nconst App = () => { broken( <Button };`,
      ['--format', 'markdown'],
    );
    expect(out).toContain('## Lint Results');
    expect(out).toContain('### Skipped Files');
    expect(out).not.toContain('| Rule | Severity | Message | File |');
    expect(out).toContain('parse-error');
    expect(out).toContain('unparseable-markdown.tsx');
  });

  it('should output markdown table format', async () => {
    const out = await lintFixture(
      'markdown-output',
      `import { Image } from 'antd';\nconst App = () => <Image src="x.png" />;`,
      ['--format', 'markdown'],
    );
    expect(out).toContain('## Lint Results');
    expect(out).toContain('| Rule | Severity | Message | File |');
    expect(out).toContain('a11y');
    expect(out).toContain('**Summary:**');
  });

  it('should output markdown table in Chinese with --lang zh', async () => {
    const out = await lintFixture(
      'markdown-zh',
      `import { Image } from 'antd';\nconst App = () => <Image src="x.png" />;`,
      ['--format', 'markdown', '--lang', 'zh'],
    );
    expect(out).toContain('## Lint 结果');
    expect(out).toContain('| 规则 | 级别 | 信息 | 文件 |');
    expect(out).toContain('**摘要：**');
  });
});
