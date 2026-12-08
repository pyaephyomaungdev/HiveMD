const SENSITIVE_KEY_PATTERN =
  /^(.*(token|secret|password|passwd|authorization|cookie|api[_-]?key|private[_-]?key).*)$/i;

const SECRET_VALUE_PATTERNS: RegExp[] = [
  /\bhmd_(admin|agent|view)_[A-Za-z0-9_-]{8,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]{8,}=*\b/gi,
  /\b(sk_live|sk_test|ghp|github_pat|cfut)_[A-Za-z0-9_-]{8,}\b/g,
];

function scrubString(value: string): string {
  let out = value;
  for (const pattern of SECRET_VALUE_PATTERNS) {
    out = out.replace(pattern, "[REDACTED]");
  }
  return out;
}

function sanitizeUnknown(value: unknown, depth: number): unknown {
  if (depth > 6) return "[Truncated]";
  if (typeof value === "string") {
    return scrubString(value);
  }
  if (
    value === null ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeUnknown(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = sanitizeUnknown(entry, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Redacts credentials, bearer tokens, and sensitive keys from audit log payloads
 * before persisting them to SQLite, Postgres, or Cloudflare D1.
 */
export function sanitizeLogPayload(
  payload: Record<string, unknown> | undefined
): Record<string, unknown> {
  if (!payload) return {};
  return sanitizeUnknown(payload, 0) as Record<string, unknown>;
}
