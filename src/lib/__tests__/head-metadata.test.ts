import { describe, it, expect, beforeAll } from "vitest";
import loadConfig from "next/dist/server/config";
import { PHASE_PRODUCTION_SERVER } from "next/constants";
import { shouldServeStreamingMetadata } from "next/dist/server/lib/streaming-metadata";
import { HTML_LIMITED_BOT_UA_RE_STRING } from "next/dist/shared/lib/router/utils/is-bot";

// Guards `htmlLimitedBots` in next.config.mjs.
//
// Next decides per request, from the User-Agent, whether to stream metadata.
// When it streams, <title>, the description, robots, rel=canonical and
// hreflang land inside <body>, where Google ignores them. Next keeps them in
// <head> only for user agents matched by `htmlLimitedBots`, and its default
// list leaves out Googlebot and every browser.
//
// The test reads the setting through Next's own config loader and feeds it to
// Next's own decision function, the same two steps the server takes. The
// imports reach into next/dist on purpose: if a Next upgrade moves or changes
// them, this fails and the head/body check has to be redone on a real build.

const USER_AGENTS: Record<string, string> = {
  "Googlebot desktop":
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  "Googlebot smartphone":
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  Bingbot:
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
  Applebot:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.1 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)",
  DuckDuckBot: "DuckDuckBot/1.1; (+http://duckduckgo.com/duckduckbot.html)",
  GPTBot:
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot",
  ClaudeBot:
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
  PerplexityBot:
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
  "OAI-SearchBot":
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot",
  Chrome:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

describe("metadata is rendered in <head> for every user agent", () => {
  // What the running server holds: Next turns the RegExp from next.config.mjs
  // into its source string while loading the config.
  let htmlLimitedBots: string;

  beforeAll(async () => {
    const config = await loadConfig(PHASE_PRODUCTION_SERVER, process.cwd(), {
      silent: true,
    });
    htmlLimitedBots = config.htmlLimitedBots as unknown as string;
  });

  it("next.config.mjs replaces Next's default bot list", () => {
    expect(typeof htmlLimitedBots).toBe("string");
    expect(htmlLimitedBots).not.toBe(HTML_LIMITED_BOT_UA_RE_STRING);
  });

  it.each(Object.entries(USER_AGENTS))(
    "%s does not get streamed metadata",
    (_name, userAgent) => {
      expect(shouldServeStreamingMetadata(userAgent, htmlLimitedBots)).toBe(
        false
      );
    }
  );

  // The reason the setting exists. If a Next upgrade makes this fail, Next's
  // default changed and the setting may no longer be needed.
  it("Next's default would stream to Googlebot and to browsers", () => {
    const nextDefault = undefined as unknown as string;
    for (const name of ["Googlebot desktop", "Googlebot smartphone", "Chrome"]) {
      expect(shouldServeStreamingMetadata(USER_AGENTS[name], nextDefault)).toBe(
        true
      );
    }
  });
});
