import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 4180, strictPort: true, watch: { ignored: ['**/.runtime/**'] }, proxy: { '/api': 'http://127.0.0.1:4181', '/auth': 'http://127.0.0.1:4181' } },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 }
});
