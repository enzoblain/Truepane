/** Builds, serves and tests the three pages of the web app. */
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { htmlIncludes } from "./html-includes";

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// The port is fixed because the browser ties the saved samples to the origin:
// falling back to another port would hide them.
const server = { host: "localhost", port: 5173, strictPort: true };

export default defineConfig({
  plugins: [htmlIncludes()],
  server,
  preview: server,
  build: {
    rollupOptions: {
      input: {
        main: page("index.html"),
        demo: page("demo/index.html"),
        spike: page("spike/index.html"),
      },
    },
  },
  test: { environment: "node" },
});
