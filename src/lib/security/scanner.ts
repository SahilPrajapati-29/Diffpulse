import type { SecurityFinding } from '../../types/finding.ts';
import { parseSourceAst, walkAst } from '../analyzer/ast.ts';
import { detectSecretPatternsInLine, redactSecrets } from './secrets.ts';

const SQL_KEYWORD_RE = /\b(SELECT|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/i;
const SHELL_FN_NAMES = new Set(['exec', 'execSync', 'spawn', 'spawnSync']);
const SENSITIVE_LOG_RE =
  /\b(password|passwd|secret|apiKey|api_key|token|privateKey|authorization|creditCard)\b/i;

interface AstNode {
  type: string;
  start?: number | null;
  end?: number | null;
  loc?: { start: { line: number } } | null;
  [key: string]: unknown;
}

function sliceNode(sourceCode: string, node: AstNode | undefined): string {
  if (!node || typeof node.start !== 'number' || typeof node.end !== 'number') return '';
  return sourceCode.slice(node.start, node.end);
}

function getRedactedSnippet(sourceCode: string, lineNumber: number): string {
  const lines = sourceCode.split(/\r?\n/);
  const raw = (lines[lineNumber - 1] ?? '').trim();
  const redacted = redactSecrets(raw);
  return redacted.length > 160 ? redacted.slice(0, 157) + '...' : redacted;
}

/**
 * Runs deterministic static security rules SEC-001 through SEC-011 on a single JS/TS source file.
 * Uses regex/entropy for secrets and AST pattern inspection for suspicious code constructs.
 */
export function scanSourceSecurity(
  filePath: string,
  sourceCode: string
): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const seenKeys = new Set<string>();

  function pushFinding(f: Omit<SecurityFinding, 'id'>) {
    const key = `${f.ruleId}:${f.filePath}:${f.line}:${f.title}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    findings.push({
      ...f,
      id: `${f.ruleId}-${f.filePath}-${f.line}-${findings.length + 1}`,
      evidence: redactSecrets(f.evidence),
    });
  }

  // 1. Line-based secret detection (SEC-001, SEC-002, SEC-003)
  const lines = sourceCode.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    const lineNo = i + 1;
    const secretHits = detectSecretPatternsInLine(lineText);
    for (const hit of secretHits) {
      pushFinding({
        ruleId: hit.ruleId,
        severity: hit.severity,
        confidence: hit.confidence,
        title: hit.title,
        description: hit.description,
        filePath,
        line: lineNo,
        evidence:
          hit.ruleId === 'SEC-002'
            ? '[REDACTED_PRIVATE_KEY]'
            : redactSecrets(lineText.trim()) || '[REDACTED_SECRET]',
        recommendation: hit.recommendation,
        source: 'static',
      });
    }
  }

  // 2. AST-based security rules (SEC-004 through SEC-011)
  const ast = parseSourceAst(filePath, sourceCode);
  if (!ast) return findings;

  walkAst(ast, (node) => {
    const line = node.loc?.start.line ?? 1;

    // SEC-004: eval()
    if (node.type === 'CallExpression') {
      const callee = node.callee as AstNode | undefined;
      if (callee?.type === 'Identifier' && callee.name === 'eval') {
        pushFinding({
          ruleId: 'SEC-004',
          severity: 'medium',
          confidence: 'high',
          title: 'Dynamic code execution via eval()',
          description:
            'Calling eval() executes arbitrary JavaScript strings and introduces code-injection risk if input is untrusted.',
          filePath,
          line,
          evidence: getRedactedSnippet(sourceCode, line),
          recommendation:
            'Replace eval() with safe JSON parsing, explicit lookup maps, or a sandboxed expression parser.',
          source: 'static',
        });
      }
    }

    // SEC-005: Dynamic Function() construction
    if (node.type === 'NewExpression' || node.type === 'CallExpression') {
      const callee = node.callee as AstNode | undefined;
      if (callee?.type === 'Identifier' && callee.name === 'Function') {
        pushFinding({
          ruleId: 'SEC-005',
          severity: 'medium',
          confidence: 'high',
          title: 'Dynamic Function() constructor',
          description:
            'Constructing functions dynamically from strings behaves similarly to eval() and weakens static safety guarantees.',
          filePath,
          line,
          evidence: getRedactedSnippet(sourceCode, line),
          recommendation:
            'Refactor to statically defined functions or a declarative rule evaluator.',
          source: 'static',
        });
      }
    }

    // SEC-006: SQL query interpolation (TemplateLiteral or + BinaryExpression)
    if (node.type === 'TemplateLiteral') {
      const expressions = Array.isArray(node.expressions) ? node.expressions : [];
      if (expressions.length > 0 && SQL_KEYWORD_RE.test(sliceNode(sourceCode, node))) {
        pushFinding({
          ruleId: 'SEC-006',
          severity: 'high',
          confidence: 'medium',
          title: 'Potential SQL query interpolation',
          description:
            'A template literal containing SQL keywords interpolates runtime expressions directly into the query string.',
          filePath,
          line,
          evidence: getRedactedSnippet(sourceCode, line),
          recommendation:
            'Use parameterized queries or an ORM query builder instead of interpolating values into SQL strings.',
          source: 'static',
        });
      }
    }

    if (node.type === 'BinaryExpression' && node.operator === '+') {
      const left = node.left as AstNode | undefined;
      const right = node.right as AstNode | undefined;
      if (
        left?.type === 'StringLiteral' &&
        typeof left.value === 'string' &&
        SQL_KEYWORD_RE.test(left.value) &&
        right?.type !== 'StringLiteral'
      ) {
        pushFinding({
          ruleId: 'SEC-006',
          severity: 'high',
          confidence: 'medium',
          title: 'Potential SQL query string concatenation',
          description:
            'A SQL query string is concatenated with a dynamic expression, which can enable SQL injection.',
          filePath,
          line,
          evidence: getRedactedSnippet(sourceCode, line),
          recommendation:
            'Bind parameters using placeholders ($1, ?) or typed ORM methods rather than string concatenation.',
          source: 'static',
        });
      }
    }

    // SEC-007: Dynamic shell command construction
    if (node.type === 'CallExpression') {
      const callee = node.callee as AstNode | undefined;
      let fnName: string | null = null;
      if (callee?.type === 'Identifier' && typeof callee.name === 'string') {
        fnName = callee.name;
      } else if (callee?.type === 'MemberExpression') {
        const prop = callee.property as AstNode | undefined;
        if (prop?.type === 'Identifier' && typeof prop.name === 'string') {
          fnName = prop.name;
        }
      }

      const args = Array.isArray(node.arguments) ? (node.arguments as AstNode[]) : [];
      if (fnName && SHELL_FN_NAMES.has(fnName) && args.length > 0) {
        const firstArg = args[0];
        const isDynamicArg =
          (firstArg.type === 'TemplateLiteral' &&
            Array.isArray(firstArg.expressions) &&
            firstArg.expressions.length > 0) ||
          firstArg.type === 'BinaryExpression' ||
          firstArg.type === 'Identifier';

        const hasShellTrue = args.some((a) => {
          if (a.type !== 'ObjectExpression' || !Array.isArray(a.properties)) return false;
          return (a.properties as AstNode[]).some((p) => {
            if (p.type !== 'ObjectProperty') return false;
            const k = p.key as AstNode | undefined;
            const v = p.value as AstNode | undefined;
            return (
              k?.type === 'Identifier' &&
              k.name === 'shell' &&
              v?.type === 'BooleanLiteral' &&
              v.value === true
            );
          });
        });

        if (isDynamicArg || hasShellTrue) {
          pushFinding({
            ruleId: 'SEC-007',
            severity: 'high',
            confidence: hasShellTrue || firstArg.type === 'TemplateLiteral' ? 'high' : 'medium',
            title: 'Dynamic shell command construction',
            description: `Call to ${fnName}() uses dynamic command text or shell execution, risking command injection.`,
            filePath,
            line,
            evidence: getRedactedSnippet(sourceCode, line),
            recommendation:
              'Use execFile/spawn with shell: false and pass validated arguments as a fixed array.',
            source: 'static',
          });
        }
      }
    }

    // SEC-008: Disabled TLS verification
    if (node.type === 'ObjectProperty') {
      const k = node.key as AstNode | undefined;
      const v = node.value as AstNode | undefined;
      if (
        k?.type === 'Identifier' &&
        k.name === 'rejectUnauthorized' &&
        v?.type === 'BooleanLiteral' &&
        v.value === false
      ) {
        pushFinding({
          ruleId: 'SEC-008',
          severity: 'high',
          confidence: 'high',
          title: 'Disabled TLS certificate verification',
          description:
            'Setting rejectUnauthorized: false disables TLS certificate validation and exposes connections to MITM attacks.',
          filePath,
          line,
          evidence: getRedactedSnippet(sourceCode, line),
          recommendation:
            'Remove rejectUnauthorized: false and configure trusted CA certificates properly.',
          source: 'static',
        });
      }
    }

    if (node.type === 'AssignmentExpression' && node.operator === '=') {
      const leftText = sliceNode(sourceCode, node.left as AstNode | undefined);
      const rightText = sliceNode(sourceCode, node.right as AstNode | undefined);
      if (
        leftText.includes('NODE_TLS_REJECT_UNAUTHORIZED') &&
        /['"`]?0['"`]?/.test(rightText)
      ) {
        pushFinding({
          ruleId: 'SEC-008',
          severity: 'high',
          confidence: 'high',
          title: 'Process-wide TLS verification disabled',
          description:
            'Assigning NODE_TLS_REJECT_UNAUTHORIZED = "0" disables TLS verification across the entire Node.js runtime.',
          filePath,
          line,
          evidence: getRedactedSnippet(sourceCode, line),
          recommendation:
            'Do not disable global TLS verification; configure proper certificate bundles instead.',
          source: 'static',
        });
      }

      // SEC-009: innerHTML / outerHTML assignment
      const left = node.left as AstNode | undefined;
      if (left?.type === 'MemberExpression') {
        const prop = left.property as AstNode | undefined;
        if (
          prop?.type === 'Identifier' &&
          (prop.name === 'innerHTML' || prop.name === 'outerHTML')
        ) {
          pushFinding({
            ruleId: 'SEC-009',
            severity: 'medium',
            confidence: 'medium',
            title: `Potential unsafe ${prop.name} assignment`,
            description:
              'Direct HTML assignment can introduce Cross-Site Scripting (XSS) if untrusted data reaches the DOM sink.',
            filePath,
            line,
            evidence: getRedactedSnippet(sourceCode, line),
            recommendation:
              'Use textContent or safe framework bindings, or sanitize HTML explicitly with a vetted sanitizer.',
            source: 'static',
          });
        }
      }
    }

    // SEC-009: dangerouslySetInnerHTML JSX attribute
    if (node.type === 'JSXAttribute') {
      const nameNode = node.name as AstNode | undefined;
      if (nameNode?.type === 'JSXIdentifier' && nameNode.name === 'dangerouslySetInnerHTML') {
        pushFinding({
          ruleId: 'SEC-009',
          severity: 'medium',
          confidence: 'medium',
          title: 'Potential unsafe dangerouslySetInnerHTML usage',
          description:
            'Rendering raw HTML via dangerouslySetInnerHTML bypasses React escaping and can cause XSS if unsanitized.',
          filePath,
          line,
          evidence: getRedactedSnippet(sourceCode, line),
          recommendation:
            'Render structured JSX elements instead, or sanitize untrusted HTML strictly before rendering.',
          source: 'static',
        });
      }
    }

    // SEC-010: Weak cryptographic hash (md5 / sha1)
    if (node.type === 'CallExpression') {
      const callee = node.callee as AstNode | undefined;
      const calleeText = sliceNode(sourceCode, callee);
      const args = Array.isArray(node.arguments) ? (node.arguments as AstNode[]) : [];
      if (
        (calleeText === 'createHash' || calleeText.endsWith('.createHash')) &&
        args[0]?.type === 'StringLiteral' &&
        typeof args[0].value === 'string' &&
        /^(md5|sha1)$/i.test(args[0].value)
      ) {
        pushFinding({
          ruleId: 'SEC-010',
          severity: 'medium',
          confidence: 'medium',
          title: `Weak cryptographic hash (${args[0].value.toUpperCase()})`,
          description: `${args[0].value.toUpperCase()} is collision-prone and unsuitable for passwords or security-sensitive integrity checks.`,
          filePath,
          line,
          evidence: getRedactedSnippet(sourceCode, line),
          recommendation:
            'Use scrypt, bcrypt, or Argon2 for passwords, and SHA-256 or stronger for cryptographic digests.',
          source: 'static',
        });
      }

      // SEC-011: Potential sensitive-data logging
      if (callee?.type === 'MemberExpression') {
        const obj = callee.object as AstNode | undefined;
        const prop = callee.property as AstNode | undefined;
        if (
          obj?.type === 'Identifier' &&
          obj.name === 'console' &&
          prop?.type === 'Identifier' &&
          typeof prop.name === 'string' &&
          ['log', 'info', 'debug', 'warn', 'error'].includes(prop.name)
        ) {
          const argsText = args.map((a) => sliceNode(sourceCode, a)).join(' ');
          if (SENSITIVE_LOG_RE.test(argsText)) {
            pushFinding({
              ruleId: 'SEC-011',
              severity: 'medium',
              confidence: 'low',
              title: 'Potential sensitive-data logging',
              description:
                'A console log call references an identifier that may contain credentials, tokens, or private data.',
              filePath,
              line,
              evidence: getRedactedSnippet(sourceCode, line),
              recommendation:
                'Remove sensitive fields from log statements or redact secrets before logging.',
              source: 'static',
            });
          }
        }
      }
    }
  });

  return findings;
}

/**
 * Compares findings from old snapshot vs head snapshot to isolate newly introduced risks.
 */
export function diffSecurityFindings(
  oldFindings: SecurityFinding[],
  newFindings: SecurityFinding[]
): SecurityFinding[] {
  const oldFingerprints = new Map<string, number>();
  for (const f of oldFindings) {
    const fp = `${f.ruleId}::${f.title}::${f.evidence}`;
    oldFingerprints.set(fp, (oldFingerprints.get(fp) ?? 0) + 1);
  }

  const introduced: SecurityFinding[] = [];
  for (const f of newFindings) {
    const fp = `${f.ruleId}::${f.title}::${f.evidence}`;
    const existingCount = oldFingerprints.get(fp) ?? 0;
    if (existingCount > 0) {
      oldFingerprints.set(fp, existingCount - 1);
    } else {
      introduced.push({ ...f, introducedInPr: true });
    }
  }
  return introduced;
}
