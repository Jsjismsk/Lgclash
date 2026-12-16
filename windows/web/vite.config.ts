import { pacedScenes } from "../../scripts/pacedScenes.ts";
import { fileURLToPath, URL } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import appPackage from "./package.json"

export default defineConfig({
  base: "./",
  // The packaged WebView2 loads the bundled UI as a self-contained script.
  plugins: [
    pacedScenes(),
    react(),
    tailwindcss(),
    {
      name: "webview-classic-script",
      apply: "build",
      transformIndexHtml: {
        order: "post",
        handler: (html) => html
          .replace("<head>", `<head>\n    <meta name="lgclash-version" content="${appPackage.version}">`)
          .replace(/<script type="module" crossorigin src=/, "<script defer src="),
      },
    },
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    // Shared scenes use the host app's copies of React and its renderers.
    dedupe: ["react", "react-dom", "ogl", "three", "vgpu", "virtual-webgl"],
  },
  build: {
    target: "safari16.4",
    modulePreload: false,
    chunkSizeWarningLimit: 6000,
    rolldownOptions: {
      output: { format: "iife", codeSplitting: false },
    },
  },
})
