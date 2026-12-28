import { expect, it } from 'vitest';
import { parseTokens } from '../tokens.js';

it('reads both published token formats without carrying component data between versions', () => {
  const entry = { source: 'seed', type: 'string', desc: '主色', descEn: 'Primary', name: '', nameEn: '' };
  const global = { colorPrimary: entry };
  const current = parseTokens({ global, components: { Button: [{ ...entry, token: 'iconGap' }] } });
  const legacy = parseTokens(global);
  expect(current.componentTokens.get('Button')).toMatchObject([{ name: 'iconGap' }]);
  expect(legacy.componentTokens.size).toBe(0);
  expect(legacy.globalTokens).toEqual(current.globalTokens);
  expect(legacy.globalTokens).toMatchObject([{ name: 'colorPrimary', descriptionZh: '主色' }]);
});
