import React from "react";
import {
  act,
  create,
  type ReactTestRenderer,
} from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useLocale: () => "en",
}));

vi.mock("../../hooks/useDatabase", () => ({
  useDatabase: () => ({
    isLoading: false,
    error: null,
    isInitialized: false,
  }),
}));

vi.mock("../../services/DatabaseService", () => ({
  db: {
    executeQuery: vi.fn(),
  },
}));

import { SQLEditor } from "../case-study/SQLEditor";

interface MockElement {
  tag: string;
  scrollTop: number;
  scrollLeft: number;
  offsetWidth: number;
  clientWidth: number;
  offsetHeight: number;
  clientHeight: number;
  value: string;
  selectionStart: number;
  selectionEnd: number;
  style: Record<string, string>;
  listeners: Map<string, Set<EventListener>>;
  addEventListener: (type: string, fn: EventListener) => void;
  removeEventListener: (type: string, fn: EventListener) => void;
  dispatch: (type: string) => void;
  getBoundingClientRect: () => { top: number; left: number; width: number; height: number };
}

function createMockElement(tag: string): MockElement {
  const listeners = new Map<string, Set<EventListener>>();
  return {
    tag,
    scrollTop: 0,
    scrollLeft: 0,
    offsetWidth: 500,
    clientWidth: 500,
    offsetHeight: 192,
    clientHeight: 192,
    value: "",
    selectionStart: 0,
    selectionEnd: 0,
    style: {},
    listeners,
    addEventListener(type: string, fn: EventListener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: EventListener) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type: string) {
      for (const fn of listeners.get(type) ?? []) {
        fn({ type } as Event);
      }
    },
    getBoundingClientRect: () => ({ top: 0, left: 0, width: 500, height: 192 }),
  };
}

function extractText(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (node && typeof node === "object" && "children" in node) {
    return extractText((node as { children: unknown }).children);
  }
  return "";
}

describe("SQLEditor scroll and layout synchronization", () => {
  let renderer: ReactTestRenderer | null = null;
  let textareaNode: MockElement;
  let viewportNode: MockElement;
  let highlightNode: MockElement;
  let resizeCallbacks: Array<() => void>;
  let disconnectSpy: ReturnType<typeof vi.fn>;
  let origWindow: typeof globalThis.window;
  let origLocalStorage: typeof globalThis.localStorage;
  let origResizeObserver: typeof globalThis.ResizeObserver;

  beforeEach(() => {
    origWindow = globalThis.window;
    origLocalStorage = globalThis.localStorage;
    origResizeObserver = globalThis.ResizeObserver;

    const storage = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => {
          storage.set(k, v);
        },
        removeItem: (k: string) => {
          storage.delete(k);
        },
      },
    });

    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        innerWidth: 1280,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    resizeCallbacks = [];
    disconnectSpy = vi.fn();
    class MockResizeObserver {
      private cb: () => void;
      constructor(cb: () => void) {
        this.cb = cb;
      }
      observe() {
        resizeCallbacks.push(this.cb);
      }
      disconnect() {
        disconnectSpy();
      }
    }
    Object.defineProperty(globalThis, "ResizeObserver", {
      configurable: true,
      value: MockResizeObserver,
    });

    textareaNode = createMockElement("textarea");
    viewportNode = createMockElement("div");
    highlightNode = createMockElement("div");
  });

  afterEach(() => {
    if (renderer) {
      act(() => renderer!.unmount());
      renderer = null;
    }
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: origWindow,
    });
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: origLocalStorage,
    });
    Object.defineProperty(globalThis, "ResizeObserver", {
      configurable: true,
      value: origResizeObserver,
    });
    vi.restoreAllMocks();
  });

  function mountEditor(query: string) {
    const createNodeMock = (element: React.ReactElement<{ "data-testid"?: string }>) => {
      if (element.type === "textarea") return textareaNode;
      if (element.props?.["data-testid"] === "sql-highlight-viewport") {
        return viewportNode;
      }
      if (element.props?.["data-testid"] === "sql-highlight-content") {
        return highlightNode;
      }
      return null;
    };

    act(() => {
      renderer = create(
        <SQLEditor
          query={query}
          onChangeQuery={vi.fn()}
          onChangeSelectedQuery={vi.fn()}
          onExecute={vi.fn()}
          placeholder="Write SQL..."
          caseId="case-001"
        />,
        { createNodeMock }
      );
    });
    return renderer!;
  }

  it("renders a block textarea paired with an overflow-hidden highlight viewport and translates highlight on scroll", () => {
    const tree = mountEditor("SELECT * FROM suspects\nWHERE id = 1;\n");

    const textarea = tree.root.findByType("textarea");
    const textareaClasses = String(textarea.props.className).split(/\s+/);
    expect(textareaClasses).toContain("block");
    expect(textareaClasses).toContain("whitespace-pre-wrap");
    expect(textareaClasses).toContain("break-words");
    expect(textareaClasses).toContain("placeholder:text-transparent");

    const viewport = tree.root.find(
      (n) => n.props["data-testid"] === "sql-highlight-viewport"
    );
    const viewportClasses = String(viewport.props.className).split(/\s+/);
    expect(viewportClasses).toContain("overflow-hidden");
    expect(viewportClasses).toContain("pointer-events-none");
    expect(viewportClasses).not.toContain("overflow-auto");

    const content = tree.root.find(
      (n) => n.props["data-testid"] === "sql-highlight-content"
    );
    // Trailing newline gets a zero-width space sentinel so the final line does not collapse
    expect(extractText(content.children).endsWith("\n\u200b")).toBe(true);

    // Simulate desktop wheel scrolling to the bottom + horizontal offset
    textareaNode.scrollTop = 180;
    textareaNode.scrollLeft = 24;
    viewportNode.scrollTop = 12;
    act(() => {
      textareaNode.dispatch("scroll");
    });

    expect(highlightNode.style.transform).toBe("translate3d(-24px, -180px, 0)");
    expect(viewportNode.scrollTop).toBe(0);
    expect(viewportNode.scrollLeft).toBe(0);

    // Scrolling back to top resets cleanly without negative zeros
    textareaNode.scrollTop = 0;
    textareaNode.scrollLeft = 0;
    act(() => {
      textareaNode.dispatch("scroll");
    });
    expect(highlightNode.style.transform).toBe("translate3d(0px, 0px, 0)");
  });

  it("matches classic desktop scrollbar gutter width and re-syncs on ResizeObserver and query edits", () => {
    // Classic non-overlay vertical scrollbar (16px wide)
    textareaNode.offsetWidth = 500;
    textareaNode.clientWidth = 484;
    textareaNode.offsetHeight = 192;
    textareaNode.clientHeight = 192;
    textareaNode.scrollTop = 120;

    const tree = mountEditor("SELECT * FROM crime_scene;\nSELECT * FROM suspects;");

    expect(viewportNode.style.right).toBe("16px");
    expect(viewportNode.style.bottom).toBe("0px");
    expect(highlightNode.style.transform).toBe("translate3d(0px, -120px, 0)");

    // Simulate deleting lines so textarea scrollTop clamps to 0 and scrollbar disappears without a scroll event
    textareaNode.scrollTop = 0;
    textareaNode.clientWidth = 500;
    act(() => {
      tree.update(
        <SQLEditor
          query="SELECT 1;"
          onChangeQuery={vi.fn()}
          onChangeSelectedQuery={vi.fn()}
          onExecute={vi.fn()}
          placeholder="Write SQL..."
          caseId="case-001"
        />
      );
    });

    expect(highlightNode.style.transform).toBe("translate3d(0px, 0px, 0)");
    expect(viewportNode.style.right).toBe("0px");

    // Simulate window/pane resize re-introducing scrollbar
    textareaNode.offsetWidth = 420;
    textareaNode.clientWidth = 405;
    textareaNode.scrollTop = 64;
    expect(resizeCallbacks.length).toBeGreaterThan(0);
    act(() => {
      resizeCallbacks.forEach((cb) => cb());
    });

    expect(viewportNode.style.right).toBe("15px");
    expect(highlightNode.style.transform).toBe("translate3d(0px, -64px, 0)");

    // Unmounting disconnects ResizeObserver and removes scroll listener
    act(() => {
      tree.unmount();
    });
    renderer = null;
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
    expect(textareaNode.listeners.get("scroll")?.size ?? 0).toBe(0);
  });
});
