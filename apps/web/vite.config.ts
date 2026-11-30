import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  // Read only server address fields; never serialize server environment into the client.
  const environment = loadEnv(mode, fileURLToPath(new URL('../../', import.meta.url)), [
    'HOST',
    'PORT',
  ]);
  const host = process.env.HOST ?? environment.HOST ?? '127.0.0.1';
  const port = process.env.PORT ?? environment.PORT ?? '3001';
  if (
    !['127.0.0.1', 'localhost', '::1'].includes(host) ||
    !/^\d+$/.test(port) ||
    Number(port) < 1 ||
    Number(port) > 65535
  ) {
    throw new Error('Invalid backend HOST or PORT configuration');
  }
  return {
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    plugins: [react(), tailwindcss()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': `http://${host === '::1' ? '[::1]' : host}:${port}`,
      },
    },
  };
});
