import { validateRuntimeConfig } from './runtime-config';

describe('production configuration safety', () => {
  const prod = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://user:secret@db.example:5432/inviteflow?sslmode=require',
    INVITATION_LINK_SECRET: 'f'.repeat(64),
    ACCOUNT_ACTION_SECRET: 'e'.repeat(64),
    FRONTEND_URL: 'https://inviteflow.example',
    PUBLIC_WEB_URL: 'https://inviteflow.example',
    EMAIL_DELIVERY_MODE: 'preview',
    EMAIL_WORKER_ENABLED: 'true',
  };

  it('allows ordinary local development settings', () => {
    expect(() => validateRuntimeConfig({
      NODE_ENV: 'development', EMAIL_DELIVERY_MODE: 'preview',
      FRONTEND_URL: 'http://localhost:3000',
    })).not.toThrow();
  });
  it('requires HTTPS origins, database URL and an invitation secret in production', () => {
    expect(() => validateRuntimeConfig(prod)).not.toThrow();
    expect(() => validateRuntimeConfig({ ...prod, FRONTEND_URL: 'http://example.com' }))
      .toThrow(/FRONTEND_URL/);
    expect(() => validateRuntimeConfig({ ...prod, PUBLIC_WEB_URL: 'http://localhost:3000' }))
      .toThrow(/PUBLIC_WEB_URL/);
    expect(() => validateRuntimeConfig({ ...prod, DATABASE_URL: '' }))
      .toThrow(/DATABASE_URL/);
    expect(() => validateRuntimeConfig({
      ...prod, DATABASE_URL: 'postgresql://dev:dev@localhost:5432/inviteflow?sslmode=require',
    })).toThrow(/remote PostgreSQL/);
    expect(() => validateRuntimeConfig({
      ...prod, DATABASE_URL: 'postgresql://prod:secret@db.example:5432/inviteflow',
    })).toThrow(/PostgreSQL TLS/);
    expect(() => validateRuntimeConfig({ ...prod, INVITATION_LINK_SECRET: 'CHANGE_ME' }))
      .toThrow(/signing secret/);
  });
  it('requires an independent account token secret in production', () => {
    expect(() => validateRuntimeConfig({ ...prod, ACCOUNT_ACTION_SECRET: '' }))
      .toThrow(/ACCOUNT_ACTION_SECRET/);
    expect(() => validateRuntimeConfig({
      ...prod, ACCOUNT_ACTION_SECRET: prod.INVITATION_LINK_SECRET,
    })).toThrow(/ACCOUNT_ACTION_SECRET/);
  });
  it('rejects unsupported modes and invalid worker/session settings', () => {
    expect(() => validateRuntimeConfig({ ...prod, EMAIL_DELIVERY_MODE: 'unknown' }))
      .toThrow(/EMAIL_DELIVERY_MODE/);
    expect(() => validateRuntimeConfig({ ...prod, EMAIL_WORKER_ENABLED: 'yes' }))
      .toThrow(/EMAIL_WORKER_ENABLED/);
    expect(() => validateRuntimeConfig({ ...prod, SESSION_DAYS: '100' }))
      .toThrow(/session lifetime/);
    expect(() => validateRuntimeConfig({ ...prod, SESSION_DAYS: '2.5' }))
      .toThrow(/session lifetime/);
    expect(() => validateRuntimeConfig({ ...prod, SESSION_MAX_DAYS: '5' }))
      .toThrow(/session lifetime/);
  });
  it('allows Gmail SMTP on localhost only in development, with credentials', () => {
    const gmail = {
      NODE_ENV: 'development', EMAIL_DELIVERY_MODE: 'gmail',
      GMAIL_SMTP_USER: 'sender@gmail.com',
      GMAIL_SMTP_APP_PASSWORD: '1234567890123456',
      PUBLIC_WEB_URL: 'https://inviteflow.example',
    };
    expect(() => validateRuntimeConfig(gmail)).not.toThrow();
    expect(() => validateRuntimeConfig({ ...gmail, PUBLIC_WEB_URL: 'http://localhost:3000' }))
      .not.toThrow();
    expect(() => validateRuntimeConfig({ ...gmail, PUBLIC_WEB_URL: 'http://127.0.0.1:3000' }))
      .not.toThrow();
    for (const unsafe of [
      'http://example.com', 'http://192.168.1.10:3000',
      'http://localhost:3000/extra', 'http://localhost:3000?token=abc',
      'http://user:password@localhost:3000',
    ]) {
      expect(() => validateRuntimeConfig({ ...gmail, PUBLIC_WEB_URL: unsafe }))
        .toThrow(/PUBLIC_WEB_URL/);
    }
    expect(() => validateRuntimeConfig({ ...gmail, NODE_ENV: 'test',
      PUBLIC_WEB_URL: 'http://localhost:3000' })).toThrow(/PUBLIC_WEB_URL/);
    expect(() => validateRuntimeConfig({ ...gmail, GMAIL_SMTP_APP_PASSWORD: '' }))
      .toThrow(/GMAIL_SMTP_APP_PASSWORD/);
    expect(() => validateRuntimeConfig({ ...gmail, GMAIL_SMTP_USER: 'forged@example.com' }))
      .toThrow(/GMAIL_SMTP_USER/);
    expect(() => validateRuntimeConfig({ ...prod, EMAIL_DELIVERY_MODE: 'gmail' }))
      .toThrow(/only supported for local/);
  });
  it('requires provider config and public HTTPS for real sending', () => {
    expect(() => validateRuntimeConfig({
      ...prod, EMAIL_DELIVERY_MODE: 'resend', RESEND_API_KEY: 'key',
      EMAIL_FROM: 'InviteFlow <info@inviteflow.example>',
    })).not.toThrow();
    expect(() => validateRuntimeConfig({ ...prod, EMAIL_DELIVERY_MODE: 'resend' }))
      .toThrow(/RESEND_API_KEY/);
    expect(() => validateRuntimeConfig({
      ...prod, EMAIL_DELIVERY_MODE: 'resend',
      PUBLIC_WEB_URL: 'http://localhost:3000',
    })).toThrow(/PUBLIC_WEB_URL/);
  });
});
