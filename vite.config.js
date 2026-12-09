import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// Relative base so the built site works from any path (GitHub Pages subfolder,
// Netlify/Vercel/Cloudflare root, or an S3 bucket) without configuration.
export default defineConfig({
  base: './',
  plugins: [vue()],
  build: { target: 'es2020', chunkSizeWarningLimit: 1200 }
});
