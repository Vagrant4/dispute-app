import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Router } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/db/prisma.js';
import { env } from '../src/config/env.js';
import { requireUser } from '../src/middleware/requireUser.js';
import {
  deleteAccountWithCredentials,
  deleteRevenueCatCustomer
} from '../src/modules/auth/accountDeletion.service.js';
import { normalizeAppFirstUseAt } from '../src/modules/auth/auth.service.js';

describe('guest trial registration anchor', () => {
  it('clamps a future first use and ignores an implausibly old value', () => {
    const now = new Date('2026-10-27T00:00:00.000Z');
    expect(normalizeAppFirstUseAt('2026-10-28T00:00:00.000Z', now)).toEqual(now);
    expect(normalizeAppFirstUseAt('2020-01-01T00:00:00.000Z', now)).toBeNull();
    expect(normalizeAppFirstUseAt(undefined, now)).toBeNull();
  });
});

process.env.JWT_SECRET = 'test-secret';
process.env.CLIENT_ORIGIN = 'http://localhost:5173';

interface AuthUserResponse {
  devVerificationCode: string;
  devVerificationToken: string;
  devResetCode?: string;
  verificationRequired?: boolean;
  resetRequired?: boolean;
  message?: string;
  user: {
    id: string;
    email: string;
    role: string;
    status: string;
    passwordHash?: string;
  };
  profile?: {
    fullName: string;
    phone: string;
  } | null;
}

describe('auth API', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const { createApp } = await import('../src/app.js');
    const testRouter = Router();
    testRouter.get('/protected', requireUser, (req, res) => {
      res.json({ user: req.user });
    });

    server = createServer(createApp({ testRouter }));
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(async () => {
    await prisma.$transaction([
      prisma.accountDeletionReceipt.deleteMany(),
      prisma.allowance.deleteMany(),
      prisma.deduction.deleteMany(),
      prisma.paySummary.deleteMany(),
      prisma.progressClaimReport.deleteMany(),
      prisma.photoEvidence.deleteMany(),
      prisma.timeEntry.deleteMany(),
      prisma.project.deleteMany(),
      prisma.company.deleteMany(),
      prisma.workerProfile.deleteMany(),
      prisma.passwordResetToken.deleteMany(),
      prisma.emailVerificationToken.deleteMany(),
      prisma.userSubscription.deleteMany(),
      prisma.appSetting.deleteMany(),
      prisma.user.deleteMany()
    ]);
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await prisma.$disconnect();
  });

  it('registers a worker as pending email verification without returning passwordHash', async () => {
    const response = await postJson('/auth/register', {
      email: 'worker@example.com',
      password: 'Password123!',
      fullName: 'Local Worker',
      phone: '+65 9000 0000'
    });

    expect(response.status).toBe(201);
    const body = await jsonBody<AuthUserResponse>(response);
    expect(body.user).toMatchObject({
      email: 'worker@example.com',
      role: 'WORKER',
      status: 'PENDING_EMAIL_VERIFICATION'
    });
    expect(body.verificationRequired).toBe(true);
    expect(body.devVerificationCode).toMatch(/^\d{6}$/);
    expect(body.user.passwordHash).toBeUndefined();
    expect(response.headers.get('set-cookie')).toBeNull();

    const storedUser = await prisma.user.findUnique({
      where: { email: 'worker@example.com' },
      include: { appSetting: true, emailVerificationTokens: true, profile: true }
    });
    expect(storedUser?.passwordHash).not.toBe('Password123!');
    expect(storedUser?.emailVerifiedAt).toBeNull();
    expect(storedUser?.appSetting?.defaultCurrency).toBe('SGD');
    expect(storedUser?.emailVerificationTokens).toHaveLength(1);
    expect(storedUser?.profile).toMatchObject({
      fullName: 'Local Worker',
      phone: '+65 9000 0000',
      trade: 'Not specified',
      employmentType: 'FREELANCER'
    });
  });

  it('requires a full name but accepts registration without a mobile number', async () => {
    const missingProfile = await postJson('/auth/register', {
      email: 'missing-profile@example.com',
      password: 'Password123!'
    });
    expect(missingProfile.status).toBe(400);

    const missingPhone = await postJson('/auth/register', {
      email: 'missing-phone@example.com',
      password: 'Password123!',
      fullName: 'Missing Phone'
    });
    expect(missingPhone.status).toBe(201);
    const body = await jsonBody<AuthUserResponse>(missingPhone);
    const profile = await prisma.workerProfile.findUnique({ where: { userId: body.user.id } });
    expect(profile?.phone).toBeNull();
  });

  it('keeps the original verification code valid when a new code is resent, then consumes both on success', async () => {
    const registered = await postJson('/auth/register', {
      email: 'worker@example.com',
      password: 'Password123!',
      fullName: 'Local Worker',
      phone: '+65 9000 0000'
    });
    const original = await jsonBody<AuthUserResponse>(registered);

    const response = await postJson('/auth/resend-verification', {
      email: 'worker@example.com'
    });

    expect(response.status).toBe(200);
    const body = await jsonBody<AuthUserResponse>(response);
    expect(body.verificationRequired).toBe(true);
    expect(body.message).toContain('new verification code');

    const storedUser = await prisma.user.findUnique({
      where: { email: 'worker@example.com' },
      include: { emailVerificationTokens: true }
    });
    expect(storedUser?.emailVerificationTokens).toHaveLength(2);
    expect(storedUser?.emailVerificationTokens.filter((token) => !token.consumedAt)).toHaveLength(2);

    expect(
      (await postJson('/auth/verify-email', { email: 'worker@example.com', code: original.devVerificationCode })).status
    ).toBe(200);
    expect(
      (await postJson('/auth/verify-email', { email: 'worker@example.com', code: body.devVerificationCode })).status
    ).toBe(400);
    expect((await prisma.emailVerificationToken.count({ where: { user: { email: 'worker@example.com' }, consumedAt: null } }))).toBe(0);

    const secondRegistered = await postJson('/auth/register', {
      email: 'new-code@example.com',
      password: 'Password123!',
      fullName: 'New Code Worker',
      phone: '+65 9000 0011'
    });
    const secondOriginal = await jsonBody<AuthUserResponse>(secondRegistered);
    const secondResend = await jsonBody<AuthUserResponse>(
      await postJson('/auth/resend-verification', { email: 'new-code@example.com' })
    );
    expect(secondResend.devVerificationCode).not.toBe(secondOriginal.devVerificationCode);
    expect(
      (await postJson('/auth/verify-email', { email: 'new-code@example.com', code: secondResend.devVerificationCode })).status
    ).toBe(200);
    expect((await prisma.emailVerificationToken.count({ where: { user: { email: 'new-code@example.com' }, consumedAt: null } }))).toBe(0);
  });

  it('keeps only the five newest verification links live after repeated resends', async () => {
    const registered = await jsonBody<AuthUserResponse>(await postJson('/auth/register', {
      email: 'five-links@example.com',
      password: 'Password123!',
      fullName: 'Five Links Worker',
      phone: '+65 9000 0014'
    }));
    const tokens = [registered.devVerificationToken];
    for (let resend = 0; resend < 5; resend += 1) {
      const response = await postJson('/auth/resend-verification', { email: 'five-links@example.com' });
      expect(response.status).toBe(200);
      tokens.push((await jsonBody<AuthUserResponse>(response)).devVerificationToken);
    }

    expect(await prisma.emailVerificationToken.count({
      where: { user: { email: 'five-links@example.com' }, consumedAt: null }
    })).toBe(5);
    expect((await fetch(`${baseUrl}/auth/verify-email?token=${encodeURIComponent(tokens[0])}`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/auth/verify-email?token=${encodeURIComponent(tokens.at(-1)!)}`)).status).toBe(200);
  });

  it('records pre-launch robots from CF-Connecting-IP and keeps XFF-only fallback behaviour', async () => {
    const robot = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '66.249.88.40',
        'X-Forwarded-For': '172.70.1.1'
      },
      body: JSON.stringify({
        email: 'robot@example.com', password: 'Password123!', fullName: 'Robot Visitor', phone: '+65 9000 0012'
      })
    });
    const human = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': 'not-an-ip',
        'X-Forwarded-For': '124.246.126.215'
      },
      body: JSON.stringify({
        email: 'human@example.com', password: 'Password123!', fullName: 'Human Visitor', phone: '+65 9000 0013'
      })
    });
    const trueClientRobot = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'True-Client-IP': '74.125.1.1',
        'X-Forwarded-For': '172.70.1.1'
      },
      body: JSON.stringify({
        email: 'true-client-robot@example.com', password: 'Password123!', fullName: 'True Client Robot', phone: '+65 9000 0015'
      })
    });

    expect(robot.status).toBe(201);
    expect(human.status).toBe(201);
    expect(trueClientRobot.status).toBe(201);
    await expect(prisma.user.findUnique({ where: { email: 'robot@example.com' } })).resolves.toMatchObject({
      signupIp: '66.249.88.40', isPrelaunchRobot: true
    });
    await expect(prisma.user.findUnique({ where: { email: 'human@example.com' } })).resolves.toMatchObject({
      signupIp: '124.246.126.215', isPrelaunchRobot: false
    });
    await expect(prisma.user.findUnique({ where: { email: 'true-client-robot@example.com' } })).resolves.toMatchObject({
      signupIp: '74.125.1.1', isPrelaunchRobot: true
    });
  });

  it('rejects an expired email verification code', async () => {
    const registered = await postJson('/auth/register', {
      email: 'expired@example.com',
      password: 'Password123!',
      fullName: 'Expired Worker',
      phone: '+65 9000 0001'
    });
    const body = await jsonBody<AuthUserResponse>(registered);
    await prisma.emailVerificationToken.updateMany({
      where: { user: { email: 'expired@example.com' } },
      data: { expiresAt: new Date(Date.now() - 1000) }
    });

    const response = await postJson('/auth/verify-email', {
      email: 'expired@example.com',
      code: body.devVerificationCode
    });
    expect(response.status).toBe(400);
  });

  it('does not let duplicate pending registration replace the password', async () => {
    const registered = await postJson('/auth/register', {
      email: 'worker@example.com',
      password: 'Password123!',
      fullName: 'Local Worker',
      phone: '+65 9000 0000'
    });
    const registeredBody = await jsonBody<AuthUserResponse>(registered);

    const duplicate = await postJson('/auth/register', {
      email: 'worker@example.com',
      password: 'AttackerPassword123!',
      fullName: 'Attacker',
      phone: '+65 9000 0999'
    });
    expect(duplicate.status).toBe(409);

    const verified = await postJson('/auth/verify-email', {
      email: 'worker@example.com',
      code: registeredBody.devVerificationCode
    });
    expect(verified.status).toBe(200);

    expect(
      (await postJson('/auth/login', { email: 'worker@example.com', password: 'Password123!' })).status
    ).toBe(200);
    expect(
      (await postJson('/auth/login', { email: 'worker@example.com', password: 'AttackerPassword123!' })).status
    ).toBe(401);
  });

  it('rejects login before email verification', async () => {
    await postJson('/auth/register', {
      email: 'worker@example.com',
      password: 'Password123!',
      fullName: 'Local Worker',
      phone: '+65 9000 0000'
    });

    const response = await postJson('/auth/login', {
      email: 'worker@example.com',
      password: 'Password123!'
    });

    expect(response.status).toBe(403);
  });

  it('allows a pending admin role to sign in with email and password without an email code', async () => {
    const registered = await postJson('/auth/register', {
      email: 'admin@example.com',
      password: 'Password123!',
      fullName: 'Admin User',
      phone: '+65 9000 0002'
    });
    const registration = await jsonBody<AuthUserResponse>(registered);
    await prisma.user.update({
      where: { id: registration.user.id },
      data: { role: 'ADMIN' }
    });

    const response = await postJson('/admin/login', {
      email: 'admin@example.com',
      password: 'Password123!'
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toContain('claimproof_session=');
    const storedUser = await prisma.user.findUnique({ where: { id: registration.user.id } });
    expect(storedUser?.status).toBe('ACTIVE');
    expect(storedUser?.emailVerifiedAt).not.toBeNull();

    const metrics = await fetch(`${baseUrl}/admin/metrics`, {
      headers: { Cookie: sessionCookie(response) }
    });
    expect(metrics.status).toBe(200);
    expect(await prisma.userSubscription.count({ where: { userId: registration.user.id } })).toBe(0);
  });

  it('does not let a non-admin bypass email verification through admin login', async () => {
    const registered = await postJson('/auth/register', {
      email: 'not-allowed@example.com',
      password: 'Password123!',
      fullName: 'Worker User',
      phone: '+65 9000 0003'
    });
    const registration = await jsonBody<AuthUserResponse>(registered);

    const response = await postJson('/admin/login', {
      email: 'not-allowed@example.com',
      password: 'Password123!'
    });

    expect(response.status).toBe(401);
    expect((await prisma.user.findUnique({ where: { id: registration.user.id } }))?.status)
      .toBe('PENDING_EMAIL_VERIFICATION');
  });

  it('verifies email and then logs in with valid credentials', async () => {
    const registered = await postJson('/auth/register', {
      email: 'worker@example.com',
      password: 'Password123!',
      fullName: 'Local Worker',
      phone: '+65 9000 0000'
    });
    const registeredBody = await jsonBody<AuthUserResponse>(registered);

    const verifyResponse = await postJson('/auth/verify-email', {
      email: 'worker@example.com',
      code: registeredBody.devVerificationCode
    });
    expect(verifyResponse.status).toBe(200);
    expect(verifyResponse.headers.get('set-cookie')).toContain('claimproof_session=');

    const response = await postJson('/auth/login', {
      email: 'worker@example.com',
      password: 'Password123!'
    });

    expect(response.status).toBe(200);
    const body = await jsonBody<AuthUserResponse>(response);
    expect(body.user).toMatchObject({
      email: 'worker@example.com',
      status: 'ACTIVE'
    });
    expect(body.profile).toMatchObject({
      fullName: 'Local Worker',
      phone: '+65 9000 0000'
    });
    expect(body.user.passwordHash).toBeUndefined();
    expect(response.headers.get('set-cookie')).toContain('claimproof_session=');
  });

  it('logs in with a trimmed, case-insensitive email address', async () => {
    const registered = await postJson('/auth/register', {
      email: 'worker@example.com',
      password: 'Password123!',
      fullName: 'Local Worker',
      phone: '+65 9000 0000'
    });
    const registeredBody = await jsonBody<AuthUserResponse>(registered);
    await postJson('/auth/verify-email', {
      email: 'worker@example.com',
      code: registeredBody.devVerificationCode
    });

    const response = await postJson('/auth/login', {
      email: '  WORKER@EXAMPLE.COM  ',
      password: 'Password123!'
    });

    expect(response.status).toBe(200);
  });

  it('verifies email from the emailed token link', async () => {
    const registered = await postJson('/auth/register', {
      email: 'worker@example.com',
      password: 'Password123!',
      fullName: 'Local Worker',
      phone: '+65 9000 0000'
    });
    const registeredBody = await jsonBody<AuthUserResponse>(registered);

    const response = await fetch(
      `${baseUrl}/auth/verify-email?token=${encodeURIComponent(registeredBody.devVerificationToken)}`
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(response.headers.get('set-cookie')).toContain('claimproof_session=');
    const verifiedPage = await response.text();
    expect(verifiedPage).toContain('Email verified');
    expect(verifiedPage).toContain('dispute://verified');
    expect(verifiedPage).toContain('Open DISPUTE');
    const alreadyUsed = await fetch(`${baseUrl}/auth/verify-email?token=${encodeURIComponent(registeredBody.devVerificationToken)}`);
    expect(alreadyUsed.status).toBe(200);
    const alreadyUsedPage = await alreadyUsed.text();
    expect(alreadyUsedPage).toContain('Email already verified');
    expect(alreadyUsedPage).toContain('dispute://login');
    expect(alreadyUsedPage).not.toContain(registeredBody.devVerificationToken);

    const invalidToken = 'invalid-verification-token';
    const invalid = await fetch(`${baseUrl}/auth/verify-email?token=${invalidToken}`);
    expect(invalid.status).toBe(400);
    const invalidPage = await invalid.text();
    expect(invalidPage).toContain('dispute://login');
    expect(invalidPage).not.toContain(invalidToken);
  });

  it('rejects login with the wrong password', async () => {
    await postJson('/auth/register', {
      email: 'worker@example.com',
      password: 'Password123!',
      fullName: 'Local Worker',
      phone: '+65 9000 0000'
    });

    const response = await postJson('/auth/login', {
      email: 'worker@example.com',
      password: 'wrong-password'
    });

    expect(response.status).toBe(401);
  });

  it('sends a reset code and resets password before login', async () => {
    const cookie = await registerAndVerify('reset@example.com');

    const logoutResponse = await postJson('/auth/logout', {}, cookie);
    expect(logoutResponse.status).toBe(204);

    const resetRequest = await postJson('/auth/forgot-password', {
      email: 'reset@example.com'
    });
    expect(resetRequest.status).toBe(200);
    const resetBody = await jsonBody<AuthUserResponse>(resetRequest);
    expect(resetBody.resetRequired).toBe(true);
    expect(resetBody.devResetCode).toMatch(/^\d{6}$/);

    const resetResponse = await postJson('/auth/reset-password', {
      email: 'reset@example.com',
      code: resetBody.devResetCode,
      password: 'NewPassword123!'
    });
    expect(resetResponse.status).toBe(200);

    const oldPasswordResponse = await postJson('/auth/login', {
      email: 'reset@example.com',
      password: 'Password123!'
    });
    expect(oldPasswordResponse.status).toBe(401);

    const newPasswordResponse = await postJson('/auth/login', {
      email: 'reset@example.com',
      password: 'NewPassword123!'
    });
    expect(newPasswordResponse.status).toBe(200);
  });

  it('invalidates older password reset codes when a new code is requested', async () => {
    await registerAndVerify('reset-latest@example.com');
    const first = await jsonBody<AuthUserResponse>(
      await postJson('/auth/forgot-password', { email: 'reset-latest@example.com' })
    );
    const second = await jsonBody<AuthUserResponse>(
      await postJson('/auth/forgot-password', { email: 'reset-latest@example.com' })
    );

    expect(
      (
        await postJson('/auth/reset-password', {
          email: 'reset-latest@example.com',
          code: first.devResetCode,
          password: 'NewPassword123!'
        })
      ).status
    ).toBe(400);
    expect(
      (
        await postJson('/auth/reset-password', {
          email: 'reset-latest@example.com',
          code: second.devResetCode,
          password: 'NewPassword123!'
        })
      ).status
    ).toBe(200);
  });

  it('clears auth state on logout', async () => {
    const cookie = await registerAndVerify('worker@example.com');

    const response = await postJson('/auth/logout', {}, cookie);

    expect(response.status).toBe(204);
    const clearCookie = response.headers.get('set-cookie');
    expect(clearCookie).toContain('claimproof_session=');
    expect(clearCookie).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  });

  it('requires the current password and permanently deletes owned account data', async () => {
    const cookie = await registerAndVerify('delete@example.com');
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: 'delete@example.com' }
    });
    await prisma.company.create({
      data: {
        userId: user.id,
        name: 'Delete Test Company',
        contactPerson: 'Test Contact',
        email: 'contact@example.com',
        phone: '+65 9000 0000',
        address: 'Test address',
        notes: ''
      }
    });

    const wrongPassword = await deleteJson('/auth/account', {
      password: 'WrongPassword123!',
      confirmation: 'DELETE',
      requestId: '11111111-1111-4111-8111-111111111111'
    }, cookie);
    expect(wrongPassword.status).toBe(401);
    expect(await prisma.user.findUnique({ where: { id: user.id } })).not.toBeNull();

    const response = await deleteJson('/auth/account', {
      password: 'Password123!',
      confirmation: 'DELETE',
      requestId: '22222222-2222-4222-8222-222222222222'
    }, cookie);
    expect(response.status).toBe(200);
    const body = await jsonBody<{ requestId: string; storageCleanupComplete: boolean }>(response);
    expect(body.requestId).toBe('22222222-2222-4222-8222-222222222222');
    expect(body.storageCleanupComplete).toBe(true);
    expect(response.headers.get('set-cookie')).toContain('claimproof_session=');
    expect(await prisma.user.findUnique({ where: { id: user.id } })).toBeNull();
    expect(await prisma.company.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.userSubscription.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.accountDeletionReceipt.findUnique({
      where: { id: body.requestId }
    })).toMatchObject({ storageCleanupComplete: true });
    expect((await fetch(`${baseUrl}/test/protected`, {
      headers: { Cookie: cookie }
    })).status).toBe(401);

    const status = await fetch(`${baseUrl}/account-deletion/status/${body.requestId}`);
    expect(status.status).toBe(200);
    expect(await jsonBody(status)).toMatchObject({
      deleted: true,
      requestId: body.requestId,
      storageCleanupComplete: true
    });
  });

  it('never accepts a previous anonymous receipt in place of current-password confirmation', async () => {
    const cookie = await registerAndVerify('receipt-bypass@example.com');
    const requestId = '44444444-4444-4444-8444-444444444444';
    await prisma.accountDeletionReceipt.create({ data: { id: requestId } });

    const response = await deleteJson('/auth/account', {
      password: 'WrongPassword123!',
      confirmation: 'DELETE',
      requestId
    }, cookie);

    expect(response.status).toBe(401);
    expect(await prisma.user.findUnique({
      where: { email: 'receipt-bypass@example.com' }
    })).not.toBeNull();
  });

  it('retries pending staged-file cleanup when anonymous deletion status is checked', async () => {
    const requestId = '55555555-5555-4555-8555-555555555555';
    const stagedPath = join(
      resolve(env.uploadRoot),
      '.pending-account-deletion',
      requestId
    );
    await mkdir(stagedPath, { recursive: true });
    await writeFile(join(stagedPath, 'evidence.jpg'), 'test evidence');
    await prisma.accountDeletionReceipt.create({ data: { id: requestId } });

    try {
      const status = await fetch(`${baseUrl}/account-deletion/status/${requestId}`);
      expect(status.status).toBe(200);
      expect(await jsonBody(status)).toMatchObject({
        deleted: true,
        storageCleanupComplete: true
      });
      await expect(access(stagedPath)).rejects.toThrow();
    } finally {
      await rm(stagedPath, { force: true, recursive: true });
    }
  });

  it('does not reveal data for an unknown deletion request ID', async () => {
    const status = await fetch(
      `${baseUrl}/account-deletion/status/66666666-6666-4666-8666-666666666666`
    );
    expect(status.status).toBe(404);
    expect(await jsonBody(status)).toEqual({ deleted: false });
  });

  it('serves public privacy and account deletion pages', async () => {
    const privacy = await fetch(`${baseUrl}/privacy`);
    expect(privacy.status).toBe(200);
    expect(await privacy.text()).toContain('DISPUTE is a work-evidence application published by Vagrant4');

    const deletion = await fetch(`${baseUrl}/account-deletion`);
    expect(deletion.status).toBe(200);
    const page = await deletion.text();
    expect(page).toContain('Delete your DISPUTE account');
    expect(page).toContain('name="password"');
    expect(page).toContain('Use this page to delete your DISPUTE account');
    expect(page).toContain('Records on your phone.');
    expect(page).toContain('What we keep.');
    expect(page).toContain('Type DELETE to confirm');
    expect(page).toContain('<button style="background:#D93F44;color:#fff" type="submit">Delete my account</button>');
    expect(page).not.toContain('Permanent action.');
    expect(page).not.toContain('login tokens');
  });

  it('deletes the matching RevenueCat customer with a server-only secret', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    await deleteRevenueCatCustomer({
      appUserId: 'user/with special id',
      nodeEnv: 'production',
      secretApiKey: 'server-secret-for-test-only',
      fetcher: async (url, init) => {
        calls.push({ url: String(url), init });
        return Response.json({ deleted: true });
      }
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain('user%2Fwith%20special%20id');
    expect(calls[0].init?.method).toBe('DELETE');
    expect(calls[0].init?.headers).toMatchObject({
      Authorization: 'Bearer server-secret-for-test-only'
    });
  });

  it('fails closed before local deletion when the RevenueCat secret is missing in production', async () => {
    await expect(deleteRevenueCatCustomer({
      appUserId: 'user-id',
      nodeEnv: 'production',
      secretApiKey: ''
    })).rejects.toMatchObject({ statusCode: 503 });
  });

  it('logs a sanitized RevenueCat 401 response and fails closed', async () => {
    const appUserId = 'cmx7czp3f0000me3mcukszex6';
    const secretApiKey = 'sk_abcdefghijklmnopqrstuvwxyz123456';
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      await expect(deleteRevenueCatCustomer({
        appUserId,
        nodeEnv: 'production',
        secretApiKey,
        fetcher: async () => Response.json({
          code: 7225,
          message: `Invalid API key ${secretApiKey} for user ${appUserId}`
        }, { status: 401 })
      })).rejects.toMatchObject({
        statusCode: 502,
        message: 'Unable to complete subscription data deletion. No Dispute account data was deleted.'
      });

      const loggedLine = String(errorLog.mock.calls[0]?.[0]);
      expect(JSON.parse(loggedLine)).toMatchObject({
        event: 'account_deletion.revenuecat_failed',
        status: 401,
        code: 7225,
        appUserId: 'cmx7***',
        kind: 'http'
      });
      expect(errorLog).toHaveBeenCalledTimes(1);
      expect(loggedLine).not.toContain(secretApiKey);
      expect(loggedLine).not.toContain(`Bearer ${secretApiKey}`);
      expect(loggedLine).not.toContain(appUserId);
    } finally {
      errorLog.mockRestore();
    }
  });

  it.each([403, 429, 500])('logs RevenueCat HTTP %i failures and returns 502', async (status) => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      await expect(deleteRevenueCatCustomer({
        appUserId: 'cmx7czp3f0000me3mcukszex6',
        nodeEnv: 'production',
        secretApiKey: 'sk_abcdefghijklmnopqrstuvwxyz123456',
        fetcher: async () => Response.json({ code: 'provider_error', message: 'Request failed' }, { status })
      })).rejects.toMatchObject({ statusCode: 502 });

      expect(JSON.parse(String(errorLog.mock.calls[0]?.[0]))).toMatchObject({
        status,
        kind: 'http'
      });
    } finally {
      errorLog.mockRestore();
    }
  });

  it('logs no body content when a RevenueCat error response is not JSON', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      await expect(deleteRevenueCatCustomer({
        appUserId: 'cmx7czp3f0000me3mcukszex6',
        nodeEnv: 'production',
        secretApiKey: 'sk_abcdefghijklmnopqrstuvwxyz123456',
        fetcher: async () => new Response('<html>Internal error</html>', { status: 500 })
      })).rejects.toMatchObject({ statusCode: 502 });

      expect(JSON.parse(String(errorLog.mock.calls[0]?.[0]))).toEqual({
        event: 'account_deletion.revenuecat_failed',
        status: 500,
        appUserId: 'cmx7***',
        kind: 'http'
      });
    } finally {
      errorLog.mockRestore();
    }
  });

  it('sanitizes a string RevenueCat error code before logging it', async () => {
    const secretApiKey = 'sk_abcdefghijklmnopqrstuvwxyz123456';
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      await expect(deleteRevenueCatCustomer({
        appUserId: 'cmx7czp3f0000me3mcukszex6',
        nodeEnv: 'production',
        secretApiKey,
        fetcher: async () => Response.json({ code: secretApiKey, message: 'Request failed' }, { status: 401 })
      })).rejects.toMatchObject({ statusCode: 502 });

      const loggedLine = String(errorLog.mock.calls[0]?.[0]);
      expect(JSON.parse(loggedLine)).toMatchObject({ code: '[redacted]' });
      expect(loggedLine).not.toContain(secretApiKey);
    } finally {
      errorLog.mockRestore();
    }
  });

  it('strips control characters and truncates RevenueCat error messages', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const message = `Failure\n${Array.from({ length: 200 }, () => 'details').join(' ')}`;

    try {
      await expect(deleteRevenueCatCustomer({
        appUserId: 'cmx7czp3f0000me3mcukszex6',
        nodeEnv: 'production',
        secretApiKey: 'sk_abcdefghijklmnopqrstuvwxyz123456',
        fetcher: async () => Response.json({ code: 7225, message }, { status: 401 })
      })).rejects.toMatchObject({ statusCode: 502 });

      const loggedMessage = JSON.parse(String(errorLog.mock.calls[0]?.[0])).message;
      expect(loggedMessage).toHaveLength(160);
      expect(loggedMessage).not.toMatch(/[\r\n]/);
    } finally {
      errorLog.mockRestore();
    }
  });

  it('logs a sanitized network failure and returns 502', async () => {
    const appUserId = 'cmx7czp3f0000me3mcukszex6';
    const secretApiKey = 'sk_abcdefghijklmnopqrstuvwxyz123456';
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      await expect(deleteRevenueCatCustomer({
        appUserId,
        nodeEnv: 'production',
        secretApiKey,
        fetcher: async () => {
          throw new Error(`Bearer ${secretApiKey} failed for ${appUserId}`);
        }
      })).rejects.toMatchObject({ statusCode: 502 });

      const loggedLine = String(errorLog.mock.calls[0]?.[0]);
      expect(JSON.parse(loggedLine)).toMatchObject({
        event: 'account_deletion.revenuecat_failed',
        name: 'Error',
        appUserId: 'cmx7***',
        kind: 'network'
      });
      expect(loggedLine).not.toContain(secretApiKey);
      expect(loggedLine).not.toContain(appUserId);
    } finally {
      errorLog.mockRestore();
    }
  });

  it('fails closed when a network rejection cannot be converted to text', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      await expect(deleteRevenueCatCustomer({
        appUserId: 'cmx7czp3f0000me3mcukszex6',
        nodeEnv: 'production',
        secretApiKey: 'sk_abcdefghijklmnopqrstuvwxyz123456',
        fetcher: async () => {
          throw Object.create(null);
        }
      })).rejects.toMatchObject({ statusCode: 502 });

      expect(errorLog).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(errorLog.mock.calls[0]?.[0]))).toMatchObject({
        kind: 'network',
        name: 'UnknownError'
      });
    } finally {
      errorLog.mockRestore();
    }
  });

  it('fails closed when inspecting a network rejection throws', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const rejection = new Proxy({}, {
      getPrototypeOf() {
        throw new Error('unreadable rejection');
      }
    });

    try {
      await expect(deleteRevenueCatCustomer({
        appUserId: 'cmx7czp3f0000me3mcukszex6',
        nodeEnv: 'production',
        secretApiKey: 'sk_abcdefghijklmnopqrstuvwxyz123456',
        fetcher: async () => {
          throw rejection;
        }
      })).rejects.toMatchObject({ statusCode: 502 });

      expect(errorLog).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(errorLog.mock.calls[0]?.[0]))).toMatchObject({
        kind: 'network',
        name: 'UnknownError'
      });
    } finally {
      errorLog.mockRestore();
    }
  });

  it('does not reveal a short app user ID in a RevenueCat failure log', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      await expect(deleteRevenueCatCustomer({
        appUserId: 'abc',
        nodeEnv: 'production',
        secretApiKey: 'sk_abcdefghijklmnopqrstuvwxyz123456',
        fetcher: async () => Response.json({ code: 7225, message: 'Request failed' }, { status: 401 })
      })).rejects.toMatchObject({ statusCode: 502 });

      const loggedLine = String(errorLog.mock.calls[0]?.[0]);
      expect(JSON.parse(loggedLine)).toMatchObject({ appUserId: '***' });
      expect(loggedLine).not.toContain('abc');
    } finally {
      errorLog.mockRestore();
    }
  });

  it.each([
    ['200', () => Response.json({ deleted: true })],
    ['404', () => new Response(null, { status: 404 })]
  ])('does not log for RevenueCat %s responses', async (_label, createResponse) => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      await expect(deleteRevenueCatCustomer({
        appUserId: 'cmx7czp3f0000me3mcukszex6',
        nodeEnv: 'production',
        secretApiKey: 'sk_abcdefghijklmnopqrstuvwxyz123456',
        fetcher: async () => createResponse()
      })).resolves.toBeUndefined();
      expect(errorLog).not.toHaveBeenCalled();
    } finally {
      errorLog.mockRestore();
    }
  });

  it('leaves account data in place when RevenueCat customer deletion fails', async () => {
    const previousSecretApiKey = env.revenueCat.secretApiKey;
    const secretApiKey = 'sk_abcdefghijklmnopqrstuvwxyz123456';
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    (env.revenueCat as { secretApiKey: string }).secretApiKey = secretApiKey;

    try {
      await registerAndVerify('credentials-fail-closed@example.com');
      const user = await prisma.user.findUniqueOrThrow({
        where: { email: 'credentials-fail-closed@example.com' }
      });
      await prisma.company.create({
        data: {
          userId: user.id,
          name: 'Fail Closed Company',
          contactPerson: 'Test Contact',
          email: 'contact@example.com',
          phone: '+65 9000 0000',
          address: 'Test address',
          notes: ''
        }
      });

      const fetcher = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('RevenueCat unavailable'));
      try {
        await expect(deleteAccountWithCredentials({
          email: 'credentials-fail-closed@example.com',
          password: 'Password123!'
        })).rejects.toMatchObject({ statusCode: 502 });
      } finally {
        fetcher.mockRestore();
      }

      expect(await prisma.user.findUnique({ where: { id: user.id } })).not.toBeNull();
      expect(await prisma.company.count({ where: { userId: user.id } })).toBe(1);
    } finally {
      (env.revenueCat as { secretApiKey: string }).secretApiKey = previousSecretApiKey;
      errorLog.mockRestore();
    }
  });

  it('allows permanent deletion through the public web form with valid credentials', async () => {
    await registerAndVerify('web-delete@example.com');
    const form = new URLSearchParams({
      email: 'web-delete@example.com',
      password: 'Password123!',
      confirmation: 'DELETE',
      requestId: '33333333-3333-4333-8333-333333333333'
    });
    const response = await fetch(`${baseUrl}/account-deletion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString()
    });
    expect(response.status).toBe(200);
    const page = await response.text();
    expect(page).toContain('Account deleted');
    expect(page).toContain('has been deleted');
    expect(page).toContain('Request number: 33333333-3333-4333-8333-333333333333');
    expect(await prisma.user.findUnique({
      where: { email: 'web-delete@example.com' }
    })).toBeNull();
  });

  it('shows plain result messages when the web deletion form is unconfirmed or credentials are wrong', async () => {
    const unconfirmed = await fetch(`${baseUrl}/account-deletion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ confirmation: 'NOPE' }).toString()
    });
    expect(unconfirmed.status).toBe(400);
    const unconfirmedPage = await unconfirmed.text();
    expect(unconfirmedPage).toContain('Not deleted yet');
    expect(unconfirmedPage).toContain('Type DELETE exactly as shown to confirm.');

    const wrongLogin = await fetch(`${baseUrl}/account-deletion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        email: 'missing@example.com',
        password: 'Password123!',
        confirmation: 'DELETE'
      }).toString()
    });
    expect(wrongLogin.status).toBe(401);
    expect(await wrongLogin.text()).toContain('The email or password is wrong. Nothing was deleted.');
  });

  it('rejects protected requests without auth', async () => {
    const response = await fetch(`${baseUrl}/test/protected`);

    expect(response.status).toBe(401);
  });

  it('accepts protected requests with valid auth', async () => {
    const cookie = await registerAndVerify('worker@example.com');

    const response = await fetch(`${baseUrl}/test/protected`, {
      headers: { Cookie: cookie }
    });

    expect(response.status).toBe(200);
    const body = await jsonBody<AuthUserResponse>(response);
    expect(body.user).toMatchObject({
      email: 'worker@example.com',
      role: 'WORKER'
    });
  });

  it('does not register test routes on the default app', async () => {
    const { app } = await import('../src/app.js');
    const defaultAppServer = createServer(app);
    await new Promise<void>((resolve) => {
      defaultAppServer.listen(0, '127.0.0.1', resolve);
    });
    const address = defaultAppServer.address() as AddressInfo;

    try {
      const response = await fetch(`http://127.0.0.1:${address.port}/test/protected`);

      expect(response.status).toBe(404);
    } finally {
      await new Promise<void>((resolve, reject) => {
        defaultAppServer.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  function postJson(path: string, body: unknown, cookie?: string): Promise<Response> {
    return fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {})
      },
      body: JSON.stringify(body)
    });
  }

  function deleteJson(path: string, body: unknown, cookie?: string): Promise<Response> {
    return fetch(`${baseUrl}${path}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {})
      },
      body: JSON.stringify(body)
    });
  }

  async function registerAndVerify(email: string): Promise<string> {
    const registered = await postJson('/auth/register', {
      email,
      password: 'Password123!',
      fullName: 'Test Worker',
      phone: '+65 9000 0000'
    });
    const body = await jsonBody<AuthUserResponse>(registered);
    const verified = await postJson('/auth/verify-email', {
      email,
      code: body.devVerificationCode
    });
    expect(verified.status).toBe(200);
    return sessionCookie(verified);
  }
});

function sessionCookie(response: Response): string {
  const setCookie = response.headers.get('set-cookie');
  expect(setCookie).toBeTruthy();
  return setCookie?.split(';')[0] ?? '';
}

async function jsonBody<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}
