import jwt from 'jsonwebtoken';
import { describe, expect, it, vi } from 'vitest';
import { renderAdminDashboardPage, renderAdminLoginPage } from '../src/modules/admin/admin.page.js';
import {
  authCookieName,
  defaultSessionDays,
  rememberedAdminSessionDays,
  setAuthCookie,
  signAuthToken
} from '../src/middleware/auth.js';

const adminUser = { id: 'admin-test-id', email: 'admin@example.test', role: 'ADMIN' as const };

describe('admin Option A pages', () => {
  it('keeps overview, recent-signup, More, and all existing admin controls in the dashboard', () => {
    const page = renderAdminDashboardPage();

    for (const label of ['Total users', 'New this week', 'On trial', 'Paid', 'Recent signups']) {
      expect(page).toContain(label);
    }
    expect(page).toContain("timeZone: 'Asia/Singapore'");
    expect(page).toContain("users.slice(0, 5)");
    expect(page).toContain("return /\\b(test|john doe|jane doe|example)\\b/i.test(name)");
    expect(page).toContain('>Test</span>');
    expect(page).toContain('id="more-toggle"');
    expect(page).toContain('id="more-content"');
    expect(page).toContain('mrrByCurrency');
    for (const control of [
      'id="logout"', 'id="search"', 'id="status-filter"', 'Choose account action',
      'id="close-detail"', 'id="suspend"', 'id="unsuspend"', 'id="reset-trial"',
      'id="extend-trial"', 'id="set-expiry"', 'id="end-trial"', 'id="delete-user"', 'Audit log'
    ]) {
      expect(page).toContain(control);
    }
  });

  it('provides password-manager-friendly admin sign-in with an eye toggle and no client persistence', () => {
    const page = renderAdminLoginPage();

    expect(page).toContain('<form id="login-form" method="post" action="/admin/login">');
    expect(page).toContain('id="email" name="email" type="email" autocomplete="username"');
    expect(page).toContain('id="password" name="password" type="password" autocomplete="current-password"');
    expect(page).toContain('id="password-toggle"');
    expect(page).toContain("password.type = showing ? 'password' : 'text'");
    expect(page).toContain('id="remember-me" name="rememberMe" type="checkbox"');
    expect(page).toContain('rememberMe: document.getElementById(\'remember-me\').checked');
    expect(page).toContain('id="forgot-toggle"');
    expect(page).toContain("addEventListener('submit'");
    expect(page).not.toContain('localStorage');
    expect(page).not.toContain('sessionStorage');
  });
});

describe('admin remember-me session duration', () => {
  it('keeps the default seven-day cookie and JWT unless admin remember-me is selected', () => {
    const cookie = vi.fn();
    setAuthCookie({ cookie } as never, adminUser);
    const [name, token, options] = cookie.mock.calls[0] as [string, string, { maxAge: number; httpOnly: boolean; sameSite: string; secure: boolean }];
    const payload = jwt.decode(token) as jwt.JwtPayload;

    expect(name).toBe(authCookieName);
    expect(options.maxAge).toBe(defaultSessionDays * 24 * 60 * 60 * 1000);
    expect(options).toMatchObject({ httpOnly: true, sameSite: 'lax' });
    expect((payload.exp ?? 0) - (payload.iat ?? 0)).toBe(defaultSessionDays * 24 * 60 * 60);
  });

  it('uses a 30-day cookie and JWT only when admin remember-me is selected', () => {
    const cookie = vi.fn();
    setAuthCookie({ cookie } as never, adminUser, { rememberMe: true });
    const [, token, options] = cookie.mock.calls[0] as [string, string, { maxAge: number }];
    const payload = jwt.decode(token) as jwt.JwtPayload;

    expect(options.maxAge).toBe(rememberedAdminSessionDays * 24 * 60 * 60 * 1000);
    expect((payload.exp ?? 0) - (payload.iat ?? 0)).toBe(rememberedAdminSessionDays * 24 * 60 * 60);
    expect(jwt.decode(signAuthToken(adminUser)) as jwt.JwtPayload).toMatchObject({ sub: adminUser.id });
  });

  it('does not extend the normal worker/app session duration', () => {
    const cookie = vi.fn();
    setAuthCookie({ cookie } as never, { id: 'worker-test-id', email: 'worker@example.test', role: 'WORKER' });
    const [, token, options] = cookie.mock.calls[0] as [string, string, { maxAge: number }];
    const payload = jwt.decode(token) as jwt.JwtPayload;

    expect(options.maxAge).toBe(defaultSessionDays * 24 * 60 * 60 * 1000);
    expect((payload.exp ?? 0) - (payload.iat ?? 0)).toBe(defaultSessionDays * 24 * 60 * 60);
  });
});
