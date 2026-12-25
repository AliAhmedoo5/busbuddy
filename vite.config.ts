import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { loadEnv, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { handleNodeChatRequest } from './src/server/chatHandler';

function busbuddyChatApiPlugin(apiKey: string | undefined): Plugin {
  return {
    name: 'busbuddy-chat-api',
    configureServer(server) {
      server.middlewares.use('/api/chat', (req, res) => {
        void handleNodeChatRequest(req, res, { apiKey });
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [react(), tailwindcss(), busbuddyChatApiPlugin(env.GEMINI_API_KEY)],
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: './src/test/setup.ts',
      testTimeout: 15000,
    },
  };
});
