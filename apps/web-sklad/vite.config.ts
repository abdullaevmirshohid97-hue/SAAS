import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'node:path';

// CLARY Sklad ombor ilovasi — <slug>.sklad.clary.uz da (Caddy: /api -> Sklad API
// 127.0.0.1:4100, qolgani shu statik build). API bir domenda — CORS kerak emas,
// kompaniya Host'dan aniqlanadi. Lokal: /api -> localhost:4100 proksi.
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  server: {
    port: 5176,
    host: true,
    proxy: { '/api': { target: 'http://localhost:4100', changeOrigin: false } },
  },
  build: { sourcemap: false, target: 'es2022' },
});
