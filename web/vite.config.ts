import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const host = process.env.TAURI_DEV_HOST;
const core = fileURLToPath(new URL("../packages/tmd-core", import.meta.url));

export default defineConfig({
  clearScreen: false,
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        panel: fileURLToPath(new URL("./panel.html", import.meta.url)),
      },
    },
  },
  resolve: {
    alias: [
      { find: /^@tmd\/core$/, replacement: `${core}/src/index.ts` },
      { find: /^@tmd\/core\/(doc-ast|task-syntax|task-ext|schedule|render)$/, replacement: `${core}/src/$1.ts` },
    ],
  },
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    fs: {
      allow: [".", "../packages/tmd-core"],
    },
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
