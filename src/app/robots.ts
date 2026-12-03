import type { MetadataRoute } from "next";
import { indexable, PRIVATE_PREFIXES, PRODUCTION_ORIGIN } from "@/lib/seo";

export const dynamic = "force-dynamic";   // decided per deployment from its environment, never baked into a shared build

export default function robots(): MetadataRoute.Robots {
  if (!indexable({ VERCEL_ENV: process.env.VERCEL_ENV, SITE_URL: process.env.SITE_URL })) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: "/", disallow: [...PRIVATE_PREFIXES] },
    sitemap: `${PRODUCTION_ORIGIN}/sitemap.xml`,
    host: PRODUCTION_ORIGIN,
  };
}
