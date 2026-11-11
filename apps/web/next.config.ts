import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Keeps auth and API requests on the same browser origin, avoiding the need
  // to put tokens in localStorage or expose API_INTERNAL_URL to browsers.
  // Prevent secret per-party invitation URLs from leaking via the Referer header.
  async headers() {
    return [{ source: '/invite/:token', headers: [
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'Cache-Control', value: 'private, no-store' },
      { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
    ] }];
  },
  async rewrites() {
    return [
      { source: '/api/v1/:path*', destination: `${process.env.API_INTERNAL_URL ?? 'http://localhost:8001'}/api/v1/:path*` },
    ];
  },
};

export default nextConfig;
