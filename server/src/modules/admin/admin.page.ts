export function renderAdminLoginPage(): string {
  return pageShell(
    'Admin sign in',
    `
      <section class="panel auth-panel">
        <div class="eyebrow">DISPUTE ADMIN</div>
        <h1>Admin sign in</h1>
        <p>Use your authorized administrator email and password. Email verification codes are not required for admin sign-in.</p>
        <form id="login-form" method="post" action="/admin/login">
          <label>Email<input id="email" name="email" type="email" autocomplete="username" required /></label>
          <label>Password
            <span class="password-field"><input id="password" name="password" type="password" autocomplete="current-password" required /><button id="password-toggle" class="password-toggle" type="button" aria-label="Show password" aria-pressed="false" title="Show password">Show</button></span>
          </label>
          <label class="remember"><input id="remember-me" name="rememberMe" type="checkbox" /> <span>Remember me <small>Keep this admin session on this device for 30 days.</small></span></label>
          <button type="submit">Sign in</button>
          <button id="forgot-toggle" class="secondary" type="button">Forgot password?</button>
          <div id="status" class="status"></div>
        </form>

        <section id="reset-panel" class="reset-box hidden">
          <h2>Reset password</h2>
          <p>Enter the same admin email. We will send the standard DISPUTE 6-digit reset code if the account exists.</p>
          <label>Email<input id="reset-email" type="email" autocomplete="email" /></label>
          <button id="send-reset" type="button">Send reset code</button>
          <div id="reset-step-two" class="hidden">
            <label>6-digit code<input id="reset-code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" /></label>
            <label>New password<input id="new-password" type="password" minlength="8" autocomplete="new-password" /></label>
            <label>Confirm new password<input id="confirm-new-password" type="password" minlength="8" autocomplete="new-password" /></label>
            <button id="complete-reset" type="button">Reset password</button>
          </div>
          <div id="reset-status" class="status"></div>
        </section>
      </section>
      <script>
        const apiPrefix = location.pathname.startsWith('/api/dispute/') ? '/api/dispute' : '';
        function apiPath(path) { return apiPrefix + path; } // Keep admin requests on the website origin when proxied.

        document.getElementById('login-form').addEventListener('submit', async (event) => {
          event.preventDefault();
          const status = document.getElementById('status');
          status.textContent = 'Signing in...';
          const response = await fetch(apiPath('/admin/login'), {
            method: 'POST',
            headers: {'content-type': 'application/json'},
            credentials: 'include',
            body: JSON.stringify({
              email: document.getElementById('email').value,
              password: document.getElementById('password').value,
              rememberMe: document.getElementById('remember-me').checked
            })
          });
          const body = await response.json().catch(() => ({}));
          if (!response.ok) {
            status.textContent = body.error || 'Sign in failed.';
            return;
          }
          const adminCheck = await fetch(apiPath('/admin/metrics'), { credentials: 'include' });
          if (!adminCheck.ok) {
            await fetch(apiPath('/auth/logout'), { method: 'POST', credentials: 'include' }).catch(() => {});
            status.textContent = 'This account is not authorized for admin access.';
            return;
          }
          location.href = apiPath('/admin');
        });

        document.getElementById('password-toggle').addEventListener('click', () => {
          const password = document.getElementById('password');
          const toggle = document.getElementById('password-toggle');
          const showing = password.type === 'text';
          password.type = showing ? 'password' : 'text';
          toggle.setAttribute('aria-pressed', String(!showing));
          toggle.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
          toggle.setAttribute('title', showing ? 'Show password' : 'Hide password');
          toggle.textContent = showing ? 'Show' : 'Hide';
        });

        document.getElementById('forgot-toggle').addEventListener('click', () => {
          const panel = document.getElementById('reset-panel');
          panel.classList.toggle('hidden');
          const loginEmail = document.getElementById('email').value.trim();
          if (loginEmail && !document.getElementById('reset-email').value) {
            document.getElementById('reset-email').value = loginEmail;
          }
        });

        document.getElementById('send-reset').addEventListener('click', async () => {
          const resetStatus = document.getElementById('reset-status');
          const email = document.getElementById('reset-email').value.trim();
          if (!email) {
            resetStatus.textContent = 'Enter your email address.';
            return;
          }
          resetStatus.textContent = 'Sending reset code...';
          const response = await fetch(apiPath('/auth/forgot-password'), {
            method: 'POST',
            headers: {'content-type': 'application/json'},
            body: JSON.stringify({ email })
          });
          const body = await response.json().catch(() => ({}));
          if (!response.ok) {
            resetStatus.textContent = body.error || 'Unable to send reset code.';
            return;
          }
          document.getElementById('reset-step-two').classList.remove('hidden');
          resetStatus.textContent = body.message || 'If this email is registered, a reset code has been sent.';
        });

        document.getElementById('complete-reset').addEventListener('click', async () => {
          const resetStatus = document.getElementById('reset-status');
          const email = document.getElementById('reset-email').value.trim();
          const code = document.getElementById('reset-code').value.trim();
          const password = document.getElementById('new-password').value;
          const confirmPassword = document.getElementById('confirm-new-password').value;

          if (code.length !== 6 || [...code].some((character) => character < '0' || character > '9')) {
            resetStatus.textContent = 'Enter the 6-digit reset code.';
            return;
          }
          if (password.length < 8) {
            resetStatus.textContent = 'Password must be at least 8 characters.';
            return;
          }
          if (password !== confirmPassword) {
            resetStatus.textContent = 'Passwords do not match.';
            return;
          }

          resetStatus.textContent = 'Resetting password...';
          const response = await fetch(apiPath('/auth/reset-password'), {
            method: 'POST',
            headers: {'content-type': 'application/json'},
            body: JSON.stringify({ email, code, password })
          });
          const body = await response.json().catch(() => ({}));
          if (!response.ok) {
            resetStatus.textContent = body.error || 'Password reset failed.';
            return;
          }

          document.getElementById('email').value = email;
          document.getElementById('password').value = '';
          document.getElementById('reset-panel').classList.add('hidden');
          resetStatus.textContent = '';
          document.getElementById('status').textContent = 'Password reset successful. Sign in with your new password.';
        });
      </script>
    `
  );
}

export function renderAdminDashboardPage(): string {
  return pageShell(
    'Admin console',
    `
      <header class="topbar">
        <div>
          <div class="eyebrow">DISPUTE ADMIN</div>
          <h1>Administrator console</h1>
        </div>
        <button id="logout" class="secondary">Sign out</button>
      </header>

      <section class="overview">
        <p class="section-kicker">Overview</p>
        <div id="overview-metrics" class="overview-metrics"></div>
      </section>

      <section class="panel recent-panel">
        <div class="section-heading">
          <div>
            <h2>Recent signups</h2>
            <p>Newest first &middot; times in Asia/Singapore (SGT).</p>
          </div>
        </div>
        <div id="recent-signups" class="recent-signups" aria-live="polite"></div>
      </section>

      <button id="more-toggle" class="more-toggle" type="button" aria-expanded="false" aria-controls="more-content">
        <span>More</span><small>Remaining statistics, user tools and audit log</small><span class="more-indicator" aria-hidden="true">+</span>
      </button>

      <section id="more-content" class="hidden">
        <section class="panel more-stats-panel">
          <div class="section-heading">
            <div>
              <h2>More statistics</h2>
              <p>Account status, trial health, conversion and recurring revenue.</p>
            </div>
          </div>
          <div id="metrics" class="metrics"></div>
        </section>

      <section class="panel">
        <div class="search-row">
          <div>
            <h2>Users</h2>
            <p>Search by email, name, phone or user ID.</p>
          </div>
          <div class="search-controls">
            <input id="search" placeholder="Search users" />
            <select id="status-filter">
              <option value="">All statuses</option>
              <option>ACTIVE</option>
              <option>PENDING_EMAIL_VERIFICATION</option>
              <option>SUSPENDED</option>
            </select>
            <button id="search-button">Search</button>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>User / quick actions</th><th>Status</th><th>Created</th><th>Last seen</th><th>Trial / subscription</th></tr></thead>
            <tbody id="users"></tbody>
          </table>
        </div>
      </section>

      <section id="detail-panel" class="panel hidden">
        <div class="detail-header">
          <div>
            <div class="eyebrow">USER ACCOUNT</div>
            <h2 id="detail-title"></h2>
          </div>
          <button id="close-detail" class="secondary">Close</button>
        </div>
        <div id="detail"></div>
        <div class="actions">
          <button id="suspend">Suspend</button>
          <button id="unsuspend" class="secondary">Unsuspend</button>
          <button id="reset-trial">Reset 30-day trial</button>
          <button id="extend-trial" class="secondary">Extend trial</button>
          <button id="set-expiry" class="secondary">Set trial expiry</button>
          <button id="end-trial" class="secondary">End trial</button>
          <button id="delete-user" class="danger">Delete account</button>
        </div>
      </section>

      <section class="panel">
        <h2>Audit log</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>When</th><th>Action</th><th>Target</th><th>Reason</th></tr></thead>
            <tbody id="audit"></tbody>
          </table>
        </div>
      </section>
      </section>

      <script>
        const apiPrefix = location.pathname.startsWith('/api/dispute/') ? '/api/dispute' : '';
        function apiPath(path) { return apiPrefix + path; }

        const state = { selectedUserId: null };

        function fmt(value) {
          if (!value) return '—';
          const date = new Date(value);
          if (Number.isNaN(date.getTime())) return String(value);
          return new Intl.DateTimeFormat('en-SG', {
            timeZone: 'Asia/Singapore',
            day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
          }).format(date) + ' SGT';
        }

        async function api(path, init = {}) {
          const response = await fetch(apiPath(path), {
            ...init,
            credentials: 'include',
            headers: { 'content-type': 'application/json', ...(init.headers || {}) }
          });
          if (response.status === 401 || response.status === 403) {
            location.href = apiPath('/admin/login');
            throw new Error('Admin authentication required');
          }
          const body = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(body.error || 'Request failed');
          return body;
        }

        async function loadMetrics() {
          const { metrics } = await api('/admin/metrics');
          const overviewItems = [
            ['Total users', metrics.totalUsers],
            ['New this week', metrics.newUsers7d],
            ['On trial', metrics.trialingSubscriptions],
            ['Paid', metrics.activeSubscriptions]
          ];
          const items = [
            ['Active users', metrics.activeUsers],
            ['Pending verification', metrics.pendingUsers],
            ['Pre-launch robots', metrics.prelaunchRobotUsers],
            ['Suspended', metrics.suspendedUsers],
            ['30-day active', metrics.monthlyActiveUsers],
            ['New users · 7d', metrics.newUsers7d],
            ['New users · 30d', metrics.newUsers30d],
            ['Trialing', metrics.trialingSubscriptions],
            ['Trials expiring · 7d', metrics.trialsExpiring7d],
            ['Expired trials', metrics.expiredTrials],
            ['Active subscriptions', metrics.activeSubscriptions],
            ['Paid conversion', metrics.paidConversionRate + '%'],
            ['Default trial', metrics.defaultTrialDays + ' days'],
            ['Past due subscriptions', metrics.pastDueSubscriptions],
            ['Cancelled subscriptions', metrics.canceledSubscriptions],
            ...Object.entries(metrics.mrrByCurrency || {}).map(([currency, cents]) => ['MRR · ' + currency, formatCurrency(cents, currency)]),
            ['Generated', fmt(metrics.generatedAt)]
          ];
          document.getElementById('overview-metrics').innerHTML = overviewItems
            .map(([label, value]) => '<article class="overview-card"><span>' + label + '</span><b>' + value + '</b></article>')
            .join('');
          document.getElementById('metrics').innerHTML = items
            .map(([label, value]) => '<div class="metric"><span>' + label + '</span><b>' + value + '</b></div>')
            .join('');
        }

        async function loadUsers() {
          const q = encodeURIComponent(document.getElementById('search').value.trim());
          const status = encodeURIComponent(document.getElementById('status-filter').value);
          const { users } = await api('/admin/users?q=' + q + '&status=' + status + '&limit=100');
          document.getElementById('recent-signups').innerHTML = users.slice(0, 5).map((user) => {
            const name = user.profile?.fullName || user.email;
            const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?';
            return '<article class="recent-row" data-user-id="' + user.id + '">' +
              '<div class="avatar">' + escapeHtml(initials) + '</div>' +
              '<div class="recent-user"><b>' + escapeHtml(name) + '</b><small>' + fmt(user.createdAt) + '</small></div>' +
              '<div class="chips">' + (user.isPrelaunchRobot ? '<span class="chip chip-test">Pre-launch robot</span>' : '') + userChips(user) + '</div></article>';
          }).join('') || '<p class="empty">No signups yet.</p>';
          document.querySelectorAll('#recent-signups [data-user-id]').forEach((row) => {
            row.addEventListener('click', () => openUser(row.dataset.userId));
          });
          document.getElementById('users').innerHTML = users.map((user) => {
            const sub = user.subscription;
            const access = sub
              ? sub.status + (sub.trialEndsAt ? ' · trial ends ' + fmt(sub.trialEndsAt) : '')
              : 'NONE';
            const name = user.profile?.fullName || user.email;
            return '<tr data-user-id="' + user.id + '"><td><b>' + escapeHtml(name) + '</b><br><small>' + escapeHtml(user.email) + '</small>' + (user.isPrelaunchRobot ? '<br><span class="chip chip-test">Pre-launch robot</span>' : '') +
              '<div class="row-actions"><select aria-label="Choose account action">' +
                '<option value="">Choose action</option>' +
                (user.status === 'SUSPENDED'
                  ? '<option value="unsuspend">Restore account</option>'
                  : '<option value="suspend">Suspend account</option>') +
                '<option value="delete">Delete account</option>' +
                '<option value="extend7">Extend trial by 7 days</option>' +
                '<option value="extend30">Extend trial by 30 days</option>' +
              '</select><button type="button">Apply</button></div></td><td>' + user.status + '</td><td>' + fmt(user.createdAt) + '</td><td>' + fmt(user.lastSeenAt) + '</td><td>' + escapeHtml(access) + '</td></tr>';
          }).join('');
          document.querySelectorAll('#users tr').forEach((row, index) => {
            const user = users[index];
            row.addEventListener('click', () => openUser(row.dataset.userId));
            const quickActions = row.querySelector('.row-actions');
            quickActions.addEventListener('click', (event) => event.stopPropagation());
            quickActions.querySelector('button').addEventListener('click', (event) => {
              event.stopPropagation();
              const select = quickActions.querySelector('select');
              const selectedAction = select.value;
              select.value = '';
              runQuickAction(user, selectedAction);
            });
          });
        }

        function userChips(user) {
          const name = user.profile?.fullName || user.email || '';
          const chips = [];
          if (isTestAccount(name)) chips.push('<span class="chip chip-test">Test</span>');
          if (user.status === 'PENDING_EMAIL_VERIFICATION') chips.push('<span class="chip chip-pending">Unverified</span>');
          else if (user.status === 'SUSPENDED') chips.push('<span class="chip chip-suspended">Suspended</span>');
          else if (user.subscription?.status === 'TRIALING') chips.push('<span class="chip chip-trial">Trial</span>');
          else if (user.subscription?.status === 'ACTIVE') chips.push('<span class="chip chip-paid">Paid</span>');
          else chips.push('<span class="chip chip-active">Active</span>');
          return chips.join('');
        }

        function isTestAccount(name) {
          return /\\b(test|john doe|jane doe|example)\\b/i.test(name);
        }

        function formatCurrency(cents, currency) {
          return new Intl.NumberFormat('en-SG', { style: 'currency', currency, minimumFractionDigits: 2 }).format(Number(cents || 0) / 100);
        }

        async function openUser(userId) {
          const { user } = await api('/admin/users/' + encodeURIComponent(userId));
          state.selectedUserId = user.id;
          document.getElementById('detail-panel').classList.remove('hidden');
          document.getElementById('detail-title').textContent = user.profile?.fullName || user.email;
          const s = user.subscription;
          document.getElementById('detail').innerHTML =
            '<div class="detail-grid">' +
              '<div><span>Email</span><b>' + escapeHtml(user.email) + '</b></div>' +
              '<div><span>User ID</span><b><code>' + escapeHtml(user.id) + '</code></b></div>' +
              '<div><span>Status</span><b>' + escapeHtml(user.status) + '</b></div>' +
              '<div><span>Role</span><b>' + escapeHtml(user.role) + '</b></div>' +
              '<div><span>Verified</span><b>' + fmt(user.emailVerifiedAt) + '</b></div>' +
              '<div><span>Last seen</span><b>' + fmt(user.lastSeenAt) + '</b></div>' +
              '<div><span>Trial ends</span><b>' + fmt(s?.trialEndsAt) + '</b></div>' +
              '<div><span>Subscription</span><b>' + escapeHtml(s?.status || 'NONE') + '</b></div>' +
            '</div>';
        }

        async function loadAudit() {
          const { audit } = await api('/admin/audit?limit=100');
          document.getElementById('audit').innerHTML = audit.map((row) =>
            '<tr><td>' + fmt(row.createdAt) + '</td><td>' + escapeHtml(row.action) + '</td><td><code>' + escapeHtml(row.targetUserId || '—') + '</code></td><td>' + escapeHtml(row.reason) + '</td></tr>'
          ).join('');
        }

        function escapeHtml(value) {
          return String(value ?? '')
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')
            .replaceAll('"', '&quot;')
            .replaceAll("'", '&#039;');
        }

        async function action(path, method, body) {
          if (!state.selectedUserId) return;
          try {
            await api('/admin/users/' + encodeURIComponent(state.selectedUserId) + path, {
              method,
              body: JSON.stringify(body)
            });
            await Promise.all([loadMetrics(), loadUsers(), loadAudit()]);
            await openUser(state.selectedUserId).catch(() => {
              document.getElementById('detail-panel').classList.add('hidden');
              state.selectedUserId = null;
            });
          } catch (error) {
            alert(error.message);
          }
        }

        async function runQuickAction(user, selectedAction) {
          if (!selectedAction) {
            alert('Choose an account action first.');
            return;
          }
          const name = user.profile?.fullName || user.email;
          state.selectedUserId = user.id;

          if (selectedAction === 'delete') {
            if (!confirm('Permanently delete the account for ' + user.email + '? This cannot be undone.')) return;
            const reason = prompt('Reason for permanent deletion:');
            if (!reason || reason.trim().length < 3) return;
            const confirmation = prompt('Type DELETE to permanently delete this account:');
            if (confirmation === 'DELETE') {
              await action('', 'DELETE', { confirmation, reason }, user.id);
            }
            return;
          }

          if (selectedAction === 'suspend' || selectedAction === 'unsuspend') {
            const verb = selectedAction === 'suspend' ? 'suspend' : 'restore';
            if (!confirm('Are you sure you want to ' + verb + ' access for ' + name + '?')) return;
            const reason = prompt('Reason for this account access change:');
            if (!reason || reason.trim().length < 3) return;
            const endpoint = selectedAction === 'suspend' ? '/suspend' : '/unsuspend';
            await action(endpoint, 'POST', { reason }, user.id);
            return;
          }

          const days = selectedAction === 'extend7' ? 7 : 30;
          if (!confirm('Add ' + days + ' days to the trial for ' + name + '?')) return;
          const reason = prompt('Reason for the ' + days + '-day trial extension:');
          if (!reason || reason.trim().length < 3) return;
          await action('/trial', 'POST', { action: 'extend', days, reason }, user.id);
        }

        document.getElementById('search-button').onclick = loadUsers;
        document.getElementById('search').addEventListener('keydown', (event) => {
          if (event.key === 'Enter') loadUsers();
        });
        document.getElementById('more-toggle').onclick = () => {
          const panel = document.getElementById('more-content');
          const toggle = document.getElementById('more-toggle');
          const isOpen = panel.classList.toggle('hidden') === false;
          toggle.setAttribute('aria-expanded', String(isOpen));
          toggle.classList.toggle('is-open', isOpen);
        };
        document.getElementById('close-detail').onclick = () => {
          state.selectedUserId = null;
          document.getElementById('detail-panel').classList.add('hidden');
        };
        document.getElementById('logout').onclick = async () => {
          await fetch(apiPath('/auth/logout'), { method: 'POST', credentials: 'include' });
          location.href = '/admin/login';
        };
        document.getElementById('suspend').onclick = () => {
          const reason = prompt('Reason for suspension:');
          if (reason) action('/suspend', 'POST', { reason });
        };
        document.getElementById('unsuspend').onclick = () => {
          const reason = prompt('Reason for unsuspension:');
          if (reason) action('/unsuspend', 'POST', { reason });
        };
        document.getElementById('reset-trial').onclick = () => {
          const reason = prompt('Reason for resetting the 30-day trial:');
          if (reason) action('/trial', 'POST', { action: 'reset30', reason });
        };
        document.getElementById('extend-trial').onclick = () => {
          const days = prompt('How many days to extend?', '7');
          const reason = days ? prompt('Reason for extension:') : null;
          if (days && reason) action('/trial', 'POST', { action: 'extend', days: Number(days), reason });
        };
        document.getElementById('set-expiry').onclick = () => {
          const expiresAt = prompt('New trial expiry (ISO date/time, e.g. 2026-11-30T23:59:59+08:00):');
          const reason = expiresAt ? prompt('Reason for custom expiry:') : null;
          if (expiresAt && reason) action('/trial', 'POST', { action: 'set', expiresAt, reason });
        };
        document.getElementById('end-trial').onclick = () => {
          const reason = prompt('Reason for ending trial:');
          if (reason && confirm('End this trial now?')) action('/trial', 'POST', { action: 'end', reason });
        };
        document.getElementById('delete-user').onclick = () => {
          const reason = prompt('Reason for permanent deletion:');
          if (!reason) return;
          const confirmation = prompt('Type DELETE to permanently delete this account:');
          if (confirmation === 'DELETE') action('', 'DELETE', { confirmation, reason });
        };

        Promise.all([loadMetrics(), loadUsers(), loadAudit()]).catch((error) => {
          console.error(error);
        });
      </script>
    `
  );
}

function pageShell(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex,nofollow" />
  <title>${title} | DISPUTE</title>
  <style>
    :root{--bg:#050806;--panel:#0B120D;--line:#273229;--muted:#aeb9aa;--lime:#96FF12;--text:#F5F7F5;--danger:#ff7272}
    *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:Inter,Arial,sans-serif}
    main{max-width:1240px;margin:auto;padding:34px 20px 80px}.eyebrow,.section-kicker{color:var(--lime);font-weight:900;letter-spacing:.12em;font-size:12px}.section-kicker{margin:0 0 12px}
    h1{font-size:42px;margin:8px 0 12px}h2{font-size:26px;margin:0 0 8px}p,small{color:var(--muted);line-height:1.5}
    .panel{background:var(--panel);border:1px solid var(--line);border-radius:20px;padding:24px;margin:22px 0}.auth-panel{width:100%;max-width:520px;margin:80px auto;min-width:0}.auth-panel p{max-width:100%;overflow-wrap:anywhere}.reset-box{margin-top:24px;padding-top:22px;border-top:1px solid var(--line)}
    label{display:grid;gap:7px;margin:14px 0;font-weight:700}input,select{background:#070b08;color:#fff;border:1px solid #3a493d;border-radius:10px;padding:12px;font:inherit}
    button{background:var(--lime);border:0;border-radius:10px;padding:11px 14px;font-weight:900;cursor:pointer}.secondary{background:#182019;color:#fff;border:1px solid #3a493d}.danger{background:#5a1717;color:#ffd8d8}
    .password-field{display:grid;grid-template-columns:minmax(0,1fr) auto;width:100%;min-width:0}.password-field input{grid-column:1/3;grid-row:1;min-width:0;padding-right:64px}.password-toggle{grid-column:2;grid-row:1;align-self:center;margin-right:6px;z-index:1;padding:7px 9px;background:transparent;color:var(--text);font-size:13px;line-height:1;white-space:nowrap}.remember{display:flex;grid-template-columns:auto 1fr;align-items:start;gap:9px;font-size:14px}.remember input{margin-top:3px}.remember small{display:block;font-weight:400}
    .topbar,.detail-header,.search-row,.section-heading{display:flex;justify-content:space-between;gap:20px;align-items:center}.overview-metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}.overview-card{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:22px;min-height:130px}.overview-card span,.metric span{display:block;color:var(--muted);font-size:13px}.overview-card b{display:block;font-size:38px;margin-top:16px}.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.metric{background:#070b08;border:1px solid var(--line);border-radius:16px;padding:16px}.metric b{display:block;font-size:26px;margin-top:5px;word-break:break-word}
    .recent-panel{padding-bottom:10px}.recent-signups{display:grid}.recent-row{display:flex;align-items:center;gap:13px;border-top:1px solid var(--line);padding:15px 0;cursor:pointer}.recent-row:first-child{border-top:0}.avatar{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:#172219;color:var(--lime);font-size:13px;font-weight:900}.recent-user{display:grid;gap:2px;min-width:0}.recent-user b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.chips{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}.chip{border-radius:999px;padding:5px 9px;font-size:12px;font-weight:800;border:1px solid transparent}.chip-test{background:#38264d;color:#e7c9ff;border-color:#7953a1}.chip-pending{background:#3f3314;color:#ffe181;border-color:#7d6420}.chip-suspended{background:#401b1b;color:#ffb2b2;border-color:#813434}.chip-trial{background:#173745;color:#9ce8ff;border-color:#2f7893}.chip-paid{background:#203d18;color:#caff9b;border-color:#4d9435}.chip-active{background:#172219;color:#b5d3ae;border-color:#3d5a3d}.empty{margin:8px 0 18px}
    .more-toggle{width:100%;display:flex;align-items:center;gap:10px;text-align:left;background:#121a13;color:var(--text);border:1px solid var(--line);border-radius:14px;padding:15px 18px}.more-toggle small{font-weight:500}.more-indicator{margin-left:auto;font-size:22px;line-height:1}.more-toggle.is-open .more-indicator{transform:rotate(45deg)}.more-stats-panel{margin-top:14px}
    .search-controls{display:flex;gap:8px;flex-wrap:wrap}.table-wrap{overflow:auto}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:12px;border-bottom:1px solid #243027;white-space:nowrap}tbody tr{cursor:pointer}tbody tr:hover{background:#111812}
    .detail-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.detail-grid>div{border:1px solid #2c382f;border-radius:12px;padding:12px}.detail-grid span{display:block;color:var(--muted);font-size:12px}.detail-grid b{display:block;margin-top:4px;word-break:break-word}
    .actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:20px}.row-actions{display:flex;gap:6px;align-items:center;margin-top:9px}.row-actions select{min-width:0;width:150px;max-width:48vw;padding:8px;font-size:12px}.row-actions button{padding:8px 10px;font-size:12px;white-space:nowrap}#users td:first-child{white-space:normal;min-width:220px}.hidden{display:none}.status{min-height:22px;color:#ffb0b0;margin-top:10px}
    code{font-size:12px;color:#d9e3d5}@media(max-width:900px){.overview-metrics,.metrics{grid-template-columns:repeat(2,1fr);min-width:0}.detail-grid{grid-template-columns:repeat(2,1fr)}.topbar,.search-row{align-items:flex-start;flex-direction:column}}@media(max-width:520px){main{padding:22px 15px 56px;min-width:0}h1{font-size:34px;overflow-wrap:anywhere}.panel{padding:18px;border-radius:16px}.auth-panel{margin:40px 0}.auth-panel h1,.auth-panel p{max-width:100%;overflow-wrap:anywhere}.overview-card{min-width:0;min-height:112px;padding:17px}.overview-card b{font-size:31px}.recent-row{align-items:flex-start;flex-wrap:wrap}.chips{flex-basis:calc(100% - 53px);width:calc(100% - 53px);max-width:none;margin-left:53px;justify-content:flex-start}.metrics,.detail-grid{grid-template-columns:1fr}.section-heading{align-items:flex-start}.search-controls{width:100%}.search-controls input,.search-controls select{width:100%}.search-controls button{width:100%}}
  </style>
</head>
<body><main>${body}</main></body></html>`;
}
