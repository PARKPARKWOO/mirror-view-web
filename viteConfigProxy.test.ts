// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { createCbtAssetDevProxy } from './vite.config';

describe('createCbtAssetDevProxy', () => {
  it('proxies only the controlled CBT asset path to the local Gateway while serving', () => {
    const proxy = createCbtAssetDevProxy('serve', 'http://localhost:10000');

    expect(proxy).toEqual({
      '/api/v1/cbt/assets': {
        target: 'http://localhost:10000',
        changeOrigin: true,
        secure: false,
      },
    });
    expect(Object.keys(proxy ?? {})).toEqual(['/api/v1/cbt/assets']);
    expect(proxy).not.toHaveProperty('/api');
  });

  it.each([
    ['build', 'http://localhost:10000'],
    ['serve', 'https://api.example.com'],
    ['serve', 'http://127.0.0.1:4173'],
    ['serve', undefined],
  ] as const)('does not install a proxy for command %s and target %s', (command, target) => {
    expect(createCbtAssetDevProxy(command, target)).toBeUndefined();
  });
});
