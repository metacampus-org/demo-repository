/** @type {import('next').NextConfig} */
const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  // falcon-1024 embeds its WebAssembly in JS; load it from node_modules instead of bundling it.
  serverExternalPackages: ['falcon-1024'],
  images: {
    unoptimized: true,
  },
}

export default nextConfig
