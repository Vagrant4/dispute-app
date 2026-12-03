const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F]/g;
const SECRET_KEY = /\bsk_[A-Za-z0-9_-]+\b/g;
const BEARER_TOKEN = /\bBearer\s+[A-Za-z0-9._~+/-]+/gi;
const LONG_TOKEN = /\b[A-Za-z0-9+/_=-]{24,}\b/g;
const URL = /\bhttps?:\/\/[^\s"'<>]+/gi;
const SENSITIVE_HEADER = /\b(?:authorization|proxy-authorization|cookie|set-cookie|x-[a-z0-9-]+|api[-_]?key)\s*:\s*[^\r\n]*/gi;

export function sanitizeLogMessage(
  value: string,
  options: { redactions?: readonly string[]; maxLength?: number } = {}
): string {
  let sanitized = value;

  for (const redaction of [...(options.redactions ?? [])]
    .filter(Boolean)
    .sort((left, right) => right.length - left.length)) {
    sanitized = sanitized.replaceAll(redaction, '[redacted]');
  }

  sanitized = sanitized
    .replace(SENSITIVE_HEADER, '[redacted]')
    .replace(CONTROL_CHARACTERS, '')
    .replace(URL, '[redacted]')
    .replace(BEARER_TOKEN, '[redacted]')
    .replace(SECRET_KEY, '[redacted]')
    .replace(LONG_TOKEN, '[redacted]');

  return sanitized.slice(0, options.maxLength ?? 160);
}
