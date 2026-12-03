import { describe, expect, it } from 'vitest';
import { sanitizeLogMessage } from '../src/utils/logSanitize.js';

describe('sanitizeLogMessage', () => {
  it('redacts supplied values and token-like content before truncating a log message', () => {
    const appUserId = 'cmx7czp3f0000me3mcukszex6';
    const secretKey = 'sk_abcdefghijklmnopqrstuvwxyz123456';
    const sanitized = sanitizeLogMessage(
      `Invalid API key ${secretKey}\nBearer private-token ${appUserId} abcdefghijklmnopqrstuvwxyz123456`,
      { redactions: [appUserId, secretKey] }
    );

    expect(sanitized).not.toContain(appUserId);
    expect(sanitized).not.toContain(secretKey);
    expect(sanitized).not.toContain('private-token');
    expect(sanitized).not.toContain('abcdefghijklmnopqrstuvwxyz123456');
    expect(sanitized).not.toMatch(/[\r\n]/);
    expect(sanitized).toContain('[redacted]');
  });

  it('limits log messages to 160 characters', () => {
    expect(sanitizeLogMessage(Array.from({ length: 200 }, () => 'x').join(' '))).toHaveLength(160);
  });

  it('redacts URLs and sensitive header-shaped content', () => {
    const sanitized = sanitizeLogMessage(
      'Request to https://api.example.test/v1/subscribers/cmx7czp3f0000me3mcukszex6 failed. Authorization: Basic plain-secret'
    );

    expect(sanitized).not.toContain('https://');
    expect(sanitized).not.toContain('plain-secret');
    expect(sanitized).toContain('[redacted]');
  });
});
