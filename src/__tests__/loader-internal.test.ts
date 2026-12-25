import { describe, it, expect } from 'vitest';
import { backfillFromMajor } from '../data/loader.js';
import type { ComponentData, MetadataStore } from '../types.js';

describe('backfillFromMajor', () => {
  it('backfills descriptions without copying major-version API data', () => {
    const comp: ComponentData = { name: 'TestComp', category: 'test', description: '', props: [] };
    const majorStore: MetadataStore = {
      version: '5', majorVersion: 'v5',
      components: [{
        name: 'TestComp', category: 'test', description: 'Test', descriptionZh: '测试',
        props: [{ name: 'alpha', type: 'string', default: '-' }],
        subComponentProps: { 'TestComp.Sub': [{ name: 'beta', type: 'number', default: '0' }] },
      }],
    };

    backfillFromMajor(comp, majorStore);
    expect(comp.props).toEqual([]);
    expect(comp.subComponentProps).toBeUndefined();
    expect(comp.description).toBe('Test');
    expect(comp.descriptionZh).toBe('测试');
  });

  it('does not overwrite existing props', () => {
    const comp: ComponentData = {
      name: 'TestComp', category: 'test', description: '',
      props: [{ name: 'existing', type: 'string', default: '-' }],
    };
    const majorStore: MetadataStore = {
      version: '5', majorVersion: 'v5',
      components: [{ name: 'TestComp', category: 'test', description: 'Major', props: [{ name: 'alpha', type: 'string', default: '-' }] }],
    };

    backfillFromMajor(comp, majorStore);
    expect(comp.props.length).toBe(1);
    expect(comp.props[0].name).toBe('existing');
    expect(comp.description).toBe('Major'); // description backfilled
  });

  it('does not overwrite existing description or descriptionZh', () => {
    const comp: ComponentData = {
      name: 'TestComp', category: 'test',
      description: 'Existing', descriptionZh: '现有',
      props: [],
    };
    const majorStore: MetadataStore = {
      version: '5', majorVersion: 'v5',
      components: [{ name: 'TestComp', category: 'test', description: 'Major', descriptionZh: '主要', props: [{ name: 'x', type: 'string', default: '-' }] }],
    };

    backfillFromMajor(comp, majorStore);
    expect(comp.description).toBe('Existing');
    expect(comp.descriptionZh).toBe('现有');
  });

  it('backfills descriptionZh independently when description exists', () => {
    const comp: ComponentData = {
      name: 'TestComp', category: 'test',
      description: 'Existing', descriptionZh: '',
      props: [{ name: 'x', type: 'string', default: '-' }],
    };
    const majorStore: MetadataStore = {
      version: '5', majorVersion: 'v5',
      components: [{ name: 'TestComp', category: 'test', description: 'Major', descriptionZh: '主要', props: [] }],
    };

    backfillFromMajor(comp, majorStore);
    expect(comp.description).toBe('Existing');
    expect(comp.descriptionZh).toBe('主要');
  });

  it('does nothing when major store has no matching component', () => {
    const comp: ComponentData = { name: 'Nonexistent', category: 'test', description: '', props: [] };
    const majorStore: MetadataStore = {
      version: '5', majorVersion: 'v5',
      components: [{ name: 'Other', category: 'test', description: 'Other', props: [{ name: 'x', type: 'string', default: '-' }] }],
    };

    backfillFromMajor(comp, majorStore);
    expect(comp.props.length).toBe(0);
    expect(comp.description).toBe('');
  });
});
