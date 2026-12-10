import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: "/steniatka/vycvik",
        destination: "/steniatka/vycvik-steniatka",
        permanent: true,
      },
      {
        source: "/steniatka/zdravie",
        destination: "/steniatka/ockovanie-a-zdravie",
        permanent: true,
      },
    ];
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "10mb",
    },
  },
};

export default nextConfig;
