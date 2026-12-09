import type { NextConfig } from "next";

// Maps PascalCase C# controller names (used by frontend-scms) to the
// kebab-case Next.js App Router paths in this app.
// Frontend calls e.g. /api/Items, /api/PurchaseOrders → rewrite to /api/items, /api/purchase-orders
const pascalToKebabAliases = [
  { pascal: "Inventory",              kebab: "inventory" },
  { pascal: "CycleCounts",            kebab: "cycle-counts" },
  { pascal: "Traceability",           kebab: "traceability" },
  { pascal: "Valuation",              kebab: "valuation" },
  { pascal: "Lots",                   kebab: "inventory" }, // Lots are part of inventory
];

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      bodySizeLimit: "12mb",
    },
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          {
            key: "Content-Security-Policy-Report-Only",
            value:
              "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; connect-src 'self' https:; frame-ancestors 'none'; base-uri 'self'; form-action 'self';",
          },
        ],
      },
    ];
  },
  async rewrites() {
    const aliases = pascalToKebabAliases.flatMap(({ pascal, kebab }) => [
      // Exact match: /api/Items → /api/items
      {
        source: `/api/${pascal}`,
        destination: `/api/${kebab}`,
      },
      // With sub-path: /api/Items/:path* → /api/items/:path*
      {
        source: `/api/${pascal}/:path*`,
        destination: `/api/${kebab}/:path*`,
      },
    ]);

    return {
      beforeFiles: [...aliases],
      afterFiles: [
        // Strip legacy /api/scms/api/ or /api/scms/ prefix only when no real app/api/scms/* route matches
        {
          source: "/api/scms/api/:path*",
          destination: "/api/:path*",
        },
        {
          source: "/api/scms/:path*",
          destination: "/api/:path*",
        },
      ],
    };
  },
};

export default nextConfig;
