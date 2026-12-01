import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 개발 중에는 /api 를 Spring Boot(127.0.0.1:18080)로 넘긴다.
// 운영에서는 빌드 결과(dist)를 Spring Boot 가 같은 포트에서 정적 파일로 제공한다.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': process.env.VITE_API_TARGET ?? 'http://127.0.0.1:18080' },   // 시험 서버를 볼 때는 VITE_API_TARGET 로 바꾼다
  },
  build: { outDir: 'dist', sourcemap: false },
});
