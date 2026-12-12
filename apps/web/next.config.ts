import type { NextConfig } from 'next';

const nativeMlBuild = process.env.SENKANTHAL_NATIVE_ML_BUILD === '1';

export default {
  distDir: nativeMlBuild ? '.next-native-ml' : '.next',
  env: {
    NEXT_PUBLIC_TAMIL_NATIVE_ML_PACK: nativeMlBuild
      ? (process.env.NEXT_PUBLIC_TAMIL_NATIVE_ML_PACK ?? '')
      : '',
  },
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
          /(?:^|[\\/])(?:GoogleInputTamil|node_modules|\.git|\.next-native-ml)(?:[\\/]|$)|research[\\/]local|resources[\\/]tamil-native-ml/,
      };
    }
    return config;
  },
  outputFileTracingExcludes: {
    '/*': [
      '../../GoogleInputTamil/**/*',
      '../../research/local/**/*',
      '../../resources/tamil-native-ml/**/*',
      './.next-native-ml/static/native-ml/**/*',
    ],
  },
} satisfies NextConfig;
