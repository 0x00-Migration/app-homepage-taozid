const { i18n } = require("./next-i18next.config");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: "standalone",
  // Dopame OS: the backend runs over an AF_UNIX socket; chunked gzip responses
  // occasionally fail there with PayloadError::Incomplete on Bun 1.4.5.
  compress: false,
  // for serverSideTranslations
  outputFileTracingIncludes: {
    "/**": [
      "./next-i18next.config.js",
      // skeleton config files are copied into the user config dir on first run
      "./src/skeleton/**",
      // i18n resources are read from disk at runtime (all languages)
      "./public/locales/**",
      // resolved differently by Bun than by the Node.js file tracer
      "node_modules/react-dom/server.bun.js",
      "node_modules/jose/dist/browser/**",
    ],
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "cdn.jsdelivr.net",
      },
    ],
    unoptimized: true,
  },
  i18n,
};

module.exports = nextConfig;
