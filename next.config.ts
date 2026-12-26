import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // The idle badge covers call controls on small screens.
  devIndicators: false,
  // Cloudflare Tunnel hostname used for local development.
  allowedDevOrigins: ['villanostra.foodprojeta.com.br'],
};

export default nextConfig;
