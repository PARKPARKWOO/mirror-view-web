import { describe, expect, it } from 'vitest';

import { extractModuleSpecifiers, scanCbtImportGraph } from '../test/cbtImportGraph';

describe('CBT production import graph', () => {
  it('does not import legacy Career JWT modules from the CBT entry graph', () => {
    const graph = scanCbtImportGraph();

    expect(graph.visited).toEqual(
      expect.arrayContaining([
        'src/main.tsx',
        'src/index.css',
        'src/App.tsx',
        'src/app/router.tsx',
        'src/features/cbt/shell/CbtLayout.tsx',
        'src/features/cbt/catalog/CatalogPage.tsx',
      ]),
    );
    expect(graph.violations).toEqual([]);
  });

  it('detects an actual legacy JWT entry when it is used as a graph root', () => {
    expect(scanCbtImportGraph('src/contexts/AuthContext.tsx').violations).toContain(
      'src/contexts/AuthContext.tsx',
    );
  });

  it('parses side-effect imports, re-exports, and literal dynamic imports', () => {
    expect(
      extractModuleSpecifiers(`
        import './side-effect';
        export { legacy } from './re-export';
        void import('./dynamic');
      `),
    ).toEqual(['./side-effect', './re-export', './dynamic']);
  });
});
