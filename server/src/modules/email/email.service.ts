import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';
import { emailErrorMessage, maskEmailAddress } from '../../utils/email.js';

export interface VerificationEmailInput {
  to: string;
  code: string;
  token: string;
}

export interface PasswordResetEmailInput {
  to: string;
  code: string;
}

export interface EmailDeliveryResult {
  provider: 'smtp' | 'resend';
  messageId: string | null;
}

export function isEmailDeliveryConfigured(): boolean {
  if (env.email.provider === 'resend') {
    return Boolean(env.email.resendApiKey.trim());
  }
  return Boolean(env.email.smtpHost && env.email.smtpUser && env.email.smtpPass && smtpFromAddress());
}

export async function sendVerificationEmail(input: VerificationEmailInput): Promise<EmailDeliveryResult> {
  const verifyUrl = `${env.serverPublicUrl}/auth/verify-email?token=${encodeURIComponent(input.token)}`;
  return sendEmail('verification', input.to, 'Verify your Dispute account', [
    'Welcome to Dispute.',
    '',
    `Your verification code is: ${input.code}`,
    '',
    `You can also verify using this link: ${verifyUrl}`,
    '',
    'This code expires in 30 minutes.',
    '',
    'If you did not create a Dispute account, you can ignore this email.'
  ].join('\n'), `
      <div style="font-family: Arial, sans-serif; color: #111; line-height: 1.5;">
        <h2>Verify your Dispute account</h2>
        <p>Welcome to Dispute.</p>
        <p>Your verification code is:</p>
        <p style="font-size: 28px; font-weight: 700; letter-spacing: 4px;">${input.code}</p>
        <p><a href="${verifyUrl}">Verify using this link</a></p>
        <p>This code expires in 30 minutes.</p>
        <p style="color: #666;">If you did not create a Dispute account, you can ignore this email.</p>
      </div>
    `);
}

export async function sendPasswordResetEmail(input: PasswordResetEmailInput): Promise<EmailDeliveryResult> {
  return sendEmail('password_reset', input.to, 'Reset your Dispute password', [
    'You requested a Dispute password reset.',
    '',
    `Your password reset code is: ${input.code}`,
    '',
    'This code expires in 30 minutes.',
    '',
    'If you did not request this reset, you can ignore this email.'
  ].join('\n'), `
      <div style="font-family: Arial, sans-serif; color: #111; line-height: 1.5;">
        <h2>Reset your Dispute password</h2>
        <p>You requested a Dispute password reset.</p>
        <p>Your password reset code is:</p>
        <p style="font-size: 28px; font-weight: 700; letter-spacing: 4px;">${input.code}</p>
        <p>This code expires in 30 minutes.</p>
        <p style="color: #666;">If you did not request this reset, you can ignore this email.</p>
      </div>
    `);
}

async function sendEmail(
  kind: 'verification' | 'password_reset', to: string, subject: string, text: string, html: string
): Promise<EmailDeliveryResult> {
  const provider = env.email.provider;
  const startedAt = Date.now();
  if (!isEmailDeliveryConfigured()) {
    logEmailAttempt({ kind, provider, outcome: 'not_configured', to, messageId: null, ms: Date.now() - startedAt });
    return { provider, messageId: null };
  }
  try {
    const result = provider === 'resend'
      ? await sendWithResend({ to, subject, text, html })
      : await sendWithSmtp({ to, subject, text, html });
    logEmailAttempt({ kind, provider, outcome: 'sent', to, messageId: result.messageId, ms: Date.now() - startedAt });
    return result;
  } catch (error) {
    logEmailAttempt({ kind, provider, outcome: 'failed', to, messageId: null, ms: Date.now() - startedAt, error: emailErrorMessage(error) });
    throw error;
  }
}

async function sendWithSmtp(message: { to: string; subject: string; text: string; html: string }): Promise<EmailDeliveryResult> {
  const transporter = nodemailer.createTransport({ host: env.email.smtpHost, port: env.email.smtpPort, secure: env.email.smtpSecure, connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 10000, auth: { user: env.email.smtpUser, pass: env.email.smtpPass.replace(/\s+/g, '') } });
  const info = await transporter.sendMail({ from: smtpFromAddress(), ...message });
  return { provider: 'smtp', messageId: info.messageId || null };
}

async function sendWithResend(message: { to: string; subject: string; text: string; html: string }): Promise<EmailDeliveryResult> {
  const response = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${env.email.resendApiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: env.email.from.trim() || 'DISPUTE <no-reply@disputewho.com>', to: [message.to], subject: message.subject, text: message.text, html: message.html }) });
  const payload = await response.json().catch(() => ({})) as { id?: unknown; name?: unknown; message?: unknown };
  if (!response.ok) throw new Error(`Resend email request failed (${response.status}): ${String(payload.name ?? 'Error')} ${String(payload.message ?? '')}`.trim());
  return { provider: 'resend', messageId: typeof payload.id === 'string' ? payload.id : null };
}

function smtpFromAddress(): string {
  const explicit = env.email.smtpFrom.trim();
  if (explicit) return explicit;
  const configured = env.email.from.trim();
  const smtpAddress = env.email.smtpUser.trim();
  const configuredAddress = configured.match(/<([^>]+)>/)?.[1] ?? configured;
  return configuredAddress.toLowerCase() === smtpAddress.toLowerCase() ? configured : `Dispute <${smtpAddress}>`;
}

function logEmailAttempt(input: { kind: 'verification' | 'password_reset'; provider: 'smtp' | 'resend'; outcome: 'sent' | 'failed' | 'not_configured'; to: string; messageId: string | null; ms: number; error?: string }): void {
  const entry = JSON.stringify({ event: 'email.send', kind: input.kind, provider: input.provider, outcome: input.outcome, to: maskEmailAddress(input.to), messageId: input.messageId, ms: input.ms, ...(input.error ? { error: input.error } : {}) });
  if (input.outcome === 'sent') console.log(entry); else console.error(entry);
}
