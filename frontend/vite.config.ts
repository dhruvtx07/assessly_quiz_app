import { defineConfig, createLogger, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Custom logger that silences expected WebSocket disconnect noise.
// "write ECONNABORTED / ECONNRESET / EPIPE" is thrown whenever the browser
// closes a socket while Vite's WS proxy is still trying to write — completely
// benign after a live-quiz session ends.
const logger = createLogger();
const originalError = logger.error.bind(logger);
logger.error = (msg, opts) => {
  const benign = /ECONNABORTED|ECONNRESET|EPIPE/;
  if (benign.test(msg) || (opts?.error && benign.test((opts.error as Error).message ?? ''))) return;
  originalError(msg, opts);
};

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Vite does NOT put .env values on process.env — loadEnv is required here,
  // otherwise VITE_BACKEND_URL from .env is ignored and the proxy silently
  // points at the default port (3001), which breaks /socket.io (live sessions).
  const env = loadEnv(mode, __dirname, '');
  const BACKEND_URL = process.env.VITE_BACKEND_URL || env.VITE_BACKEND_URL || 'http://localhost:4000';
  const PORT = Number(process.env.VITE_PORT || env.VITE_PORT || process.env.PORT || env.PORT || 5173);

  return {
    customLogger: logger,
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      port: PORT,
      proxy: {
        '/api': BACKEND_URL,
        '/uploads': BACKEND_URL,
        '/socket.io': {
          target: BACKEND_URL,
          ws: true,
        },
      },
    },
  };
});
