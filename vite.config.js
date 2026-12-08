import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API = 'http://127.0.0.1:3001';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Chrome writes its WhatsApp profile here all the time; watching it slows Vite down and can lock files on Windows.
    watch: { ignored: ['**/.wwebjs_auth*/**', '**/.wwebjs_cache/**', '**/data*/**', '**/server/**'] },
    proxy: {
      '/api': API,
      '/socket.io': { target: API, ws: true },
    },
  },
});
