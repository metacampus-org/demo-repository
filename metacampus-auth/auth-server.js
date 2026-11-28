const express = require('express');
const session = require('express-session');
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const { createProxyMiddleware } = require('http-proxy-middleware');
const {
  ADMIN_COOKIE_NAME,
  ADMIN_TOKEN_HEADER,
  DEV_FALLBACK_SHARED_SECRET,
  DEV_FALLBACK_SESSION_SECRET,
  loadLocalEnvFiles,
  parseEmailAllowlist,
  isEmailAllowed,
  authorizeGoogleProfile,
  signAdminToken,
  isAdminPagePath,
  isSuperAdminOnlyPath,
  isAdminApiPath,
  sanitizeReturnTo,
} = require('./lib/auth-helpers');

// Shared light theme for the proxy's own pages. Mirrors the Badge Manager
// tokens in app/globals.css. Inline CSS only; no build step or npm packages.
const PAGE_CSS = `
    :root {
      --background: #eef4ff;
      --foreground: #05070c;
      --card: #ffffff;
      --primary: #1a5cff;
      --accent: #3d9bff;
      --border: #c5d6ec;
      --muted: #e4edf8;
      --muted-foreground: #46607d;
      --destructive: #c8231c;
      --radius: 0.75rem;
    }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: 'Figtree', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      background: var(--background);
      color: var(--foreground);
      -webkit-font-smoothing: antialiased;
    }
    ::selection { background: var(--primary); color: #ffffff; }
    .header {
      border-bottom: 1px solid rgba(197, 214, 236, 0.8);
      background: rgba(238, 244, 255, 0.9);
    }
    .header-inner {
      max-width: 72rem;
      margin: 0 auto;
      padding: 0.75rem 1.25rem;
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .brand { display: flex; align-items: center; gap: 0.75rem; text-decoration: none; color: var(--foreground); }
    .brand-mark {
      width: 2.25rem;
      height: 2.25rem;
      display: grid;
      place-items: center;
      border-radius: 999px;
      border: 1.5px solid #6bb8ff;
      background: radial-gradient(circle at 35% 30%, #2a6cff 0%, #0a2a7a 55%, #061428 100%);
      box-shadow: 0 0 0 1px rgba(61, 155, 255, 0.25);
      color: #ffffff;
      font-family: 'Newsreader', 'Iowan Old Style', Georgia, serif;
      font-size: 1.05rem;
      line-height: 1;
      flex-shrink: 0;
    }
    .brand-name {
      font-family: 'Newsreader', 'Iowan Old Style', Georgia, serif;
      font-size: 1.25rem;
      font-weight: 500;
      letter-spacing: -0.01em;
    }
    .badge {
      margin-left: auto;
      border: 1px solid var(--border);
      background: var(--card);
      color: var(--muted-foreground);
      padding: 0.25rem 0.7rem;
      border-radius: 999px;
      font-size: 0.7rem;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }
    .main {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 2.5rem 1.25rem;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      box-shadow: 0 1px 2px rgba(5, 7, 12, 0.05);
      padding: 2.25rem 2rem;
      text-align: center;
    }
    .eyebrow {
      color: var(--primary);
      font-size: 0.75rem;
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      margin-bottom: 0.6rem;
    }
    h1 {
      font-family: 'Newsreader', 'Iowan Old Style', Georgia, serif;
      font-size: 1.85rem;
      font-weight: 500;
      line-height: 1.15;
      letter-spacing: -0.01em;
      margin-bottom: 0.6rem;
      text-wrap: balance;
    }
    .subtitle {
      color: var(--muted-foreground);
      font-size: 0.95rem;
      line-height: 1.55;
      margin-bottom: 1.75rem;
      text-wrap: pretty;
    }
    .error-box {
      background: #fdf0ef;
      border: 1px solid #f1c3c0;
      color: var(--destructive);
      padding: 0.75rem 1rem;
      border-radius: 0.6rem;
      font-size: 0.875rem;
      line-height: 1.5;
      margin-bottom: 1.25rem;
      text-align: left;
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.82em;
      background: var(--muted);
      color: var(--foreground);
      padding: 0.1em 0.35em;
      border-radius: 0.3rem;
    }
    .actions { display: flex; flex-direction: column; gap: 0.75rem; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.65rem;
      width: 100%;
      min-height: 2.75rem;
      padding: 0.7rem 1.5rem;
      border-radius: 999px;
      font-size: 0.95rem;
      font-weight: 600;
      letter-spacing: 0.01em;
      text-decoration: none;
      transition: background 0.15s, border-color 0.15s, color 0.15s, transform 0.1s;
      outline: none;
    }
    .btn:active { transform: scale(0.98); }
    .btn:focus-visible { box-shadow: 0 0 0 3px rgba(61, 155, 255, 0.5); }
    .btn-primary {
      color: #ffffff;
      background: linear-gradient(145deg, #0d4fd6 0%, #1a5cff 55%, #2a6cff 100%);
      border: 1px solid rgba(107, 184, 255, 0.45);
      box-shadow: 0 1px 2px rgba(5, 7, 12, 0.08);
    }
    .btn-primary:hover { background: linear-gradient(145deg, #1258e8 0%, #2468ff 55%, #3d8bff 100%); }
    .btn-outline {
      color: var(--foreground);
      background: var(--card);
      border: 1px solid var(--border);
    }
    .btn-outline:hover { border-color: var(--accent); color: var(--primary); }
    .google-icon { width: 20px; height: 20px; background: #ffffff; border-radius: 999px; padding: 2px; flex-shrink: 0; }
    .back-link {
      display: inline-block;
      margin-top: 1.5rem;
      color: var(--muted-foreground);
      font-size: 0.875rem;
      text-decoration: none;
    }
    .back-link:hover { color: var(--primary); text-decoration: underline; }
    @media (max-width: 480px) {
      .card { padding: 1.75rem 1.25rem; }
      h1 { font-size: 1.6rem; }
    }
`;

function renderPage({ title, badge, body }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)} - metaCAMPUS</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700&family=Newsreader:opsz,wght@6..72,400;6..72,500;6..72,600&display=swap">
  <style>${PAGE_CSS}  </style>
</head>
<body>
  <header class="header">
    <div class="header-inner">
      <a href="/" class="brand">
        <span class="brand-mark" aria-hidden="true">m</span>
        <span class="brand-name">metaCAMPUS</span>
      </a>
      <span class="badge">${escapeHtml(badge)}</span>
    </div>
  </header>
  <main class="main">
${body}
  </main>
</body>
</html>`;
}

function renderLoginHtml({ returnTo, googleConfigured, errorMessage }) {
  const escapedReturnTo = encodeURIComponent(sanitizeReturnTo(returnTo));
  const googleHref = `/auth/google?returnTo=${escapedReturnTo}`;
  const errorBlock = errorMessage
    ? `<div class="error-box" role="alert">${escapeHtml(errorMessage)}</div>`
    : '';
  const buttonHtml = googleConfigured
    ? `<a href="${googleHref}" class="btn btn-primary google-btn">
        <svg class="google-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#4285f4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
          <path fill="#34a853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
          <path fill="#fbbc05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
          <path fill="#ea4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
        </svg>
        Sign in with Google
      </a>`
    : `<div class="error-box" role="alert">
        Google OAuth is not configured. Set <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> in your environment.
      </div>`;

  return renderPage({
    title: 'Admin Sign In',
    badge: 'Admin sign-in',
    body: `    <div class="card login-card">
      <p class="eyebrow">Institution Admin Portal</p>
      <h1 class="login-title">Sign in to manage badges</h1>
      <p class="subtitle login-subtitle">Sign in with an allowlisted Google account to access University Admin or Super Admin tools.</p>
      ${errorBlock}
      ${buttonHtml}
      <a href="/" class="back-link">Return to public home / student portal</a>
    </div>`,
  });
}

function renderUnauthorizedHtml(reason) {
  const messages = {
    email_not_allowlisted:
      'Your Google account is not on the ADMIN_EMAIL_ALLOWLIST for this portal.',
    allowlist_empty:
      'Admin login is disabled because ADMIN_EMAIL_ALLOWLIST is not configured.',
    unverified_or_missing_email:
      'A verified Google email address is required to access the admin portal.',
    super_admin_required:
      'Your account does not have Super Admin privileges.',
    oauth_error:
      'Google authentication failed. Please check OAuth configuration and try again.',
  };
  const message = messages[reason] || 'Access denied for this Google account.';
  const heading = reason === 'oauth_error' ? 'Sign-in failed' : 'Access Denied';

  return renderPage({
    title: heading,
    badge: 'Admin sign-in',
    body: `    <div class="card">
      <p class="eyebrow">Institution Admin Portal</p>
      <h1>${escapeHtml(heading)}</h1>
      <div class="error-box" role="alert">${escapeHtml(message)}</div>
      <div class="actions">
        <a href="/auth/google" class="btn btn-primary">Try another Google account</a>
        <a href="/" class="btn btn-outline">Return to Home</a>
      </div>
    </div>`,
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createAuthApp(overrides = {}) {
  if (!overrides.skipEnvLoad) {
    loadLocalEnvFiles(__dirname);
  }

  const env = overrides.env || process.env;
  const isProd = env.NODE_ENV === 'production';
  const port = Number(env.AUTH_PORT || env.PORT || 3001);
  const nextAppUrl = overrides.nextAppUrl || env.NEXT_APP_URL || 'http://localhost:3000';
  const callbackUrl =
    overrides.callbackUrl ||
    env.GOOGLE_CALLBACK_URL ||
    `http://localhost:${port}/auth/google/callback`;

  const googleClientId = (overrides.googleClientId ?? env.GOOGLE_CLIENT_ID ?? '').trim();
  const googleClientSecret = (overrides.googleClientSecret ?? env.GOOGLE_CLIENT_SECRET ?? '').trim();

  const sessionSecret = (overrides.sessionSecret ?? env.AUTH_PROXY_SESSION_SECRET ?? '').trim();
  const sharedSecret = (overrides.sharedSecret ?? env.ADMIN_AUTH_SHARED_SECRET ?? '').trim();

  const MIN_SECRET_LENGTH = 32;
  if (sharedSecret && sharedSecret.length < MIN_SECRET_LENGTH) {
    console.warn(
      '[metacampus-auth] ADMIN_AUTH_SHARED_SECRET is shorter than 32 characters; ignoring it.'
    );
  }
  const usableSharedSecret = sharedSecret.length >= MIN_SECRET_LENGTH ? sharedSecret : '';

  if (isProd && (!sessionSecret || !usableSharedSecret)) {
    throw new Error(
      'AUTH_PROXY_SESSION_SECRET and ADMIN_AUTH_SHARED_SECRET (32+ characters) must be set in production'
    );
  }

  const effectiveSessionSecret = sessionSecret || DEV_FALLBACK_SESSION_SECRET;
  const effectiveSharedSecret = usableSharedSecret || DEV_FALLBACK_SHARED_SECRET;

  if (!sessionSecret) {
    console.warn(
      '[metacampus-auth] AUTH_PROXY_SESSION_SECRET not set; using dev-only fallback secret.'
    );
  }
  if (!usableSharedSecret) {
    console.warn(
      '[metacampus-auth] ADMIN_AUTH_SHARED_SECRET not set or shorter than 32 characters; using dev-only fallback secret.'
    );
  }

  const adminAllowlist = parseEmailAllowlist(
    overrides.adminEmailAllowlist ?? env.ADMIN_EMAIL_ALLOWLIST ?? ''
  );
  const superAdminAllowlist = parseEmailAllowlist(
    overrides.superAdminEmailAllowlist ?? env.SUPER_ADMIN_EMAIL_ALLOWLIST ?? ''
  );
  if (adminAllowlist.size === 0 && superAdminAllowlist.size === 0) {
    console.warn(
      '[metacampus-auth] ADMIN_EMAIL_ALLOWLIST is empty; all admin logins will be denied (fail-closed).'
    );
  }

  const sessionTtlSec = Number(env.ADMIN_SESSION_TTL_SEC || 86400);
  const cookieSecure =
    env.AUTH_COOKIE_SECURE !== undefined
      ? env.AUTH_COOKIE_SECURE === 'true'
      : isProd && callbackUrl.startsWith('https://');

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    session({
      secret: effectiveSessionSecret,
      resave: false,
      saveUninitialized: false,
      proxy: true,
      name: 'metacampus.sid',
      cookie: {
        secure: cookieSecure,
        httpOnly: true,
        maxAge: sessionTtlSec * 1000,
        sameSite: 'lax',
      },
    })
  );

  // Use an isolated Passport instance per app instance so tests do not collide.
  const passportInstance = new passport.Passport();
  app.use(passportInstance.initialize());
  app.use(passportInstance.session());

  passportInstance.serializeUser((user, done) => done(null, user));
  passportInstance.deserializeUser((user, done) => done(null, user));

  const verifyCallback = (_accessToken, _refreshToken, profile, done) => {
    const result = authorizeGoogleProfile(profile, adminAllowlist, superAdminAllowlist);
    if (!result.ok) {
      return done(null, false, { reason: result.reason });
    }
    return done(null, result.user);
  };

  let googleConfigured = false;
  if (overrides.strategy) {
    passportInstance.use('google', overrides.strategy(verifyCallback));
    googleConfigured = true;
  } else if (googleClientId && googleClientSecret) {
    passportInstance.use(
      'google',
      new GoogleStrategy(
        {
          clientID: googleClientId,
          clientSecret: googleClientSecret,
          callbackURL: callbackUrl,
        },
        verifyCallback
      )
    );
    googleConfigured = true;
  } else {
    console.warn(
      '[metacampus-auth] GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET missing; /auth/google will return 503.'
    );
  }

  function clearAdminCookies(res) {
    res.clearCookie('metacampus.sid', { path: '/' });
    res.clearCookie(ADMIN_COOKIE_NAME, { path: '/' });
  }

  function getActiveAdminUser(req) {
    if (!req.isAuthenticated || !req.isAuthenticated() || !req.user) {
      return null;
    }
    const check = isEmailAllowed(req.user.email, adminAllowlist, superAdminAllowlist);
    if (!check.allowed) {
      return null;
    }
    return {
      ...req.user,
      email: check.email,
      role: check.role,
      isSuperAdmin: check.isSuperAdmin,
    };
  }

  // Health endpoint (never reveals emails or secrets)
  app.get('/auth/health', (_req, res) => {
    res.json({
      ok: true,
      googleConfigured,
      allowlistConfigured: adminAllowlist.size > 0 || superAdminAllowlist.size > 0,
      callbackUrl,
      nextAppUrl,
    });
  });

  app.get('/auth/login', (req, res) => {
    const returnTo = sanitizeReturnTo(req.query.returnTo);
    const active = getActiveAdminUser(req);
    if (active) {
      return res.redirect(returnTo);
    }
    res.status(200).send(
      renderLoginHtml({
        returnTo,
        googleConfigured,
        errorMessage: req.query.error ? 'Please sign in with an allowlisted Google account.' : '',
      })
    );
  });

  app.get('/auth/unauthorized', (req, res) => {
    const reason = typeof req.query.reason === 'string' ? req.query.reason : 'not_authorized';
    res.status(403).send(renderUnauthorizedHtml(reason));
  });

  app.get('/auth/google', (req, res, next) => {
    if (!googleConfigured) {
      return res.status(503).json({
        success: false,
        error: 'Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.',
      });
    }
    const returnTo = sanitizeReturnTo(req.query.returnTo);
    req.session.returnTo = returnTo;
    req.session.save(() => {
      passportInstance.authenticate('google', {
        scope: ['profile', 'email'],
        prompt: 'select_account',
      })(req, res, next);
    });
  });

  app.get('/auth/google/callback', (req, res, next) => {
    if (!googleConfigured) {
      return res.status(503).json({
        success: false,
        error: 'Google OAuth is not configured.',
      });
    }

    passportInstance.authenticate('google', (err, user, info) => {
      if (err) {
        console.error('[metacampus-auth] OAuth callback error:', err);
        res.clearCookie(ADMIN_COOKIE_NAME, { path: '/' });
        return res.redirect('/auth/unauthorized?reason=oauth_error');
      }
      if (!user) {
        const reason = (info && info.reason) || 'email_not_allowlisted';
        res.clearCookie(ADMIN_COOKIE_NAME, { path: '/' });
        return res.redirect(`/auth/unauthorized?reason=${encodeURIComponent(reason)}`);
      }

      const returnTo = sanitizeReturnTo(req.session && req.session.returnTo);
      req.login(user, (loginErr) => {
        if (loginErr) {
          console.error('[metacampus-auth] Session login error:', loginErr);
          return res.redirect('/auth/unauthorized?reason=oauth_error');
        }
        if (req.session) {
          delete req.session.returnTo;
        }
        const cookieToken = signAdminToken(user, effectiveSharedSecret, sessionTtlSec);
        res.cookie(ADMIN_COOKIE_NAME, cookieToken, {
          httpOnly: true,
          secure: cookieSecure,
          sameSite: 'lax',
          maxAge: sessionTtlSec * 1000,
          path: '/',
        });
        return res.redirect(returnTo);
      });
    })(req, res, next);
  });

  function handleLogout(req, res, next) {
    req.logout((err) => {
      if (err) return next(err);
      if (req.session) {
        req.session.destroy(() => {
          clearAdminCookies(res);
          res.redirect(303, '/');
        });
      } else {
        clearAdminCookies(res);
        res.redirect(303, '/');
      }
    });
  }

  app.get('/logout', handleLogout);
  app.get('/auth/logout', handleLogout);
  // Next handles POST /auth/logout itself; this clears Express's own session
  // cookie (metacampus.sid) when the form is posted to the proxy origin.
  app.post('/logout', handleLogout);
  app.post('/auth/logout', handleLogout);

  // Strip spoofable admin headers on every request, enforce admin gate only on
  // admin pages & privileged admin APIs, and inject a short-lived signed header
  // for authenticated allowlisted admins.
  app.use((req, res, next) => {
    delete req.headers[ADMIN_TOKEN_HEADER];
    delete req.headers['x-metacampus-admin-email'];
    delete req.headers['x-metacampus-admin-role'];

    const adminUser = getActiveAdminUser(req);
    const pathname = req.path || '/';

    if (isAdminApiPath(pathname, req.method)) {
      if (!adminUser) {
        return res.status(401).json({
          success: false,
          error: 'Admin authentication required. Sign in with Google at /auth/login.',
        });
      }
      if (isSuperAdminOnlyPath(pathname) && !adminUser.isSuperAdmin) {
        return res.status(403).json({
          success: false,
          error: 'Super admin privileges required.',
        });
      }
    } else if (isAdminPagePath(pathname)) {
      if (!adminUser) {
        const target = sanitizeReturnTo(req.originalUrl, '/university-admin');
        return res.redirect(`/auth/login?returnTo=${encodeURIComponent(target)}`);
      }
      if (isSuperAdminOnlyPath(pathname) && !adminUser.isSuperAdmin) {
        return res.redirect('/auth/unauthorized?reason=super_admin_required');
      }
    }

    if (adminUser) {
      const signedHeaderToken = signAdminToken(adminUser, effectiveSharedSecret, 60);
      req.headers[ADMIN_TOKEN_HEADER] = signedHeaderToken;
    }

    return next();
  });

  if (overrides.upstreamHandler) {
    app.use('/', overrides.upstreamHandler);
  } else {
    app.use(
      '/',
      createProxyMiddleware({
        target: nextAppUrl,
        changeOrigin: true,
        ws: true,
        on: {
          proxyReq: (proxyReq, req) => {
            // Re-assert header state on proxyReq
            proxyReq.removeHeader('x-metacampus-admin-email');
            proxyReq.removeHeader('x-metacampus-admin-role');
            if (req.headers[ADMIN_TOKEN_HEADER]) {
              proxyReq.setHeader(ADMIN_TOKEN_HEADER, req.headers[ADMIN_TOKEN_HEADER]);
            } else {
              proxyReq.removeHeader(ADMIN_TOKEN_HEADER);
            }
          },
        },
      })
    );
  }

  return { app, port, nextAppUrl, callbackUrl };
}

if (require.main === module) {
  const { app, port, nextAppUrl, callbackUrl } = createAuthApp();
  const host = process.env.AUTH_HOST || '0.0.0.0';
  app.listen(port, host, () => {
    console.log(`[metacampus-auth] Listening on http://${host}:${port} (local: http://localhost:${port})`);
    console.log(`[metacampus-auth] Proxying to Next.js at ${nextAppUrl}`);
    console.log(`[metacampus-auth] Google OAuth callback URL: ${callbackUrl}`);
  });
}

module.exports = { createAuthApp };
