import type { MetadataRoute } from "next";
import { indexable, PRODUCTION_ORIGIN, PUBLIC_PATHS } from "@/lib/seo";

export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  if (!indexable({ VERCEL_ENV: process.env.VERCEL_ENV, SITE_URL: process.env.SITE_URL })) return [];
  return PUBLIC_PATHS.map((p) => ({ url: `${PRODUCTION_ORIGIN}${p === "/" ? "" : p}` }));
}
