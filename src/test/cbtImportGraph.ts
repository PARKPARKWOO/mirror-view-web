import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, relative, resolve } from 'node:path';
import ts from 'typescript';

const projectRoot = process.cwd();
const sourceRoot = resolve(projectRoot, 'src');
const forbiddenRoots = [
  resolve(sourceRoot, 'axiosInstance.ts'),
  resolve(sourceRoot, 'contexts/AuthContext.tsx'),
  resolve(sourceRoot, 'components'),
  resolve(sourceRoot, 'services/userService.ts'),
];

type ImportGraphScan = Readonly<{
  visited: readonly string[];
  violations: readonly string[];
}>;

export function scanCbtImportGraph(entry = 'src/main.tsx'): ImportGraphScan {
  const visited = new Set<string>();
  const pending = [resolve(projectRoot, entry)];
  const violations = new Set<string>();

  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined || visited.has(current)) continue;
    visited.add(current);

    if (isForbidden(current)) violations.add(relative(projectRoot, current));

    const source = readFileSync(current, 'utf8');
    for (const specifier of extractModuleSpecifiers(source)) {
      const dependency = resolveDependency(current, specifier);
      if (dependency === undefined) continue;
      if (isForbidden(dependency)) {
        violations.add(`${relative(projectRoot, current)} -> ${relative(projectRoot, dependency)}`);
      }
      if (!dependency.includes('.test.') && !dependency.includes('.spec.')) pending.push(dependency);
    }
  }

  return {
    visited: [...visited].map((file) => relative(projectRoot, file)).sort(),
    violations: [...violations].sort(),
  };
}

function isForbidden(file: string): boolean {
  return forbiddenRoots.some((root) => file === root || file.startsWith(`${root}/`));
}

export function extractModuleSpecifiers(source: string): string[] {
  const sourceFile = ts.createSourceFile('import-graph.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const specifiers: string[] = [];

  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined) {
      if (ts.isStringLiteralLike(node.moduleSpecifier) && node.moduleSpecifier.text.startsWith('.')) {
        specifiers.push(node.moduleSpecifier.text);
      }
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteralLike(node.arguments[0]) &&
      node.arguments[0].text.startsWith('.')
    ) {
      specifiers.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return specifiers;
}

function resolveDependency(importer: string, specifier: string): string | undefined {
  const unresolved = resolve(dirname(importer), specifier);
  const candidates = extname(unresolved)
    ? [unresolved]
    : [
        `${unresolved}.ts`,
        `${unresolved}.tsx`,
        `${unresolved}.js`,
        `${unresolved}.jsx`,
        resolve(unresolved, 'index.ts'),
        resolve(unresolved, 'index.tsx'),
      ];
  return candidates.find(existsSync);
}
