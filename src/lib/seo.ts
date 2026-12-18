const siteUrl = "https://www.sqlnoir.com";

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
