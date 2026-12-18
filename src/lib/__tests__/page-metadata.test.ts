import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({ locale: "en" }));

vi.mock("next-intl/server", () => ({
  getLocale: async () => state.locale,
  getTranslations: async (namespace: string) => (key: string) =>
    `${namespace}.${key}`,
}));
// next/font only works inside the Next compiler.
vi.mock("next/font/google", () => ({
  Noto_Sans_SC: () => ({ variable: "font-noto-sans-sc" }),
}));

import { generateMetadata as rootMetadata } from "@/app/[locale]/layout";
import { generateMetadata as restoreMetadata } from "@/app/[locale]/restore/layout";
import { generateMetadata as checkoutSuccessMetadata } from "@/app/[locale]/checkout/success/layout";

const LOCALES = ["en", "pt-br", "zh-CN"];

beforeEach(() => {
  state.locale = "en";
});

describe("home page metadata from the locale layout", () => {
  // "/pt-br/" and "/zh-CN/" answer with a 308 redirect to the slashless URL.
  it.each([
    ["en", "/", "https://www.sqlnoir.com/"],
    ["pt-br", "/pt-br", "https://www.sqlnoir.com/pt-br"],
    ["zh-CN", "/zh-CN", "https://www.sqlnoir.com/zh-CN"],
  ])("%s canonical and og:url do not point at a redirecting URL", async (locale, canonical, ogUrl) => {
    const metadata = await rootMetadata({ params: Promise.resolve({ locale }) });

    expect(metadata.alternates?.canonical).toBe(canonical);
    expect(metadata.openGraph?.url).toBe(ogUrl);
  });

  it("hreflang names every locale's home page and x-default", async () => {
    for (const locale of LOCALES) {
      const metadata = await rootMetadata({ params: Promise.resolve({ locale }) });

      expect(metadata.alternates?.languages).toEqual({
        en: "/",
        "pt-br": "/pt-br",
        "zh-CN": "/zh-CN",
        "x-default": "/",
      });
    }
  });
});

describe("utility routes stay out of the index", () => {
  it.each(LOCALES)("/restore is noindex, nofollow in %s", async (locale) => {
    state.locale = locale;
    const metadata = await restoreMetadata();

    expect(metadata.robots).toEqual({ index: false, follow: false });
  });

  it.each([
    ["en", "/restore"],
    ["pt-br", "/pt-br/restore"],
    ["zh-CN", "/zh-CN/restore"],
  ])("/restore in %s has its own title and canonical, not the home page's", async (locale, canonical) => {
    state.locale = locale;
    const metadata = await restoreMetadata();

    expect(metadata.title).toBe("restore.title");
    expect(metadata.alternates).toEqual({ canonical });
  });

  it.each(LOCALES)("/checkout/success is noindex, nofollow in %s", async (locale) => {
    state.locale = locale;
    const metadata = await checkoutSuccessMetadata();

    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
