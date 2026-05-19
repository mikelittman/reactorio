import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        hostname: "wiki.factorio.com",
        pathname: "/images/**",
        protocol: "https",
      },
    ],
  },
};

export default nextConfig;
