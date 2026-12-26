import { defineConfig } from 'vite';

// `npm run dev` starts Vite for the pages and Wrangler for the server; /api goes to the server.
export default defineConfig({
  server: { port: 4601, strictPort: true, host: '127.0.0.1', proxy: { '/api': { target: 'http://127.0.0.1:4602', ws: true } } },
});
