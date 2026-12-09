/**
 * Calculates Shannon entropy in bits per character.
 */
export function shannonEntropy(str: string): number {
  if (!str) return 0;
  const counts = new Map<string, number>();
  for (const ch of str) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  const len = str.length;
  for (const count of counts.values()) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

const KNOWN_SECRET_PATTERNS: Array<{ name: string; regex: RegExp; confidence: 'high' | 'medium' }> = [
  { name: 'GitHub token', regex: /\bgh[pousr]_[A-Za-z0-9_]{24,}\b/g, confidence: 'high' },
  { name: 'AWS access key', regex: /\bAKIA[0-9A-Z]{16}\b/g, confidence: 'high' },
  { name: 'Google API key', regex: /\bAIza[0-9A-Za-z\-_]{35}\b/g, confidence: 'high' },
  { name: 'Stripe secret key', regex: /\bsk_(?:live|test)_[0-9A-Za-z]{20,}\b/g, confidence: 'high' },
  { name: 'OpenAI-style key', regex: /\bsk-[A-Za-z0-9\-_]{24,}\b/g, confidence: 'high' },
  { name: 'Slack token', regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, confidence: 'high' },
];

const PRIVATE_KEY_HEADER_RE = /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/;

const PLACEHOLDER_RE =
  /^(?:your[_-]?|my[_-]?|example|sample|dummy|test|fake|placeholder|changeme|xxxx+|redacted|<.*>|\$\{.*\}|process\.env)/i;

export function looksLikePlaceholder(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length < 8) return true;
  if (PLACEHOLDER_RE.test(trimmed)) return true;
  if (/^([a-zA-Z0-9])\1{5,}$/.test(trimmed)) return true;
  return false;
}

/**
 * Redacts all recognizable credentials, private keys, and high-entropy secret assignments
 * from text before logging, storing, or sending to AI.
 */
export function redactSecrets(input: string): string {
  let out = input;

  if (PRIVATE_KEY_HEADER_RE.test(out)) {
    out = out.replace(
      /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
      '[REDACTED_PRIVATE_KEY]'
    );
  }

  for (const pat of KNOWN_SECRET_PATTERNS) {
    out = out.replace(pat.regex, '[REDACTED_SECRET]');
  }

  // Redact string literals assigned to sensitive variable names
  out = out.replace(
    /((?:api[_-]?key|secret|token|password|passwd|pwd|private[_-]?key|auth[_-]?secret|client[_-]?secret)\s*[:=]\s*)(['"`])([^'"`\n]{6,})\2/gi,
    (_m, prefix: string, quote: string, val: string) => {
      if (looksLikePlaceholder(val)) return `${prefix}${quote}${val}${quote}`;
      return `${prefix}${quote}[REDACTED_SECRET]${quote}`;
    }
  );

  return out;
}

export function detectSecretPatternsInLine(line: string): Array<{
  ruleId: 'SEC-001' | 'SEC-002' | 'SEC-003';
  severity: 'critical' | 'high';
  confidence: 'high' | 'medium';
  title: string;
  description: string;
  recommendation: string;
}> {
  const hits: Array<{
    ruleId: 'SEC-001' | 'SEC-002' | 'SEC-003';
    severity: 'critical' | 'high';
    confidence: 'high' | 'medium';
    title: string;
    description: string;
    recommendation: string;
  }> = [];

  if (PRIVATE_KEY_HEADER_RE.test(line)) {
    hits.push({
      ruleId: 'SEC-002',
      severity: 'critical',
      confidence: 'high',
      title: 'Potential private key in source',
      description: 'A PEM-formatted private key block was detected in source code.',
      recommendation:
        'Remove the private key from version control, rotate the compromised key immediately, and load it from environment secrets.',
    });
    return hits;
  }

  for (const pat of KNOWN_SECRET_PATTERNS) {
    pat.regex.lastIndex = 0;
    const match = pat.regex.exec(line);
    if (match && !looksLikePlaceholder(match[0])) {
      hits.push({
        ruleId: 'SEC-001',
        severity: 'high',
        confidence: pat.confidence,
        title: `Potential hardcoded ${pat.name}`,
        description: `Detected a string matching the format of a ${pat.name} in source code.`,
        recommendation:
          'Rotate the exposed credential and read it from a server-side environment variable instead of committing it.',
      });
      return hits;
    }
  }

  // Heuristic assignment checks with entropy
  const keyAssign =
    /(?:api[_-]?key|secret[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret)\s*[:=]\s*['"`]([^'"`\n]{16,})['"`]/i.exec(
      line
    );
  if (keyAssign && !looksLikePlaceholder(keyAssign[1]) && shannonEntropy(keyAssign[1]) >= 3.5) {
    hits.push({
      ruleId: 'SEC-001',
      severity: 'high',
      confidence: 'medium',
      title: 'Potential hardcoded API key or token',
      description:
        'A high-entropy string literal is assigned to a credential-like identifier.',
      recommendation:
        'Verify whether this value is a real secret. If so, rotate it and move it into environment secrets.',
    });
  }

  const pwdAssign =
    /(?:password|passwd|db_password|admin_password|user_password)\s*[:=]\s*['"`]([^'"`\n]{8,})['"`]/i.exec(
      line
    );
  if (pwdAssign && !looksLikePlaceholder(pwdAssign[1])) {
    hits.push({
      ruleId: 'SEC-003',
      severity: 'high',
      confidence: shannonEntropy(pwdAssign[1]) >= 3.2 ? 'high' : 'medium',
      title: 'Hardcoded password detected',
      description: 'A literal string is assigned directly to a password identifier.',
      recommendation:
        'Remove hardcoded passwords from source files and inject credentials via secure environment configuration.',
    });
  }

  return hits;
}
