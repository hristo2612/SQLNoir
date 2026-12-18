import { describe, it, expect, vi, afterEach } from "vitest";
import sitemap from "@/app/sitemap";
import { blogPostsMeta } from "@/lib/blog-posts";
import { getAllCases, getCaseSlug } from "@/lib/case-utils";
import { SITE_WIDE_LAST_MODIFIED } from "@/lib/seo";

const BASE = "https://www.sqlnoir.com";
const LOCALES = ["en", "pt-br", "zh-CN"];

// What www.sqlnoir.com/sitemap.xml published, as fetched on 19 Dec 2026, for
// every URL without a date of its own (a build timestamp). A lastmod must
// never move earlier than a date Google has already been given.
const PUBLISHED_BUILD_STAMP = new Date("2026-12-17T05:37:38.074Z");

const time = (value: string | Date | undefined) => new Date(value ?? NaN).getTime();
const byUrl = () => new Map(sitemap().map((entry) => [entry.url, entry]));
const blogUrl = (post: (typeof blogPostsMeta)[number]) => {
  const locale = post.locale ?? "en";
  return `${BASE}${locale === "en" ? "" : `/${locale}`}/blog/${post.slug}`;
};

afterEach(() => {
  vi.useRealTimers();
});

describe("sitemap lastmod", () => {
  it("does not change with the time of the build", () => {
    const firstBuild = new Date("2027-03-01T10:11:12.345Z");
    const secondBuild = new Date("2027-08-20T18:30:40.678Z");
    vi.useFakeTimers();
    vi.setSystemTime(firstBuild);
    const first = sitemap();
    vi.setSystemTime(secondBuild);
    const second = sitemap();

    expect(second).toEqual(first);
    for (const entry of [...first, ...second]) {
      expect(time(entry.lastModified), entry.url).not.toBe(firstBuild.getTime());
      expect(time(entry.lastModified), entry.url).not.toBe(secondBuild.getTime());
    }
  });

  it("gives every URL a valid date", () => {
    expect(SITE_WIDE_LAST_MODIFIED).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const entry of sitemap()) {
      expect(Number.isNaN(time(entry.lastModified)), entry.url).toBe(false);
    }
  });

  it("is not set ahead of the calendar", () => {
    const oneDay = 24 * 60 * 60 * 1000;
    expect(time(SITE_WIDE_LAST_MODIFIED)).toBeLessThanOrEqual(Date.now() + oneDay);
  });

  it("never moves earlier than the date production already published", () => {
    const blogDates = new Map(
      blogPostsMeta.map((post) => [blogUrl(post), time(post.lastModified ?? post.date)])
    );
    for (const entry of sitemap()) {
      const floor = blogDates.get(entry.url) ?? PUBLISHED_BUILD_STAMP.getTime();
      expect(time(entry.lastModified), entry.url).toBeGreaterThanOrEqual(floor);
    }
  });

  it("keeps each blog post on its own date", () => {
    const entries = byUrl();
    for (const post of blogPostsMeta) {
      expect(time(entries.get(blogUrl(post))?.lastModified), post.slug).toBe(
        time(post.lastModified ?? post.date)
      );
    }
  });
});

describe("sitemap URLs", () => {
  it("lists every URL once, on the www host, with no trailing slash", () => {
    const urls = sitemap().map((entry) => entry.url);
    expect(new Set(urls).size).toBe(urls.length);
    for (const url of urls) {
      expect(url.startsWith(BASE), url).toBe(true);
      expect(url.endsWith("/"), url).toBe(false);
    }
  });

  it("lists every translated page in every locale", () => {
    const entries = byUrl();
    const paths = [
      "",
      "/cases",
      "/blog",
      "/help",
      "/faq",
      "/privacy",
      "/terms",
      "/contact",
      ...getAllCases().map((caseData) => `/cases/${getCaseSlug(caseData)}`),
    ];
    for (const path of paths) {
      expect(entries.has(`${BASE}${path}`), `en ${path}`).toBe(true);
      expect(entries.has(`${BASE}/pt-br${path}`), `pt-br ${path}`).toBe(true);
      expect(entries.has(`${BASE}/zh-CN${path}`), `zh-CN ${path}`).toBe(true);
    }
  });

  it("lists every blog post once, under its own locale only", () => {
    const urls = sitemap().map((entry) => entry.url);
    for (const post of blogPostsMeta) {
      const matches = urls.filter((url) => url.endsWith(`/blog/${post.slug}`));
      expect(matches, post.slug).toEqual([blogUrl(post)]);
    }
  });

  it("keeps utility and transactional routes out", () => {
    for (const entry of sitemap()) {
      expect(entry.url).not.toMatch(/\/(restore|checkout|api)(\/|$)/);
    }
  });
});

describe("sitemap hreflang", () => {
  it("gives a translated page en, pt-br, zh-CN and x-default, itself included", () => {
    const clusters = sitemap().filter((entry) => entry.alternates?.languages);
    expect(clusters.length).toBeGreaterThan(0);
    for (const entry of clusters) {
      const languages = entry.alternates!.languages as Record<string, string>;
      expect(Object.keys(languages).sort(), entry.url).toEqual(
        [...LOCALES, "x-default"].sort()
      );
      expect(Object.values(languages), entry.url).toContain(entry.url);
      expect(languages["x-default"], entry.url).toBe(languages.en);
    }
  });

  // Google drops an hreflang pair unless both pages name each other, so each
  // alternate needs its own <url> entry carrying the same set of alternates.
  it("is reciprocal: every alternate is its own entry with the same alternates", () => {
    const entries = byUrl();
    for (const entry of entries.values()) {
      const languages = entry.alternates?.languages as Record<string, string> | undefined;
      if (!languages) continue;
      for (const [locale, url] of Object.entries(languages)) {
        const other = entries.get(url);
        expect(other, `${entry.url} -> ${locale} ${url}`).toBeDefined();
        expect(other!.alternates?.languages, `${url} back to ${entry.url}`).toEqual(languages);
      }
    }
  });

  it("puts each locale URL under its own hreflang code", () => {
    for (const entry of sitemap()) {
      const languages = entry.alternates?.languages as Record<string, string> | undefined;
      if (!languages) continue;
      expect(languages["pt-br"].startsWith(`${BASE}/pt-br`), entry.url).toBe(true);
      expect(languages["zh-CN"].startsWith(`${BASE}/zh-CN`), entry.url).toBe(true);
      expect(languages.en).not.toMatch(/\/(pt-br|zh-CN)(\/|$)/);
    }
  });

  it("gives single-locale pages no alternates", () => {
    const entries = byUrl();
    const singleLocale = [
      ...blogPostsMeta.map(blogUrl),
      `${BASE}/pt-br/praticar`,
      `${BASE}/pt-br/sql-para-iniciantes`,
    ];
    for (const url of singleLocale) {
      expect(entries.get(url), url).toBeDefined();
      expect(entries.get(url)!.alternates, url).toBeUndefined();
    }
  });
});
