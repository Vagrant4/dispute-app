import { afterEach, describe, expect, it, vi } from 'vitest';
import nodemailer from 'nodemailer';

import { env } from '../src/config/env.js';
import { isEmailDeliveryConfigured, sendVerificationEmail } from '../src/modules/email/email.service.js';

type EmailConfig = typeof env.email;
const mutableEnv = env as { email: EmailConfig };
const originalEmail = { ...env.email };

afterEach(() => {
  mutableEnv.email = { ...originalEmail };
  vi.restoreAllMocks();
});

describe('Resend email delivery logs', () => {
  it('posts the Resend payload, returns its message ID, and logs only masked delivery metadata', async () => {
    const apiKey = 'test-resend-api-key';
    const code = '901234';
    const token = 'verification-token-secret';
    mutableEnv.email = {
      ...originalEmail,
      provider: 'resend',
      resendApiKey: apiKey,
      from: 'DISPUTE <no-reply@disputewho.com>'
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ id: 'resend-message-id' }));
    const infoLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await expect(sendVerificationEmail({ to: 'victim@gmail.com', code, token })).resolves.toEqual({
      provider: 'resend',
      messageId: 'resend-message-id'
    });

    expect(fetchMock).toHaveBeenCalledWith('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: expect.any(String)
    });
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      from: 'DISPUTE <no-reply@disputewho.com>',
      to: ['victim@gmail.com'],
      subject: 'Verify your Dispute account'
    });
    const logEntry = String(infoLog.mock.calls[0]?.[0] ?? '');
    expect(logEntry).toContain('"event":"email.send"');
    expect(logEntry).toContain('"to":"v***@gmail.com"');
    expect(logEntry).toContain('"provider":"resend"');
    expect(logEntry).toContain('"outcome":"sent"');
    expect(logEntry).toContain('"messageId":"resend-message-id"');
    expect(logEntry).not.toContain(apiKey);
    expect(logEntry).not.toContain(code);
    expect(logEntry).not.toContain(token);
  });

  it('treats a Resend provider without an API key as unconfigured and skips fetch', async () => {
    mutableEnv.email = { ...originalEmail, provider: 'resend', resendApiKey: '' };
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(isEmailDeliveryConfigured()).toBe(false);
    await expect(sendVerificationEmail({ to: 'victim@gmail.com', code: '901234', token: 'token' })).resolves.toEqual({
      provider: 'resend',
      messageId: null
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses SMTP when EMAIL_PROVIDER is unset and falls back from another EMAIL_FROM domain to SMTP_USER', async () => {
    mutableEnv.email = {
      ...originalEmail,
      provider: 'smtp',
      smtpHost: 'smtp.example.test',
      smtpUser: 'smtp-user@example.com',
      smtpPass: 'test-password',
      smtpFrom: '',
      from: 'DISPUTE <no-reply@another-domain.test>'
    };
    const sendMail = vi.fn().mockResolvedValue({ messageId: 'smtp-message-id' });
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail } as never);
    const infoLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await expect(sendVerificationEmail({ to: 'victim@gmail.com', code: '901234', token: 'token' })).resolves.toEqual({
      provider: 'smtp',
      messageId: 'smtp-message-id'
    });

    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ from: 'Dispute <smtp-user@example.com>' }));
    expect(infoLog.mock.calls[0]?.[0]).toContain('"provider":"smtp"');
  });

  it('does not log API-key, verification-code, token, or link content from a failed provider response', async () => {
    const apiKey = 'test-resend-api-key';
    const code = '901234';
    const token = 'verification-token-secret';
    const link = `https://example.test/auth/verify-email?token=${token}`;
    mutableEnv.email = {
      ...originalEmail,
      provider: 'resend',
      resendApiKey: apiKey,
      from: 'DISPUTE <no-reply@disputewho.com>'
    };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ message: `provider rejected ${apiKey} ${code} ${token} ${link}` }, { status: 403 })
    );
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const result = await sendVerificationEmail({ to: 'victim@gmail.com', code, token }).catch((error: unknown) => error);
    expect(result).toBeInstanceOf(Error);
    const errorMessage = (result as Error).message;
    expect(errorMessage).toContain('Resend email request failed (403)');
    expect(errorMessage).not.toContain(apiKey);
    expect(errorMessage).not.toContain(code);
    expect(errorMessage).not.toContain(token);
    expect(errorMessage).not.toContain(link);

    const logEntry = String(errorLog.mock.calls[0]?.[0] ?? '');
    expect(logEntry).toContain('"event":"email.send"');
    expect(logEntry).toContain('"to":"v***@gmail.com"');
    expect(logEntry).toContain('"provider":"resend"');
    expect(logEntry).toContain('"outcome":"failed"');
    expect(logEntry).toContain('"messageId":null');
    expect(logEntry).not.toContain(apiKey);
    expect(logEntry).not.toContain(code);
    expect(logEntry).not.toContain(token);
    expect(logEntry).not.toContain(link);
  });

  it('rejects a successful Resend response without a message ID', async () => {
    mutableEnv.email = {
      ...originalEmail,
      provider: 'resend',
      resendApiKey: 'test-resend-api-key',
      from: 'DISPUTE <no-reply@disputewho.com>'
    };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({}));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(sendVerificationEmail({ to: 'victim@gmail.com', code: '901234', token: 'token' })).rejects.toThrow(
      'Resend email response did not include a message ID'
    );
  });
});
