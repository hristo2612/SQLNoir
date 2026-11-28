import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, MAX_QUERY_ROWS } from "../DatabaseService";

describe("DatabaseService.executeQuery row cap", () => {
  beforeAll(async () => {
    await db.initialize((file) => path.resolve(process.cwd(), "public", file));
    await db.loadCaseDatabase("case-001", "en");
  });

  afterAll(async () => {
    // Clean up any temp table created by multi-statement tests
    await db.executeQuery("DROP TABLE IF EXISTS temp.tmp_cap_check;");
  });

  it("caps a Cartesian cross join (issue #35 reproducer) at MAX_QUERY_ROWS and flags truncation", async () => {
    const countResult = await db.executeQuery(
      "SELECT COUNT(*) FROM crime_scene, suspects;",
    );
    expect(countResult.error).toBeUndefined();
    expect(Number(countResult.values[0][0])).toBe(40000);

    const crossJoin = await db.executeQuery(
      "SELECT * FROM crime_scene, suspects;",
    );
    expect(crossJoin.error).toBeUndefined();
    expect(crossJoin.columns.length).toBeGreaterThan(0);
    expect(crossJoin.values).toHaveLength(MAX_QUERY_ROWS);
    expect(crossJoin.truncated).toBe(true);
    expect(crossJoin.rowLimit).toBe(MAX_QUERY_ROWS);
  });

  it("short-circuits a 3-way Cartesian cross join (8M rows) without exhausting memory", async () => {
    const start = Date.now();
    const result = await db.executeQuery(
      "SELECT * FROM crime_scene, suspects, interviews;",
    );
    const elapsedMs = Date.now() - start;

    expect(result.error).toBeUndefined();
    expect(result.values).toHaveLength(MAX_QUERY_ROWS);
    expect(result.truncated).toBe(true);
    expect(result.rowLimit).toBe(MAX_QUERY_ROWS);
    expect(elapsedMs).toBeLessThan(2000);
  });

  it("stops an unbounded recursive CTE at MAX_QUERY_ROWS instead of hanging", async () => {
    const result = await db.executeQuery(
      "WITH RECURSIVE cnt(x) AS (VALUES(1) UNION ALL SELECT x + 1 FROM cnt) SELECT x FROM cnt;",
    );
    expect(result.error).toBeUndefined();
    expect(result.columns).toEqual(["x"]);
    expect(result.values).toHaveLength(MAX_QUERY_ROWS);
    expect(result.values[0]).toEqual([1]);
    expect(result.values[MAX_QUERY_ROWS - 1]).toEqual([MAX_QUERY_ROWS]);
    expect(result.truncated).toBe(true);
    expect(result.rowLimit).toBe(MAX_QUERY_ROWS);
  });

  it("does not mark queries at or below the row limit as truncated", async () => {
    const normal = await db.executeQuery("SELECT * FROM crime_scene;");
    expect(normal.error).toBeUndefined();
    expect(normal.values).toHaveLength(100);
    expect(normal.truncated).toBe(false);

    const exactLimit = await db.executeQuery(
      `SELECT * FROM crime_scene, suspects LIMIT ${MAX_QUERY_ROWS};`,
    );
    expect(exactLimit.error).toBeUndefined();
    expect(exactLimit.values).toHaveLength(MAX_QUERY_ROWS);
    expect(exactLimit.truncated).toBe(false);

    const oneOver = await db.executeQuery(
      `SELECT * FROM crime_scene, suspects LIMIT ${MAX_QUERY_ROWS + 1};`,
    );
    expect(oneOver.error).toBeUndefined();
    expect(oneOver.values).toHaveLength(MAX_QUERY_ROWS);
    expect(oneOver.truncated).toBe(true);
  });

  it("supports custom maxRows options and zero-row queries cleanly", async () => {
    const customCapped = await db.executeQuery("SELECT * FROM crime_scene;", {
      maxRows: 10,
    });
    expect(customCapped.error).toBeUndefined();
    expect(customCapped.values).toHaveLength(10);
    expect(customCapped.truncated).toBe(true);
    expect(customCapped.rowLimit).toBe(10);

    const empty = await db.executeQuery(
      "SELECT * FROM crime_scene WHERE id = -1;",
    );
    expect(empty.error).toBeUndefined();
    expect(empty.columns).toEqual([]);
    expect(empty.values).toEqual([]);
    expect(empty.truncated).toBe(false);
  });

  it("preserves multi-statement DDL/DML before SELECT and avoids materializing extra SELECTs", async () => {
    const ddlThenSelect = await db.executeQuery(`
      CREATE TEMP TABLE tmp_cap_check (val INTEGER);
      INSERT INTO tmp_cap_check VALUES (42);
      SELECT val FROM tmp_cap_check;
    `);
    expect(ddlThenSelect.error).toBeUndefined();
    expect(ddlThenSelect.columns).toEqual(["val"]);
    expect(ddlThenSelect.values).toEqual([[42]]);
    expect(ddlThenSelect.truncated).toBe(false);

    const twoSelects = await db.executeQuery(
      "SELECT id FROM crime_scene LIMIT 2; SELECT * FROM crime_scene, suspects, interviews;",
    );
    expect(twoSelects.error).toBeUndefined();
    expect(twoSelects.values).toHaveLength(2);
    expect(twoSelects.truncated).toBe(false);
  });

  it("returns SQLite errors cleanly and keeps the database usable afterward", async () => {
    const bad = await db.executeQuery("SELECT * FROM no_such_table;");
    expect(bad.error).toContain("no such table");
    expect(bad.values).toEqual([]);

    const ok = await db.executeQuery("SELECT COUNT(*) FROM crime_scene;");
    expect(ok.error).toBeUndefined();
    expect(Number(ok.values[0][0])).toBe(100);
  });
});
