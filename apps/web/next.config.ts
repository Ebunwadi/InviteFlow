import type { NextConfig } from 'next';

/**
 * Only the Next.js server knows the API's internal address. Never expose
 * this value through NEXT_PUBLIC_* variables or browser code.
 */
function apiInternalOrigin(): string {
  // Paid Render deployments can use a private API hostname; the free
  // testing setup must use the API's public HTTPS URL because free web
  // services cannot receive private-network traffic.
  const renderHost = process.env.RENDER_API_INTERNAL_HOST;
  const publicUrl = process.env.RENDER_API_PUBLIC_URL;
  const raw = process.env.API_INTERNAL_URL ??
    (renderHost ? `http://${renderHost}:8001` : publicUrl ??
      (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:8001'));
  let url: URL;
  try { url = new URL(raw); }
  catch { throw new Error('API_INTERNAL_URL must be a valid internal HTTP(S) origin'); }
  if (!['http:', 'https:'].includes(url.protocol) ||
      !url.hostname || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error('API_INTERNAL_URL must be a plain internal HTTP(S) origin');
  }
  return url.origin;
}

const nextConfig: NextConfig = {
  async headers() {
    return [
      // Apply safe defaults without a CSP that would break current inline
      // styles. A nonced CSP needs its own app-wide audit before launch.
      { source: '/:path*', headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        // Same-origin camera is required for authenticated gate scanners.
        // Microphone and geolocation remain disabled across the app.
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
      ] },
      // Secret invitation tokens appear in the route segment. Prevent
      // referrer leakage, indexing and accidental cache storage.
      { source: '/invite/:token', headers: [
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Cache-Control', value: 'private, no-store' },
        { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
      ] },
      // Account links use fragments, but apply no-store/no-referrer as defence in depth.
      { source: '/reset-password', headers: [
        { key: 'Cache-Control', value: 'private, no-store' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      ] },
      { source: '/verify-email', headers: [
        { key: 'Cache-Control', value: 'private, no-store' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      ] },
      // Authenticated dashboards display names, contact details and RSVPs.
      { source: '/dashboard/:path*', headers: [
        { key: 'Cache-Control', value: 'private, no-store' },
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      ] },
      { source: '/api/v1/:path*', headers: [
        { key: 'Cache-Control', value: 'private, no-store' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
      ] },
    ];
  },
  async rewrites() {
    return [
      { source: '/api/v1/:path*', destination: `${apiInternalOrigin()}/api/v1/:path*` },
    ];
  },
};

export default nextConfig;
