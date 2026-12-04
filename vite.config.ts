import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
export default defineConfig({
 plugins:[react(),viteSingleFile()],
 base:'./',
 build:{assetsDir:''},
 // Local API development: run `vercel dev` on :3000 and Vite proxies /api.
 server:{proxy:{'/api':'http://127.0.0.1:3000'}},
});
