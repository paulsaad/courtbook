import type { MetadataRoute } from "next";
import { indexable, PRODUCTION_ORIGIN, PUBLIC_PATHS } from "@/lib/seo";
import { isLegalSurface, LEGAL_PATHS } from "@/lib/siteSurface";

export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  if (!indexable({ VERCEL_ENV: process.env.VERCEL_ENV, SITE_URL: process.env.SITE_URL })) return [];
  // the legal-only site serves just the four legal pages; every other address redirects to /support, so it is not listed
  const paths: readonly string[] = isLegalSurface() ? LEGAL_PATHS : PUBLIC_PATHS;
  return paths.map((p) => ({ url: `${PRODUCTION_ORIGIN}${p === "/" ? "" : p}` }));
}
