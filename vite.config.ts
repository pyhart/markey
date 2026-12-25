import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { SERVER_FILES, SERVER_FOLDERS } from "./shared/paths.mjs";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const api = `http://localhost:${process.env.API_PORT ?? 5191}`;
/** Matched as whole path parts so app pages such as /social and /forms stay with the interface. */
const server = [...SERVER_FILES.map((x) => `^${x.replaceAll(".", "\\.")}`), ...SERVER_FOLDERS.map((x) => `^/${x.replaceAll(".", "\\.")}/`)];
export default defineConfig({
  plugins: [react(), tailwindcss()],
  publicDir: "web/public",
  resolve: { alias: { "@": here("./web/src"), "@shared": here("./shared") } },
  server: { port: 5190, strictPort: true, proxy: Object.fromEntries(server.map((k) => [k, { target: api, changeOrigin: false, xfwd: true }])), watch: { ignored: ["**/data/**", "**/connectors/**", "**/server/**", "**/test/**"] } },
  build: { outDir: "dist", chunkSizeWarningLimit: 900 },
});
