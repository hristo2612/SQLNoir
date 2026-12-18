import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "node",
    // next-intl's ESM build imports "next/server" and "next/navigation" with
    // no file extension, which Node cannot resolve on its own. Inlining the
    // package lets Vite resolve them, so tests can run the real locale
    // middleware and the layouts that use next-intl.
    server: { deps: { inline: ["next-intl"] } },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
