import { describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { addApiHistory } from '../api-history.js';
import { apiTables } from '../../../src/data/loader.js';
import type { ComponentData } from '../../../src/types.js';

vi.mock('node:child_process', () => ({ execFileSync: vi.fn() }));

describe('historical API sources', () => {
  it('reconstructs changed, removed and nested props across renamed directories', () => {
    let dir = '';
    vi.mocked(execFileSync).mockImplementation((cmd, args = []) => {
      if (cmd === 'git') return Buffer.from('archive');
      dir = String(args.at(-1));
      const folder = join(dir, 'components', 'old-name');
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, 'Widget.tsx'), `export interface WidgetProps {
        /** @deprecated Use value */
        legacy?: number;
      }`);
      writeFileSync(join(folder, 'index.en-US.md'), `---
title: Widget
category: Test
---
## API
| Property | Type |
| --- | --- |
| value | boolean |
| value | ignored |
| removed | string |

### Widget.Old
| Property | Type |
| --- | --- |
| value | number |
`);
      return '';
    });
    const component: ComponentData = {
      name: 'Widget', category: 'Test', description: '',
      props: [
        { name: 'value', type: 'number', default: '-' },
        { name: 'legacy', type: 'number', default: '-', deprecated: true },
        { name: 'other', type: 'number', default: '-', deprecated: true },
        { name: 'documentedLater', type: 'string', default: '-', since: '6.0.0' },
        { name: 'new', type: 'string', default: '-', since: '6.0.1' },
        { name: 'removedEarlier', type: 'string', default: '-', since: '5.0.0' },
      ],
      subComponentProps: { 'Widget.New': [{ name: 'value', type: 'string', default: '-' }] },
    };
    addApiHistory('.', [component], new Map([['Widget', 'new-name']]), ['6.0.0']);
    expect(existsSync(dir)).toBe(false);
    const old = Object.fromEntries(apiTables(component, '6.0.0'));
    expect(old.Widget).toMatchObject([
      { name: 'value', type: 'boolean' }, { name: 'legacy', deprecated: true },
      { name: 'documentedLater', type: 'string' }, { name: 'removed' },
    ]);
    expect(old['Widget.Old']).toMatchObject([{ name: 'value', type: 'number' }]);
    expect(old['Widget.New']).toBeUndefined();
    expect(Object.fromEntries(apiTables(component, '6.0.1'))['Widget.New'][0].type).toBe('string');
  });
});
