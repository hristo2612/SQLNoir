import type { MetadataRoute } from "next";
import { blogPostsMeta } from "@/lib/blog-posts";
import { getAllCases, getCaseSlug } from "@/lib/case-utils";
import { routing } from "@/i18n/routing";
import { SITE_WIDE_LAST_MODIFIED, localePrefix, siteUrl } from "@/lib/seo";

type ChangeFrequency = NonNullable<MetadataRoute.Sitemap[number]["changeFrequency"]>;

// Absolute URL of a locale-agnostic path ("" is the home page).
function localizedUrl(path: string, locale: string) {
  return `${siteUrl}${localePrefix(locale)}${path}`;
}

// One entry per locale for a page that exists in every locale. Google reads a
// sitemap hreflang cluster only when every version has its own <url> entry
// and each entry lists all versions, itself included, plus x-default.
function localizedEntries(
  path: string,
  priority: number,
  changeFrequency: ChangeFrequency
): MetadataRoute.Sitemap {
  const languages: Record<string, string> = {
    "x-default": localizedUrl(path, routing.defaultLocale),
  };
  for (const locale of routing.locales) {
    languages[locale] = localizedUrl(path, locale);
  }

  return routing.locales.map((locale) => ({
    url: localizedUrl(path, locale),
    lastModified: SITE_WIDE_LAST_MODIFIED,
    changeFrequency,
    priority,
    alternates: { languages },
  }));
}

export default function sitemap(): MetadataRoute.Sitemap {
  const staticPaths = [
    { path: "", priority: 1, changeFrequency: "monthly" as const },
    { path: "/cases", priority: 0.9, changeFrequency: "monthly" as const },
    { path: "/blog", priority: 0.8, changeFrequency: "weekly" as const },
    { path: "/help", priority: 0.6, changeFrequency: "monthly" as const },
    { path: "/faq", priority: 0.5, changeFrequency: "monthly" as const },
    { path: "/privacy", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/terms", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/contact", priority: 0.4, changeFrequency: "monthly" as const },
  ];

  const staticPages = staticPaths.flatMap(({ path, priority, changeFrequency }) =>
    localizedEntries(path, priority, changeFrequency)
  );

  const casePages = getAllCases().flatMap((caseData) =>
    localizedEntries(`/cases/${getCaseSlug(caseData)}`, 0.7, "monthly")
  );

  // Blog posts are single-locale: each post exists only under its own locale
  // prefix and 404s elsewhere, so no cross-locale hreflang alternates.
  const blogPages: MetadataRoute.Sitemap = blogPostsMeta.map((post) => ({
    url: `${localizedUrl("/blog", post.locale ?? "en")}/${post.slug}`,
    lastModified: new Date(post.lastModified ?? post.date),
    changeFrequency: "monthly" as const,
    priority: 0.8,
  }));

  // Locale-specific landing pages (pt-br only): no cross-locale alternates.
  const localeLandingPages: MetadataRoute.Sitemap = [
    {
      url: localizedUrl("/praticar", "pt-br"),
      lastModified: SITE_WIDE_LAST_MODIFIED,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    },
    {
      url: localizedUrl("/sql-para-iniciantes", "pt-br"),
      lastModified: SITE_WIDE_LAST_MODIFIED,
      changeFrequency: "monthly" as const,
      priority: 0.7,
    },
  ];

  return [...staticPages, ...casePages, ...blogPages, ...localeLandingPages];
}
