import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // The browser talks to the game server through the site's own address, so one
  // public URL is enough for players on other laptops. Set
  // NEXT_PUBLIC_GAME_SERVER_URL to connect to a separately hosted server instead.
  async rewrites() {
    const target = process.env.GAME_SERVER_URL ?? "http://127.0.0.1:2567";
    return [{ source: "/game/:path*", destination: `${target}/:path*` }];
  },
};

export default nextConfig;
