import type { NextConfig } from 'next';

export default {
  agentRules: false,
  experimental: { agentUpgrade: false },
  transpilePackages: [
    '@senkanthal/engine',
    '@senkanthal/binary',
    '@senkanthal/google-model',
  ],
  webpack(config, { dev }) {
    if (dev) {
      config.watchOptions = {
        ...config.watchOptions,
        ignored:
          /(?:^|[\\/])(?:GoogleInputTamil|node_modules|\.git)(?:[\\/]|$)|research[\\/]local/,
      };
    }
    return config;
  },
  outputFileTracingExcludes: {
    '/*': ['../../GoogleInputTamil/**/*', '../../research/local/**/*'],
  },
} satisfies NextConfig;
