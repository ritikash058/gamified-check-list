import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Build plain HTML, CSS and JS so GitHub Pages can host it.
  output: "export",
  // GitHub Pages serves the site from /<repository-name>. Local development stays at /.
  basePath: process.env.NODE_ENV === "production" ? "/gamified-check-list" : "",
  // There is no server on GitHub Pages to resize images.
  images: { unoptimized: true },
};

export default nextConfig;
