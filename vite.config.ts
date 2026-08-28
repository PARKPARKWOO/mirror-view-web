import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type ProxyOptions } from 'vite';

type CbtAssetDevProxy = Record<'/api/v1/cbt/assets', ProxyOptions>;

export function createCbtAssetDevProxy(
  command: string,
  apiBaseUrl: string | undefined,
): CbtAssetDevProxy | undefined {
  if (command !== 'serve' || apiBaseUrl !== 'http://localhost:10000') {
    return undefined;
  }

  return {
    '/api/v1/cbt/assets': {
      target: 'http://localhost:10000',
      changeOrigin: true,
      secure: false,
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');

  return {
    plugins: [react()],
    server: {
      proxy: createCbtAssetDevProxy(command, env.VITE_API_BASE_URL),
    },
  };
});
