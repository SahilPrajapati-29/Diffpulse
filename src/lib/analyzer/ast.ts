import { parse as babelParse, type ParserPlugin } from '@babel/parser';
import type { FunctionSymbol } from '../../types/graph.ts';

export interface ImportStatementInfo {
  specifier: string;
  line: number;
  kind: 'import' | 'reexport' | 'require' | 'dynamic';
  importedNames: string[];
}

export interface FileAstSummary {
  filePath: string;
  functions: FunctionSymbol[];
  imports: ImportStatementInfo[];
  exportedNames: string[];
  dynamicImports: Array<{ specifier: string; line: number }>;
  parseError?: string;
}

const SUPPORTED_EXT_RE = /\.(ts|tsx|js|jsx|mts|cts|mjs|cjs)$/i;

export function isSupportedSourceFile(filePath: string): boolean {
  if (filePath.endsWith('.d.ts')) return false;
  return SUPPORTED_EXT_RE.test(filePath);
}

interface AstNode {
  type: string;
  start?: number | null;
  end?: number | null;
  loc?: {
    start: { line: number; column: number };
    end: { line: number; column: number };
  } | null;
  [key: string]: unknown;
}

export function parseSourceAst(filePath: string, sourceCode: string): AstNode | null {
  const lower = filePath.toLowerCase();
  const plugins: ParserPlugin[] = ['decorators-legacy'];
  const isTs =
    lower.endsWith('.ts') ||
    lower.endsWith('.tsx') ||
    lower.endsWith('.mts') ||
    lower.endsWith('.cts');
  const isJsx =
    lower.endsWith('.tsx') ||
    lower.endsWith('.jsx') ||
    lower.endsWith('.js') ||
    lower.endsWith('.mjs');

  if (isTs) plugins.push('typescript');
  if (isJsx) plugins.push('jsx');

  try {
    return babelParse(sourceCode, {
      sourceType: 'unambiguous',
      errorRecovery: true,
      allowReturnOutsideFunction: true,
      allowImportExportEverywhere: true,
      plugins,
    }) as unknown as AstNode;
  } catch {
    return null;
  }
}

export function walkAst(node: unknown, visitor: (n: AstNode) => boolean | void): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walkAst(item, visitor);
    return;
  }
  const astNode = node as AstNode;
  if (typeof astNode.type !== 'string') return;
  const shouldStop = visitor(astNode);
  if (shouldStop === false) return;

  for (const [key, val] of Object.entries(astNode)) {
    if (key === 'loc' || key === 'tokens' || key === 'comments' || key === 'extra') continue;
    if (val && typeof val === 'object') {
      walkAst(val, visitor);
    }
  }
}

function sliceCode(sourceCode: string, node: AstNode): string {
  if (typeof node.start === 'number' && typeof node.end === 'number') {
    return sourceCode.slice(node.start, node.end);
  }
  return '';
}

function getPropertyName(keyNode: AstNode | undefined, sourceCode: string): string {
  if (!keyNode) return 'anonymous';
  if (keyNode.type === 'Identifier' && typeof keyNode.name === 'string') return keyNode.name;
  if (keyNode.type === 'StringLiteral' && typeof keyNode.value === 'string') return keyNode.value;
  return sliceCode(sourceCode, keyNode) || 'anonymous';
}

function buildSignature(
  name: string,
  params: unknown,
  returnType: AstNode | undefined,
  isAsync: boolean,
  sourceCode: string
): string {
  const paramList = Array.isArray(params)
    ? (params as AstNode[])
        .map((p) => sliceCode(sourceCode, p).replace(/\s+/g, ' ').trim())
        .join(', ')
    : '';
  const ret = returnType
    ? sliceCode(sourceCode, returnType).replace(/\s+/g, ' ').trim()
    : '';
  const raw = `${isAsync ? 'async ' : ''}${name}(${paramList})${ret}`;
  return raw.length > 180 ? raw.slice(0, 177) + '...' : raw;
}

function collectDirectCalls(bodyNode: unknown, sourceCode: string): string[] {
  const calls = new Set<string>();
  walkAst(bodyNode, (node) => {
    if (
      node !== bodyNode &&
      (node.type === 'FunctionDeclaration' ||
        node.type === 'FunctionExpression' ||
        node.type === 'ArrowFunctionExpression' ||
        node.type === 'ClassMethod' ||
        node.type === 'ObjectMethod')
    ) {
      return false; // do not traverse nested function bodies
    }

    if (node.type === 'CallExpression') {
      const callee = node.callee as AstNode | undefined;
      if (callee?.type === 'Identifier' && typeof callee.name === 'string') {
        calls.add(callee.name);
      } else if (callee?.type === 'MemberExpression') {
        const obj = callee.object as AstNode | undefined;
        const prop = callee.property as AstNode | undefined;
        const propName =
          prop?.type === 'Identifier' && typeof prop.name === 'string' ? prop.name : null;
        if (propName) {
          const leftText = obj ? sliceCode(sourceCode, obj).trim() : '';
          if (leftText) calls.add(`${leftText}.${propName}`);
          calls.add(propName);
        }
      }
    }
  });
  return Array.from(calls);
}

/**
 * Extracts functions, classes/methods, constructors, arrow/function expressions, nested functions,
 * imports, re-exports, dynamic imports, and call sites using a full JS/JSX/TS/TSX AST parser
 * without executing repository code.
 */
export function extractFileAst(filePath: string, sourceCode: string): FileAstSummary {
  const ast = parseSourceAst(filePath, sourceCode);
  if (!ast) {
    return {
      filePath,
      functions: [],
      imports: [],
      exportedNames: [],
      dynamicImports: [],
      parseError: 'Unable to parse file syntax.',
    };
  }

  const functions: FunctionSymbol[] = [];
  const imports: ImportStatementInfo[] = [];
  const exportedNames = new Set<string>();
  const dynamicImports: Array<{ specifier: string; line: number }> = [];
  const idCounter = new Map<string, number>();

  function allocateId(qualifiedName: string): string {
    const base = `${filePath}::${qualifiedName}`;
    const prev = idCounter.get(base) ?? 0;
    idCounter.set(base, prev + 1);
    return prev === 0 ? base : `${base}#${prev + 1}`;
  }

  function visit(node: unknown, scopeStack: string[], parentExported = false): void {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, scopeStack, parentExported);
      return;
    }

    const n = node as AstNode;
    if (typeof n.type !== 'string') return;
    const startLine = n.loc?.start.line ?? 1;
    const endLine = n.loc?.end.line ?? startLine;

    // Import declarations
    if (n.type === 'ImportDeclaration') {
      const src = n.source as AstNode | undefined;
      if (src?.type === 'StringLiteral' && typeof src.value === 'string') {
        const importedNames: string[] = [];
        const specifiers = Array.isArray(n.specifiers) ? (n.specifiers as AstNode[]) : [];
        for (const sp of specifiers) {
          if (sp.type === 'ImportDefaultSpecifier') {
            const local = sp.local as AstNode | undefined;
            if (typeof local?.name === 'string') importedNames.push(local.name);
          } else if (sp.type === 'ImportSpecifier') {
            const imported = sp.imported as AstNode | undefined;
            if (typeof imported?.name === 'string') importedNames.push(imported.name);
          } else if (sp.type === 'ImportNamespaceSpecifier') {
            const local = sp.local as AstNode | undefined;
            if (typeof local?.name === 'string') importedNames.push(`* as ${local.name}`);
          }
        }
        imports.push({
          specifier: src.value,
          line: startLine,
          kind: 'import',
          importedNames,
        });
      }
      return;
    }

    // Export named declaration
    if (n.type === 'ExportNamedDeclaration') {
      const src = n.source as AstNode | undefined;
      const specifiers = Array.isArray(n.specifiers) ? (n.specifiers as AstNode[]) : [];
      const names: string[] = [];
      for (const sp of specifiers) {
        const exported = sp.exported as AstNode | undefined;
        if (typeof exported?.name === 'string') {
          names.push(exported.name);
          exportedNames.add(exported.name);
        }
      }
      if (src?.type === 'StringLiteral' && typeof src.value === 'string') {
        imports.push({
          specifier: src.value,
          line: startLine,
          kind: 'reexport',
          importedNames: names,
        });
      }
      if (n.declaration) {
        visit(n.declaration, scopeStack, true);
      }
      return;
    }

    // Export all declaration: export * from './x'
    if (n.type === 'ExportAllDeclaration') {
      const src = n.source as AstNode | undefined;
      if (src?.type === 'StringLiteral' && typeof src.value === 'string') {
        imports.push({
          specifier: src.value,
          line: startLine,
          kind: 'reexport',
          importedNames: [],
        });
      }
      return;
    }

    // Export default declaration
    if (n.type === 'ExportDefaultDeclaration') {
      const decl = n.declaration as AstNode | undefined;
      if (decl && (decl.type === 'ArrowFunctionExpression' || decl.type === 'FunctionExpression')) {
        const fnName = 'default';
        exportedNames.add(fnName);
        const qualifiedName = [...scopeStack, fnName].join('.');
        functions.push({
          id: allocateId(qualifiedName),
          name: fnName,
          qualifiedName,
          filePath,
          startLine,
          endLine,
          exported: true,
          signature: buildSignature(
            fnName,
            decl.params,
            decl.returnType as AstNode | undefined,
            Boolean(decl.async),
            sourceCode
          ),
          calls: collectDirectCalls(decl.body, sourceCode),
        });
        visit(decl.body, [...scopeStack, fnName], false);
        return;
      }
      if (decl) visit(decl, scopeStack, true);
      return;
    }

    // Dynamic import() & require()
    if (n.type === 'CallExpression') {
      const callee = n.callee as AstNode | undefined;
      const args = Array.isArray(n.arguments) ? (n.arguments as AstNode[]) : [];
      if (callee?.type === 'Import' && args[0]) {
        const arg = args[0];
        if (arg.type === 'StringLiteral' && typeof arg.value === 'string') {
          imports.push({ specifier: arg.value, line: startLine, kind: 'dynamic', importedNames: [] });
          dynamicImports.push({ specifier: arg.value, line: startLine });
        } else {
          dynamicImports.push({ specifier: sliceCode(sourceCode, arg), line: startLine });
        }
      } else if (callee?.type === 'Identifier' && callee.name === 'require' && args.length === 1) {
        const arg = args[0];
        if (arg.type === 'StringLiteral' && typeof arg.value === 'string') {
          imports.push({ specifier: arg.value, line: startLine, kind: 'require', importedNames: [] });
        } else {
          dynamicImports.push({ specifier: sliceCode(sourceCode, arg), line: startLine });
        }
      }
    }

    // Class declaration / expression
    if (n.type === 'ClassDeclaration' || n.type === 'ClassExpression') {
      const idNode = n.id as AstNode | undefined;
      const className = typeof idNode?.name === 'string' ? idNode.name : 'AnonymousClass';
      if (parentExported && typeof idNode?.name === 'string') {
        exportedNames.add(className);
      }
      visit(n.body, [...scopeStack, className], parentExported);
      return;
    }

    // Class method / constructor
    if (n.type === 'ClassMethod') {
      const methodName =
        n.kind === 'constructor'
          ? 'constructor'
          : getPropertyName(n.key as AstNode | undefined, sourceCode);
      const qualifiedName = [...scopeStack, methodName].join('.');
      functions.push({
        id: allocateId(qualifiedName),
        name: methodName,
        qualifiedName,
        filePath,
        startLine,
        endLine,
        exported: parentExported,
        signature: buildSignature(
          methodName,
          n.params,
          n.returnType as AstNode | undefined,
          Boolean(n.async),
          sourceCode
        ),
        calls: collectDirectCalls(n.body, sourceCode),
      });
      visit(n.body, [...scopeStack, methodName], false);
      return;
    }

    // Class property arrow/function expression
    if (n.type === 'ClassProperty') {
      const val = n.value as AstNode | undefined;
      if (val && (val.type === 'ArrowFunctionExpression' || val.type === 'FunctionExpression')) {
        const propName = getPropertyName(n.key as AstNode | undefined, sourceCode);
        const qualifiedName = [...scopeStack, propName].join('.');
        functions.push({
          id: allocateId(qualifiedName),
          name: propName,
          qualifiedName,
          filePath,
          startLine,
          endLine,
          exported: parentExported,
          signature: buildSignature(
            propName,
            val.params,
            val.returnType as AstNode | undefined,
            Boolean(val.async),
            sourceCode
          ),
          calls: collectDirectCalls(val.body, sourceCode),
        });
        visit(val.body, [...scopeStack, propName], false);
        return;
      }
    }

    // Function declaration
    if (n.type === 'FunctionDeclaration') {
      const idNode = n.id as AstNode | undefined;
      const fnName = typeof idNode?.name === 'string' ? idNode.name : 'default';
      if (parentExported) exportedNames.add(fnName);
      const qualifiedName = [...scopeStack, fnName].join('.');
      functions.push({
        id: allocateId(qualifiedName),
        name: fnName,
        qualifiedName,
        filePath,
        startLine,
        endLine,
        exported: parentExported,
        signature: buildSignature(
          fnName,
          n.params,
          n.returnType as AstNode | undefined,
          Boolean(n.async),
          sourceCode
        ),
        calls: collectDirectCalls(n.body, sourceCode),
      });
      visit(n.body, [...scopeStack, fnName], false);
      return;
    }

    // Variable declaration: const foo = () => ...
    if (n.type === 'VariableDeclaration') {
      const decls = Array.isArray(n.declarations) ? (n.declarations as AstNode[]) : [];
      for (const decl of decls) {
        const idNode = decl.id as AstNode | undefined;
        const init = decl.init as AstNode | undefined;
        if (idNode?.type === 'Identifier' && typeof idNode.name === 'string') {
          const varName = idNode.name;
          if (parentExported) exportedNames.add(varName);
          if (
            init &&
            (init.type === 'ArrowFunctionExpression' || init.type === 'FunctionExpression')
          ) {
            const qualifiedName = [...scopeStack, varName].join('.');
            const dStart = decl.loc?.start.line ?? startLine;
            const dEnd = decl.loc?.end.line ?? endLine;
            functions.push({
              id: allocateId(qualifiedName),
              name: varName,
              qualifiedName,
              filePath,
              startLine: dStart,
              endLine: dEnd,
              exported: parentExported,
              signature: buildSignature(
                varName,
                init.params,
                init.returnType as AstNode | undefined,
                Boolean(init.async),
                sourceCode
              ),
              calls: collectDirectCalls(init.body, sourceCode),
            });
            visit(init.body, [...scopeStack, varName], false);
            continue;
          }
        }
        visit(decl, scopeStack, false);
      }
      return;
    }

    for (const [key, val] of Object.entries(n)) {
      if (key === 'loc' || key === 'tokens' || key === 'comments' || key === 'extra') continue;
      if (val && typeof val === 'object') {
        visit(val, scopeStack, false);
      }
    }
  }

  visit(ast, [], false);

  return {
    filePath,
    functions,
    imports,
    exportedNames: Array.from(exportedNames),
    dynamicImports,
  };
}
