import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

const SECURITY_HEADERS = {
  // HTTPS only for a year, so a network can't downgrade a visit to plain HTTP.
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  // No framing (clickjacking), no plugins, no <base> tricks, forms post only here.
  "Content-Security-Policy":
    "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Permissions-Policy": "camera=(), geolocation=(), payment=(), usb=()",
};

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    devtools(),
    nitro({
      rollupConfig: { external: [/^@sentry\//] },
      // Security headers on every response (pages, server functions, /api/auth).
      // No script CSP yet: TanStack Start's inline hydration scripts would need nonces.
      routeRules: { "/**": { headers: SECURITY_HEADERS } },
    }),
    tanstackStart(),
    viteReact(),
  ],
});

export default config;
