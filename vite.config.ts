import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const api = `http://localhost:${process.env.API_PORT ?? 5191}`;
/** Public addresses the server answers. Matched as whole path parts so app pages such as /social and /forms stay with the interface. */
const server = ["^/api/", "^/oauth/", "^/hooks/", "^/a\\.js", "^/health", "^/mcp", "^/\\.well-known/", ...["t", "u", "m", "w", "a", "f", "s", "b", "p", "buy", "bio", "join", "win", "review", "wall"].map((x) => `^/${x}/`)];
export default defineConfig({
  plugins: [react(), tailwindcss()],
  publicDir: "web/public",
  resolve: { alias: { "@": here("./web/src"), "@shared": here("./shared") } },
  server: { port: 5190, strictPort: true, proxy: Object.fromEntries(server.map((k) => [k, { target: api, changeOrigin: false, xfwd: true }])), watch: { ignored: ["**/data/**", "**/connectors/**", "**/server/**", "**/test/**"] } },
  build: { outDir: "dist", chunkSizeWarningLimit: 900 },
});
