import { fileURLToPath, URL } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  base: "./",
  // The packaged WKWebView loads file URLs and needs a self-contained classic script.
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "webview-classic-script",
      apply: "build",
      transformIndexHtml: {
        order: "post",
        handler: (html) => html.replace(/<script type="module" crossorigin src=/, "<script defer src="),
      },
    },
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    // Strands is shared with the Android app. Both trees must use the same React instance.
    dedupe: ["react", "react-dom"],
  },
  build: {
    target: "safari16.4",
    modulePreload: false,
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      transform: { define: { "import.meta": "{}" } },
      output: { format: "iife", codeSplitting: false },
    },
  },
})
