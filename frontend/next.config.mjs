/** @type {import('next').NextConfig} */
const nextConfig = {
  // Small self-contained server for the Docker image.
  output: 'standalone',
  poweredByHeader: false,
  // For "npm run dev" without Docker: send /api to Nginx on localhost.
  async rewrites() {
    if (process.env.NODE_ENV === 'production') return [];
    return [{ source: '/api/:path*', destination: `${process.env.API_URL || 'http://localhost'}/api/:path*` }];
  },
};

export default nextConfig;
