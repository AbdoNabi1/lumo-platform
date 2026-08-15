import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";

const config: NextConfig = {
  reactStrictMode: true,
  output: "standalone",
  // Trace from the monorepo root so workspace packages are bundled into standalone output.
  outputFileTracingRoot: fileURLToPath(new URL("../../", import.meta.url)),
  // Compile the design-system packages from source — no pre-build step needed.
  transpilePackages: ["@platform/ui", "@platform/design"],
};

export default config;
