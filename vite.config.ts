import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";
import viteTsConfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [
    viteTsConfigPaths({
      projects: ["./tsconfig.json"],
    }),
    tailwindcss(),
    tanstackStart({
      server: { entry: "server" },
    }),
    nitro({
      preset: "node-server",
    }),
    viteReact(),
  ],
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                {
                  name: "three",
                  test: /node_modules[\\/]three[\\/]/,
                  priority: 30,
                  includeDependenciesRecursively: false,
                },
                {
                  name: "postprocessing",
                  test: /node_modules[\\/](postprocessing|@react-three[\\/]postprocessing)[\\/]/,
                  priority: 20,
                  includeDependenciesRecursively: false,
                },
                {
                  name: "peerjs",
                  test: /node_modules[\\/]peerjs[\\/]/,
                  priority: 10,
                  includeDependenciesRecursively: false,
                },
              ],
            },
          },
        },
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
    hmr: process.env["DISABLE_HMR"] !== "true",
    watch: process.env["DISABLE_HMR"] === "true" ? null : {},
  },
});
