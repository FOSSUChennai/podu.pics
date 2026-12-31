import type { NextConfig } from "next";

const commonHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
];

const baseSecurityHeaders = [
  ...commonHeaders,
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const reviewSecurityHeaders = [
  ...commonHeaders,
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: baseSecurityHeaders,
      },
      {
        source: "/review/:path*",
        headers: reviewSecurityHeaders,
      },
      {
        source: "/api/review/:path*",
        headers: reviewSecurityHeaders,
      },
    ];
  },
};

export default nextConfig;
