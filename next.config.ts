import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // jsdom (used by the article extractor) relies on Node internals; keep it out
  // of the server bundle so it loads natively on Vercel instead of being
  // webpack'd. Next.js already externalizes jsdom by default, but stating it
  // keeps the intent explicit and survives dependency-list changes.
  serverExternalPackages: ["jsdom"],
  async headers() {
    // Keep the service worker itself uncached so worker updates are picked up
    // promptly. (A CSP set here would be inert: CSP applies to the document
    // that loads a script, not to the script response, so it is not set here.)
    return [{ source: "/sw.js", headers: [
      { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
      { key: "Content-Type", value: "application/javascript; charset=utf-8" },
    ] }];
  },
};

export default nextConfig;
