import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import middleware from "@/middleware";

// The locale middleware can add a `Link` response header with an hreflang
// alternate in every locale for every path. It knows nothing about which pages
// exist, so on single-locale pages (blog posts, the pt-br landing pages) it
// pointed crawlers at 404s. It is switched off in src/i18n/routing.ts; pages
// declare their own hreflang in <head>.

const GOOGLEBOT =
  "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

function respond(path: string) {
  const request = new NextRequest(`https://www.sqlnoir.com${path}`, {
    headers: { "user-agent": GOOGLEBOT },
  });
  return middleware(request);
}

describe("locale middleware response headers", () => {
  it.each([
    "/blog/sql-join-types-explained",
    "/pt-br/blog/jogos-para-aprender-sql",
    "/zh-CN/blog/sqlnoir-vs-leetcode-sql",
    "/pt-br/praticar",
    "/pt-br/sql-para-iniciantes",
    "/",
    "/pt-br/cases",
  ])("sends no hreflang Link header for %s", (path) => {
    const response = respond(path);

    expect(response.status).toBe(200);
    expect(response.headers.get("link") ?? "").not.toContain("hreflang");
  });

  it("still routes an unprefixed path to the default locale", () => {
    expect(respond("/cases").headers.get("x-middleware-rewrite")).toBe(
      "https://www.sqlnoir.com/en/cases"
    );
  });
});
