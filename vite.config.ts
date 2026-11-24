import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({ mode }) => {
 const env = loadEnv(mode, process.cwd());
 const backend = `http://localhost:${Number(env.VITE_API_PORT ?? 3001)}`;
 return {
  plugins: [react()],
  server: { host: 'localhost', port: 5173, strictPort: true,
    proxy: { '/api': backend, '/socket.io': { target: backend, ws: true } } },
  build: { outDir: 'dist/client', emptyOutDir: true },
}; });
