import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  output: 'standalone',
  // Private display pages require query parameters. Never pass them through
  // the shared image cache, which is not partitioned by device credentials.
  images: { localPatterns: [{ pathname: '/**', search: '' }] },
  serverExternalPackages: ['@prisma/client', 'bcryptjs'],
  typescript: {
    // Docker runs this focused type check in a separate process before the
    // bundler so both phases do not hold their heaps at the same time.
    tsconfigPath: 'tsconfig.next.json',
    ignoreBuildErrors: process.env.WALLDECOR_DOCKER_BUILD === '1',
  },
  experimental: {
    // Allow a 20 MiB PDF plus multipart framing through the auth proxy. Routes enforce their own limits.
    proxyClientMaxBodySize: 21 * 1024 * 1024,
    webpackMemoryOptimizations: process.env.WALLDECOR_DOCKER_BUILD === '1',
  },
}

export default nextConfig
