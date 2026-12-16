import { pacedScenes } from "./scripts/pacedScenes.ts";
import process from "node:process";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [pacedScenes(), react(), tailwindcss()],
  resolve: { tsconfigPaths: true },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: "ui-sdk", test: /node_modules[\\/]@ui-sdk[\\/]/ },
            { name: "ogl", test: /node_modules[\\/]ogl[\\/]/ },
            { name: "gsap", test: /node_modules[\\/]gsap[\\/]/ },
            { name: "glass-engine", test: /[\\/]liquid-glass[\\/]engine\.ts$/ },
          ],
        },
      },
    },
  },

  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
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
