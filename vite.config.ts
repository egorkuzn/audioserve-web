import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import pkg from "./package.json" with { type: 'json' };
import { execSync } from "node:child_process";
// @ts-ignore локальный JS-helper не входит в production type-check
import { startDevServices } from "./scripts/dev-services.mjs";

// git-commit-id package fails when .git is a file (git submodule/worktree)
export const COMMIT_HASH: string = (() => {
  try {
    return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "dev";
  }
})();
export const VERSION: string = pkg.version;
process.env.VITE_COMMIT_HASH = COMMIT_HASH;
process.env.VITE_COMMIT_HASH_SHORT = COMMIT_HASH.substring(0, 8);
process.env.VITE_VERSION = VERSION;

// https://vitejs.dev/config/
export default defineConfig({
  base: "./",
  plugins: [
    svelte(),
    {
      name: "volna-dev-services",
      async configureServer(server) {
        const stop = await startDevServices();
        server.httpServer?.once("close", stop);
        process.once("exit", stop);
      },
    },
  ],
  server: {
    proxy: {
      // Development preview использует один origin: без CORS и ложных ошибок Service Worker.
      "/collections": { target: "http://127.0.0.1:3000", changeOrigin: true },
      "/transcodings": { target: "http://127.0.0.1:3000", changeOrigin: true },
      "/authenticate": { target: "http://127.0.0.1:3000", changeOrigin: true },
      "/logout": { target: "http://127.0.0.1:3000", changeOrigin: true },
      "/positions": { target: "http://127.0.0.1:3000", changeOrigin: true },
      "/sign-path": { target: "http://127.0.0.1:3000", changeOrigin: true },
      "/pub-icon": { target: "http://127.0.0.1:3000", changeOrigin: true },
      "^/[0-9]+/": { target: "http://127.0.0.1:3000", changeOrigin: true },
      "/position": { target: "http://127.0.0.1:3000", changeOrigin: true, ws: true },
      "/api/v1": { target: "http://127.0.0.1:3001", changeOrigin: true },
    },
  },
  build: {
    rollupOptions: {
      output: {
        entryFileNames: "bundle.js",
        assetFileNames: "bundle.[ext]"
      }
    }
  }
})
