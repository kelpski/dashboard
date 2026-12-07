import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5174, proxy: { '/api': { target: 'http://localhost:8790', changeOrigin: false } } },
  build: {
    sourcemap: false,
    assetsInlineLimit: 0, // keep fonts as files so the CSP needs no data: font source
    rollupOptions: { output: { manualChunks: { react: ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query'], charts: ['recharts'] } } },
  },
});
