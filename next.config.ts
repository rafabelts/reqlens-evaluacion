import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  devIndicators: false,
  outputFileTracingIncludes: { '/api/sandbox': ['./inference/prompt.txt'] },
  outputFileTracingExcludes: process.env.APP_MODE === 'sandbox' ? { '/*': ['./.local/**/*', './data/**/*'] } : undefined,
};

export default nextConfig;
