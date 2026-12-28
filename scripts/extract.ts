#!/usr/bin/env node

/**
 * Extract antd component metadata from source into a MetadataStore JSON file.
 *
 * Usage:
 *   npx tsx scripts/extract.ts --antd-dir ~/Projects/ant-design --output data/v6.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { extractComponents } from './extractors/components.js';
import { addApiHistory } from './extractors/api-history.js';
import { extractComponentApis } from './extractors/props.js';
import { extractDemos } from './extractors/demos.js';
import { extractTokens } from './extractors/tokens.js';
import { extractSemantic } from './extractors/semantic.js';
import { extractChangelog } from './extractors/changelog.js';
import { extractFaq } from './extractors/faq.js';
import { parseFrontMatter } from './utils/frontMatter.js';
import type { MetadataStore, ComponentData } from '../src/types.js';

function parseArgs(args: string[]) {
  let antdDir = '';
  let output = '';
  let apiVersions: string[] | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--antd-dir' && args[i + 1]) {
      antdDir = args[++i];
    } else if (args[i] === '--api-tags' && args[i + 1]) {
      apiVersions = args[++i].split(',');
    } else if (args[i] === '--output' && args[i + 1]) {
      output = args[++i];
    }
  }

  if (!antdDir) {
    console.error('Usage: tsx scripts/extract.ts --antd-dir <path> --output <file>');
    process.exit(1);
  }

  // Resolve paths
  antdDir = path.resolve(antdDir);
  output = output ? path.resolve(output) : '';

  // Verify antd directory exists
  if (!fs.existsSync(path.join(antdDir, 'components'))) {
    console.error(`Error: ${antdDir}/components not found. Is this an antd source directory?`);
    process.exit(1);
  }

  return { antdDir, output, apiVersions };
}

function getAntdVersion(antdDir: string): string {
  const pkgPath = path.join(antdDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    return pkg.version || '';
  }
  return '';
}

function getMajorVersion(version: string): string {
  const major = version.split('.')[0];
  return `v${major}`;
}

function main() {
  const { antdDir, output, apiVersions } = parseArgs(process.argv.slice(2));
  const version = getAntdVersion(antdDir);
  const majorVersion = getMajorVersion(version);

  console.log(`Extracting metadata from ${antdDir} (antd v${version})...`);

  const { componentTokens, globalTokens } = extractTokens(antdDir);

  // 1. Discover all components
  const componentMetas = extractComponents(antdDir);
  console.log(`Found ${componentMetas.length} components`);

  // 2. Build full ComponentData for each
  const dirs = new Map(componentMetas.map(meta => [meta.name, meta.dirName]));
  const apis = extractComponentApis(antdDir, dirs);
  const components: ComponentData[] = componentMetas.map((meta) => {
    const { props, subComponentProps } = apis.get(meta.name)!;
    const demos = extractDemos(antdDir, meta.dirName, majorVersion);
    const tokens = componentTokens.get(meta.name);
    const semantic = extractSemantic(antdDir, meta.dirName);
    const faq = extractFaq(antdDir, meta.dirName);

    const hasSubComponentProps = Object.keys(subComponentProps).length > 0;

    // Bundle raw markdown docs for `antd doc` command
    const enDocPath = path.join(antdDir, 'components', meta.dirName, 'index.en-US.md');
    const zhDocPath = path.join(antdDir, 'components', meta.dirName, 'index.zh-CN.md');
    const doc = fs.existsSync(enDocPath) ? parseFrontMatter(fs.readFileSync(enDocPath, 'utf-8')).content : undefined;
    const docZh = fs.existsSync(zhDocPath) ? parseFrontMatter(fs.readFileSync(zhDocPath, 'utf-8')).content : undefined;

    const component: ComponentData = {
      name: meta.name,
      nameZh: meta.nameZh || undefined,
      category: meta.category,
      categoryZh: meta.categoryZh || undefined,
      description: meta.description,
      descriptionZh: meta.descriptionZh || undefined,
      whenToUse: meta.whenToUse || undefined,
      whenToUseZh: meta.whenToUseZh || undefined,
      props,
      demos: demos.length > 0 ? demos : undefined,
      tokens: tokens?.length ? tokens : undefined,
      semanticStructure: semantic.length > 0 ? semantic : undefined,
      faq: faq.length > 0 ? faq : undefined,
      subComponents: meta.subComponents.length > 0 ? meta.subComponents : undefined,
      subComponentProps: hasSubComponentProps ? subComponentProps : undefined,
      doc: doc || undefined,
      docZh: docZh || undefined,
    };

    return component;
  });

  if (apiVersions) {
    addApiHistory(antdDir, components, dirs, apiVersions.slice(0, -1).reverse());
  }

  // 4. Extract changelog
  const changelog = extractChangelog(antdDir);

  // 5. Build final MetadataStore
  const store: MetadataStore = {
    version,
    majorVersion,
    apiVersions,
    components,
    globalTokens: globalTokens.length > 0 ? globalTokens : undefined,
    changelog: changelog.length > 0 ? changelog : undefined,
  };

  // 6. Validate: components with API docs but no props are likely extraction bugs
  // Exclude components that have subComponentProps (e.g. Grid→Row/Col, Typography→Text/Title/Paragraph)
  const suspicious = components.filter(c => c.props.length === 0 && !c.subComponentProps && c.doc?.includes('## API'));
  if (suspicious.length > 0) {
    console.error(`\nError: ${suspicious.length} component(s) have API docs but no extracted props:`);
    suspicious.forEach(c => console.error(`  - ${c.name}`));
    console.error('This usually means the API table header was not recognized. Check the extraction logs above.');
    process.exit(1);
  }

  // 7. Output
  const json = JSON.stringify(store, null, 2);

  if (output) {
    // Ensure output directory exists
    const dir = path.dirname(output);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(output, json + '\n');
    console.log(`Written to ${output}`);

    // Print stats
    console.log(`  Components: ${components.length}`);
    console.log(`  Global tokens: ${globalTokens.length}`);
    console.log(`  Changelog entries: ${changelog.length}`);
    const totalProps = components.reduce((sum, c) => sum + c.props.length, 0);
    const totalDemos = components.reduce((sum, c) => sum + (c.demos?.length || 0), 0);
    console.log(`  Total props: ${totalProps}`);
    console.log(`  Total demos: ${totalDemos}`);
  } else {
    process.stdout.write(json + '\n');
  }
}

main();
