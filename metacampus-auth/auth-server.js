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

function renderLoginHtml({ returnTo, googleConfigured, errorMessage }) {
  const escapedReturnTo = encodeURIComponent(sanitizeReturnTo(returnTo));
  const googleHref = `/auth/google?returnTo=${escapedReturnTo}`;
  const errorBlock = errorMessage
    ? `<div class="error-box" role="alert">${escapeHtml(errorMessage)}</div>`
    : '';
  const buttonHtml = googleConfigured
    ? `<a href="${googleHref}" class="google-btn">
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

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Admin Sign In - metaCAMPUS</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      background: #ffffff;
      color: #111827;
    }
    .header {
      background: #fffbed;
      border-bottom: 1px solid #d97706;
      padding: 0.75rem 2rem;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .brand { font-size: 1.125rem; font-weight: 700; color: #111827; text-decoration: none; }
    .badge {
      margin-left: auto;
      background: #d97706;
      color: #ffffff;
      padding: 0.25rem 0.75rem;
      border-radius: 6px;
      font-size: 0.75rem;
      font-weight: 600;
    }
    .main {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 2rem;
    }
    .login-card {
      background: #ffffff;
      padding: 2.5rem;
      border-radius: 12px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
      text-align: center;
      max-width: 440px;
      width: 100%;
      border: 1px solid #e5e7eb;
    }
    .login-title { font-size: 1.5rem; font-weight: 600; margin-bottom: 0.5rem; }
    .login-subtitle { color: #6b7280; margin-bottom: 1.75rem; font-size: 0.95rem; }
    .error-box {
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #991b1b;
      padding: 0.75rem 1rem;
      border-radius: 8px;
      font-size: 0.875rem;
      margin-bottom: 1.25rem;
      text-align: left;
    }
    .google-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.75rem;
      width: 100%;
      background: #d97706;
      color: #ffffff;
      padding: 0.875rem 1.5rem;
      border-radius: 8px;
      font-size: 1rem;
      font-weight: 600;
      text-decoration: none;
      transition: background 0.2s;
    }
    .google-btn:hover { background: #b45309; }
    .google-icon { width: 20px; height: 20px; background: #ffffff; border-radius: 3px; padding: 2px; }
    .back-link {
      display: inline-block;
      margin-top: 1.5rem;
      color: #6b7280;
      font-size: 0.875rem;
      text-decoration: none;
    }
    .back-link:hover { color: #111827; text-decoration: underline; }
  </style>
</head>
<body>
  <div class="header">
    <a href="/" class="brand">metaCAMPUS</a>
    <span class="badge">ADMIN AUTH</span>
  </div>
  <div class="main">
    <div class="login-card">
      <h1 class="login-title">Institution Admin Portal</h1>
      <p class="login-subtitle">Sign in with an allowlisted Google account to access University Admin or Super Admin tools.</p>
      ${errorBlock}
      ${buttonHtml}
      <a href="/" class="back-link">Return to public home / student portal</a>
    </div>
  </div>
</body>
</html>`;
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

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Access Denied - metaCAMPUS</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #ffffff;
      color: #111827;
      padding: 2rem;
    }
    .card {
      max-width: 460px;
      width: 100%;
      padding: 2.25rem;
      border-radius: 12px;
      border: 1px solid #fecaca;
      background: #fff;
      box-shadow: 0 4px 12px rgba(0,0,0,0.06);
      text-align: center;
    }
    h1 { color: #991b1b; font-size: 1.5rem; margin-bottom: 0.75rem; }
    p { color: #4b5563; font-size: 0.95rem; margin-bottom: 1.5rem; line-height: 1.5; }
    .actions { display: flex; flex-direction: column; gap: 0.75rem; }
    .btn-primary {
      display: block;
      background: #d97706;
      color: #fff;
      padding: 0.75rem 1.25rem;
      border-radius: 8px;
      text-decoration: none;
      font-weight: 600;
    }
    .btn-secondary {
      display: block;
      border: 1px solid #d1d5db;
      color: #374151;
      padding: 0.75rem 1.25rem;
      border-radius: 8px;
      text-decoration: none;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>Access Denied</h1>
    <p>${escapeHtml(message)}</p>
    <div class="actions">
      <a href="/auth/google" class="btn-primary">Try another Google account</a>
      <a href="/" class="btn-secondary">Return to Home</a>
    </div>
  </div>
</body>
</html>`;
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

  if (isProd && (!sessionSecret || !sharedSecret)) {
    throw new Error(
      'AUTH_PROXY_SESSION_SECRET and ADMIN_AUTH_SHARED_SECRET must be set in production'
    );
  }

  const effectiveSessionSecret = sessionSecret || DEV_FALLBACK_SESSION_SECRET;
  const effectiveSharedSecret = sharedSecret || DEV_FALLBACK_SHARED_SECRET;

  if (!sessionSecret) {
    console.warn(
      '[metacampus-auth] AUTH_PROXY_SESSION_SECRET not set; using dev-only fallback secret.'
    );
  }
  if (!sharedSecret) {
    console.warn(
      '[metacampus-auth] ADMIN_AUTH_SHARED_SECRET not set; using dev-only fallback secret.'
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
          res.redirect('/');
        });
      } else {
        clearAdminCookies(res);
        res.redirect('/');
      }
    });
  }

  app.get('/logout', handleLogout);
  app.get('/auth/logout', handleLogout);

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
