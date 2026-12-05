const origin = process.env.API_ORIGIN;
export default {
  async rewrites() {
    if (!origin) throw new Error("API_ORIGIN is required");
    return [{ source: "/api/:path*", destination: origin + "/api/:path*" }];
  },
};
