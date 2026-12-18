const siteUrl = "https://www.sqlnoir.com";

/**
 * Sitemap lastmod for pages that carry no date of their own (everything except
 * blog posts): the date of the last release that changed every page, meaning
 * the shared template, head metadata, structured data or site-wide links.
 * Bump it by hand in such a release, and never set it earlier than the date
 * already published: a lastmod that moves backwards teaches Google to ignore
 * the sitemap. It replaces a build-time `new Date()`, which stamped every
 * deploy as a change.
 * 2026-12-19: metadata moved into <head> and hreflang corrected on all pages.
 */
export const SITE_WIDE_LAST_MODIFIED = "2026-12-19";

/**
 * Returns the URL path prefix for a given locale.
 * English (default) has no prefix; other locales get "/{locale}".
 */
export function localePrefix(locale: string): string {
  return locale === "en" ? "" : `/${locale}`;
}

/**
 * Returns the path of a page in a given locale.
 * The home page is "/" in English and "/pt-br" or "/zh-CN" otherwise, with no
 * trailing slash: "/pt-br/" answers with a redirect to "/pt-br", so it must
 * never be used as a canonical, hreflang or sitemap URL.
 */
export function localePath(path: string, locale: string): string {
  const pagePath = path === "/" ? "" : path;
  return `${localePrefix(locale)}${pagePath}` || "/";
}

/**
 * Builds locale-aware canonical path and hreflang alternates for metadata.
 */
export function localeAlternates(path: string, locale: string) {
  return {
    canonical: localePath(path, locale),
    languages: {
      en: localePath(path, "en"),
      "pt-br": localePath(path, "pt-br"),
      "zh-CN": localePath(path, "zh-CN"),
      "x-default": localePath(path, "en"),
    },
  };
}

export { siteUrl };
