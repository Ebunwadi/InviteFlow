/**
 * Fail closed at startup when a production deployment is missing basic
 * security settings. Never print environment values or secrets in errors.
 * In development, local HTTP and the existing local database are supported.
 */
export function validateRuntimeConfig(env: NodeJS.ProcessEnv = process.env): void {
  const production = env.NODE_ENV === 'production';
  if (env.NODE_ENV && !['development', 'test', 'production'].includes(env.NODE_ENV)) {
    throw new Error('Unsupported NODE_ENV; use development, test or production');
  }

  const mode = env.EMAIL_DELIVERY_MODE ?? 'preview';
  if (!['preview', 'resend', 'gmail', 'gmail_api'].includes(mode)) {
    throw new Error('EMAIL_DELIVERY_MODE must be preview, resend, gmail or gmail_api');
  }
  if (mode === 'gmail_api') {
    if (!env.GMAIL_CLIENT_ID?.trim() || !env.GMAIL_CLIENT_SECRET?.trim() ||
        !env.GMAIL_REFRESH_TOKEN?.trim() ||
        !/^[a-z0-9.+_-]+@gmail\.com$/i.test(env.GMAIL_SENDER ?? '')) {
      throw new Error('Gmail API requires OAuth client credentials, refresh token and GMAIL_SENDER');
    }
    if (env.GMAIL_TEST_RECIPIENTS?.split(',').some(address =>
      !/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(address.trim()))) {
      throw new Error('GMAIL_TEST_RECIPIENTS must contain comma-separated test addresses');
    }
  }
  if (mode === 'gmail' && production) {
    throw new Error('Gmail SMTP is only supported for local/staging testing');
  }
  if (env.EMAIL_WORKER_ENABLED && !['true', 'false'].includes(env.EMAIL_WORKER_ENABLED)) {
    throw new Error('EMAIL_WORKER_ENABLED must be true or false');
  }
  // Phone delivery is independently feature-gated from email delivery.
  // A production phone pass URL must never point to localhost or plain HTTP.
  const phoneMode = env.PHONE_MESSAGING_MODE ?? 'disabled';
  if (!['disabled', 'twilio'].includes(phoneMode)) {
    throw new Error('PHONE_MESSAGING_MODE must be disabled or twilio');
  }
  if (env.PHONE_WORKER_ENABLED &&
      !['true', 'false'].includes(env.PHONE_WORKER_ENABLED)) {
    throw new Error('PHONE_WORKER_ENABLED must be true or false');
  }
  if (phoneMode === 'twilio') {
    if (!/^AC[a-f0-9]{32}$/i.test(env.TWILIO_ACCOUNT_SID ?? '') ||
        !env.TWILIO_AUTH_TOKEN ||
        !/^VA[a-f0-9]{32}$/i.test(env.TWILIO_VERIFY_SERVICE_SID ?? '')) {
      throw new Error('Twilio account, auth token and Verify service must be configured');
    }
    let publicUrl: URL;
    try { publicUrl = new URL(env.PUBLIC_WEB_URL ?? ''); }
    catch { throw new Error('Phone passes require a public HTTPS origin'); }
    if (publicUrl.protocol !== 'https:' || !publicUrl.hostname.includes('.') ||
        ['localhost', '127.0.0.1'].includes(publicUrl.hostname) ||
        publicUrl.username || publicUrl.password ||
        publicUrl.pathname !== '/' || publicUrl.search || publicUrl.hash) {
      throw new Error('Phone passes require a public HTTPS origin');
    }
    if (env.PHONE_WORKER_ENABLED === 'true' &&
        !env.TWILIO_SMS_FROM &&
        !(env.TWILIO_WHATSAPP_FROM && env.TWILIO_WHATSAPP_PASS_CONTENT_SID)) {
      throw new Error('Configure at least one outbound phone messaging channel');
    }
  }

  const port = Number(env.PORT ?? '8001');
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be a valid TCP port');
  }
  const idleDays = Number(env.SESSION_DAYS ?? 7);
  const maxDays = Number(env.SESSION_MAX_DAYS ?? 30);
  if (!Number.isInteger(idleDays) || idleDays < 1 || idleDays > 30 ||
      !Number.isInteger(maxDays) || maxDays < 7 || maxDays < idleDays || maxDays > 90) {
    throw new Error('Invalid session lifetime configuration');
  }
  if (!production && mode === 'preview') return;

  function origin(name: 'FRONTEND_URL' | 'PUBLIC_WEB_URL', allowLocalGmail = false): URL {
    let parsed: URL;
    try { parsed = new URL(env[name] ?? ''); }
    catch { throw new Error(name + ' must be a public HTTPS origin'); }
    // Gmail SMTP testing can link back to the same developer laptop.
    // Never permit this exception for Resend or a production deployment.
    const localhostGmail = allowLocalGmail && env.NODE_ENV === 'development' &&
      mode === 'gmail' && parsed.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(parsed.hostname);
    if ((!localhostGmail && (parsed.protocol !== 'https:' ||
        !parsed.hostname.includes('.') ||
        ['localhost', '127.0.0.1'].includes(parsed.hostname))) ||
        parsed.username || parsed.password || parsed.pathname !== '/' ||
        parsed.search || parsed.hash) {
      throw new Error(name + ' must be a public HTTPS origin, except local Gmail development');
    }
    return parsed;
  }

  if (production) {
    let database: URL;
    try { database = new URL(env.DATABASE_URL ?? ''); }
    catch { throw new Error('Production DATABASE_URL is required'); }
    if (!['postgres:', 'postgresql:'].includes(database.protocol) ||
        !database.hostname || !database.username ||
        ['localhost', '127.0.0.1', '::1'].includes(database.hostname)) {
      throw new Error('Production DATABASE_URL must point to a remote PostgreSQL service');
    }
    if (!['require', 'verify-ca', 'verify-full'].includes(
      database.searchParams.get('sslmode') ?? '',
    )) {
      throw new Error('Production DATABASE_URL must explicitly require PostgreSQL TLS');
    }
    const secret = env.INVITATION_LINK_SECRET;
    if (!secret || Buffer.byteLength(secret, 'utf8') < 32 ||
        ['CHANGE_ME', 'inviteflow_dev_only'].includes(secret)) {
      throw new Error('Production invitation signing secret must be at least 32 random bytes');
    }
    origin('FRONTEND_URL');
    origin('PUBLIC_WEB_URL');
    if (!env.ACCOUNT_ACTION_SECRET || Buffer.byteLength(env.ACCOUNT_ACTION_SECRET, 'utf8') < 32 ||
        env.ACCOUNT_ACTION_SECRET === env.INVITATION_LINK_SECRET ||
        env.ACCOUNT_ACTION_SECRET === 'CHANGE_ME') {
      throw new Error('Production ACCOUNT_ACTION_SECRET must be an independent 32+ byte secret');
    }
  }
  if (mode !== 'preview') origin('PUBLIC_WEB_URL', mode === 'gmail');
  if (mode === 'resend' && (!env.RESEND_API_KEY || !env.EMAIL_FROM)) {
    throw new Error('Real email sending requires RESEND_API_KEY and EMAIL_FROM');
  }
  if (mode === 'gmail' && (!/^[a-z0-9.+_-]+@gmail\.com$/i.test(env.GMAIL_SMTP_USER ?? '') ||
      (env.GMAIL_SMTP_APP_PASSWORD ?? '').replace(/\s+/g, '').length < 16)) {
    throw new Error('Gmail SMTP requires GMAIL_SMTP_USER and GMAIL_SMTP_APP_PASSWORD');
  }
}
