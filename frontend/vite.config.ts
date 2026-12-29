import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const enableDevtools = env.VITE_DEVTOOLS === '1'

  return {
    ...(enableDevtools
      ? {
          devtools: {
            apply: 'serve',
          },
        }
      : { devtools: false }),
    plugins: [react()],
    server: {
      host: true,
      proxy: {
        '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true },
      },
    },
  }
})
