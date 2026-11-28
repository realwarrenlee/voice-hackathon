import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { outDir: 'dist/client', sourcemap: false },
  server: { strictPort: true, allowedHosts: ['127.0.0.1'] },
});
