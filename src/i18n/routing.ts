import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: ["en", "pt-br", "zh-CN"],
  defaultLocale: "en",
  localePrefix: "as-needed",
  // Off on purpose. With this on, the middleware adds a `Link` response header
  // that lists an hreflang alternate in every locale for every path. Blog posts
  // and the pt-br landing pages exist in one locale only, so that header sent
  // crawlers to 404s. Each page declares its own hreflang in <head> through
  // generateMetadata (see src/lib/seo.ts), which knows what really exists.
  alternateLinks: false,
});
