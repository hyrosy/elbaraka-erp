import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets verification builds write elsewhere so they never clobber a running `next dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Phones and tablets reach `next dev` through a Codespaces/forwarded URL or a LAN address; without
  // this, their hot-reload and /_next requests are treated as cross-origin and the page keeps reloading.
  allowedDevOrigins: ["*.app.github.dev", "*.github.dev", "192.168.*.*", "10.*.*.*", "172.16.*.*"],
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
