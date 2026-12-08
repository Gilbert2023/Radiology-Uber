/** @type {import('next').NextConfig} */
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig = {
  skipTrailingSlashRedirect: true, // SafeScreen is served at /safescreen/ (relative asset paths need the slash)
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["pdfkit", "exceljs", "pg", "bcryptjs"],
  // Files read from disk at runtime must be bundled into the serverless functions on Vercel.
  outputFileTracingIncludes: {
    "/api/export/[report]": ["./node_modules/pdfkit/js/data/**/*", "./public/brand/**/*"],
  },
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } }, // Vercel request body limit is 4.5 MB
  async headers() {
    // SafeScreen (public/safescreen) photographs paper screening forms, so only its pages may use the camera.
    const cameraSelf = securityHeaders.map((h) => (h.key === "Permissions-Policy" ? { ...h, value: "camera=(self), microphone=(), geolocation=()" } : h));
    return [
      { source: "/((?!safescreen(?:/|$)).*)", headers: securityHeaders },
      { source: "/safescreen", headers: cameraSelf },
      { source: "/safescreen/:path*", headers: cameraSelf },
    ];
  },
  async rewrites() {
    return { beforeFiles: [{ source: "/safescreen/", destination: "/safescreen/index.html" }] };
  },
};
export default nextConfig;
