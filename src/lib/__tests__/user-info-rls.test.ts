import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SERVER_ONLY_WRITE_ALLOWLIST = new Set([
  "src/app/api/claim-license/route.ts",
  "src/app/api/migrate-progress/route.ts",
  "src/app/api/webhooks/stripe/route.ts",
  "src/lib/license-revoke.ts",
]);

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === "__tests__") return [];
      return listSourceFiles(full);
    }
    if (!/\.(ts|tsx|js|jsx)$/.test(entry)) return [];
    if (/\.test\.(ts|tsx|js|jsx)$/.test(entry)) return [];
    return [full];
  });
}

describe("user_info and pending_licenses write boundaries", () => {
  it("keeps all direct writes to user_info and pending_licenses inside server-only service_role modules", () => {
    const files = listSourceFiles("src");
    const directWritePattern =
      /\.from\(\s*["'`](user_info|pending_licenses)["'`]\s*\)[\s\S]{0,200}?\.(insert|update|upsert|delete)\s*\(/g;

    const unexpectedWriters: string[] = [];
    for (const file of files) {
      const rel = relative(process.cwd(), file).replace(/\\/g, "/");
      const content = readFileSync(file, "utf8");
      if (directWritePattern.test(content) && !SERVER_ONLY_WRITE_ALLOWLIST.has(rel)) {
        unexpectedWriters.push(rel);
      }
      directWritePattern.lastIndex = 0;
    }

    expect(unexpectedWriters).toEqual([]);
  });

  it("hardens public.user_info RLS and grants in the latest migration", () => {
    const sql = readFileSync(
      "supabase/migrations/20261211000000_harden_user_info_rls.sql",
      "utf8"
    );

    expect(sql).toMatch(/DROP POLICY IF EXISTS "Users can update own info" ON public\.user_info;/i);
    expect(sql).toMatch(/DROP POLICY IF EXISTS "Users can create their own info" ON public\.user_info;/i);
    expect(sql).toMatch(/CREATE POLICY "Users can read own info"\s+ON public\.user_info\s+FOR SELECT\s+TO authenticated/i);
    expect(sql).toMatch(/REVOKE ALL ON TABLE public\.user_info FROM PUBLIC, anon, authenticated;/i);
    expect(sql).toMatch(/GRANT SELECT ON TABLE public\.user_info TO authenticated;/i);
    expect(sql).toMatch(/REVOKE ALL ON TABLE public\.pending_licenses FROM PUBLIC, anon, authenticated;/i);
    expect(sql).toMatch(/REVOKE EXECUTE ON FUNCTION public\.handle_new_user\(\) FROM PUBLIC, anon, authenticated;/i);
    expect(sql).toMatch(/REVOKE EXECUTE ON FUNCTION public\.increment_user_xp\(uuid, text\) FROM PUBLIC, anon;/i);
  });
});
