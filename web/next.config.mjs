const origin = process.env.API_ORIGIN;
export default {
  experimental: {
    // Short client-router cache: going back to a page seen seconds ago is
    // instant, while data is never more than 30s old;
    // static covers full prefetches (hover/idle intent below), reused 60s. Mutations already call
    // router.refresh(), and logout / center switch use document navigation,
    // so another session or center can never be served from this cache.
    staleTimes: { dynamic: 30, static: 60 },
    // Design layers override each other by order (pinned by the single
    // @import entry workspace-layout.css). Strict chunking also stops the
    // bundler merging unrelated page CSS into shared chunks (~110KB extra
    // on heavy pages without it). It is webpack-only, which is why the
    // build stays on webpack instead of Turbopack for now.
    cssChunking: "strict",
  },
  async rewrites() {
    if (!origin) throw new Error("API_ORIGIN is required");
    return [{ source: "/api/:path*", destination: origin + "/api/:path*" }];
  },
};
