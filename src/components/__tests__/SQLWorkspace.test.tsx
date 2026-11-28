import React from "react";
import {
  act,
  create,
  type ReactTestInstance,
  type ReactTestRenderer,
} from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_QUERY_ROWS, type QueryResult } from "@/services/DatabaseService";

const mocks = vi.hoisted(() => ({
  executeQuery: vi.fn<(sql: string) => Promise<QueryResult>>(),
  editorProps: {
    onChangeQuery: null as ((q: string) => void) | null,
    onExecute: null as (() => void) | null,
  },
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
  useLocale: () => "en",
}));

vi.mock("@/lib/posthog-events", () => ({
  trackSqlQuerySubmitted: vi.fn(),
}));

vi.mock("@/hooks/useDatabase", () => ({
  useDatabase: () => ({
    isLoading: false,
    error: null,
    isInitialized: true,
    executeQuery: mocks.executeQuery,
  }),
}));

vi.mock("../case-study/SQLEditor", () => ({
  SQLEditor: (props: {
    onChangeQuery: (q: string) => void;
    onExecute: () => void;
  }) => {
    mocks.editorProps.onChangeQuery = props.onChangeQuery;
    mocks.editorProps.onExecute = props.onExecute;
    return <div data-testid="sql-editor" />;
  },
}));

import { RESULTS_PAGE_SIZE, SQLWorkspace } from "../case-study/SQLWorkspace";

let renderer: ReactTestRenderer;

function getText(node: ReactTestInstance | string): string {
  if (typeof node === "string") return node;
  return node.children.map((c) => getText(c)).join("");
}

function getBodyRows(): ReactTestInstance[] {
  const tbody = renderer.root.findByType("tbody");
  return tbody.findAllByType("tr");
}

function getButtonByText(substring: string): ReactTestInstance | undefined {
  return renderer.root
    .findAllByType("button")
    .find((btn) => getText(btn).includes(substring));
}

async function runQuery(sql: string) {
  act(() => {
    mocks.editorProps.onChangeQuery?.(sql);
  });
  const executeButton = getButtonByText("caseStudy.execute")!;
  await act(async () => {
    await executeButton.props.onClick();
  });
}

describe("SQLWorkspace result cap, pagination, and truncation banner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    act(() => {
      renderer = create(<SQLWorkspace caseId="case-001" />);
    });
  });

  afterEach(() => {
    act(() => renderer.unmount());
  });

  it("paginates truncated cross-join results and displays a truncation banner", async () => {
    const rows = Array.from({ length: MAX_QUERY_ROWS }, (_, idx) => [
      idx + 1,
      `scene-${idx + 1}`,
      idx + 1001,
      `suspect-${idx + 1}`,
    ]);
    mocks.executeQuery.mockResolvedValueOnce({
      columns: ["id", "location", "id", "name"],
      values: rows,
      truncated: true,
      rowLimit: MAX_QUERY_ROWS,
    });

    await runQuery("SELECT * FROM crime_scene, suspects;");

    // Renders only one page of rows instead of all 1000 synchronously
    const page1Rows = getBodyRows();
    expect(page1Rows).toHaveLength(RESULTS_PAGE_SIZE);
    expect(getText(page1Rows[0])).toContain("scene-1");
    expect(getText(page1Rows[RESULTS_PAGE_SIZE - 1])).toContain(
      `scene-${RESULTS_PAGE_SIZE}`,
    );

    // Truncation banner is visible with the active cap
    const banner = renderer.root.find((n) => n.props.role === "status");
    expect(getText(banner)).toContain("caseStudy.resultsTruncated");
    expect(getText(banner)).toContain(`"limit":${MAX_QUERY_ROWS}`);

    // Pagination controls reflect page 1 of totalPages
    const prevBtn = getButtonByText("caseStudy.previousPage")!;
    const nextBtn = getButtonByText("caseStudy.nextPage")!;
    expect(prevBtn.props.disabled).toBe(true);
    expect(nextBtn.props.disabled).toBe(false);

    const renderedText = getText(renderer.root);
    expect(renderedText).toContain("caseStudy.showingRowsTruncated");
    expect(renderedText).toContain(
      `"start":1,"end":${RESULTS_PAGE_SIZE},"total":${MAX_QUERY_ROWS}`,
    );

    // Advance to page 2
    act(() => {
      nextBtn.props.onClick();
    });

    const page2Rows = getBodyRows();
    expect(page2Rows).toHaveLength(RESULTS_PAGE_SIZE);
    expect(getText(page2Rows[0])).toContain(`scene-${RESULTS_PAGE_SIZE + 1}`);
    expect(getButtonByText("caseStudy.previousPage")!.props.disabled).toBe(
      false,
    );

    // Return to page 1
    act(() => {
      getButtonByText("caseStudy.previousPage")!.props.onClick();
    });
    expect(getText(getBodyRows()[0])).toContain("scene-1");
  });

  it("resets pagination to page 1 when a new query runs", async () => {
    const firstRows = Array.from({ length: RESULTS_PAGE_SIZE + 15 }, (_, i) => [
      i + 1,
      `first-${i + 1}`,
    ]);
    mocks.executeQuery.mockResolvedValueOnce({
      columns: ["id", "label"],
      values: firstRows,
      truncated: false,
      rowLimit: MAX_QUERY_ROWS,
    });

    await runQuery("SELECT id, label FROM first_query;");

    // No truncation banner when result is not truncated
    expect(
      renderer.root.findAll((n) => n.props.role === "status"),
    ).toHaveLength(0);

    // Move to page 2 (15 remaining rows)
    act(() => {
      getButtonByText("caseStudy.nextPage")!.props.onClick();
    });
    expect(getBodyRows()).toHaveLength(15);
    expect(getButtonByText("caseStudy.nextPage")!.props.disabled).toBe(true);

    // Execute a second small query and verify page resets to 1 with no pagination bar
    mocks.executeQuery.mockResolvedValueOnce({
      columns: ["id", "label"],
      values: [
        [1, "small-1"],
        [2, "small-2"],
      ],
      truncated: false,
      rowLimit: MAX_QUERY_ROWS,
    });

    await runQuery("SELECT id, label FROM second_query;");

    expect(getBodyRows()).toHaveLength(2);
    expect(getText(getBodyRows()[0])).toContain("small-1");
    expect(getButtonByText("caseStudy.nextPage")).toBeUndefined();
    expect(getButtonByText("caseStudy.previousPage")).toBeUndefined();
  });

  it("defensively caps oversized result arrays even if truncated flag was omitted", async () => {
    const oversizedRows = Array.from(
      { length: MAX_QUERY_ROWS + 500 },
      (_, idx) => [idx + 1],
    );
    mocks.executeQuery.mockResolvedValueOnce({
      columns: ["id"],
      values: oversizedRows,
    });

    await runQuery("SELECT id FROM huge_result;");

    expect(getBodyRows()).toHaveLength(RESULTS_PAGE_SIZE);
    const banner = renderer.root.find((n) => n.props.role === "status");
    expect(getText(banner)).toContain("caseStudy.resultsTruncated");
    expect(getText(renderer.root)).toContain(`"total":${MAX_QUERY_ROWS}`);
  });

  it("clears previous results and pagination when the query fails", async () => {
    const rows = Array.from({ length: RESULTS_PAGE_SIZE + 5 }, (_, idx) => [
      idx + 1,
    ]);
    mocks.executeQuery.mockResolvedValueOnce({
      columns: ["id"],
      values: rows,
      truncated: true,
      rowLimit: MAX_QUERY_ROWS,
    });

    await runQuery("SELECT id FROM big;");
    expect(renderer.root.findAll((n) => n.props.role === "status")).toHaveLength(
      1,
    );
    expect(getButtonByText("caseStudy.nextPage")).toBeDefined();

    mocks.executeQuery.mockResolvedValueOnce({
      columns: [],
      values: [],
      error: "no such table: missing_table",
    });

    await runQuery("SELECT * FROM missing_table;");
    expect(renderer.root.findAll((n) => n.props.role === "status")).toHaveLength(
      0,
    );
    expect(getButtonByText("caseStudy.nextPage")).toBeUndefined();
    expect(getText(renderer.root)).toContain("caseStudy.errorInQuery");
  });
});
