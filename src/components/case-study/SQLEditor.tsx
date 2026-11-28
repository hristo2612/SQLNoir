import { useRef, useEffect, useState, useCallback } from "react";
import { useLocale } from "next-intl";
import { db } from "../../services/DatabaseService";
import { useDatabase } from "../../hooks/useDatabase";

// SQL keywords to highlight
const SQL_KEYWORDS = [
  "SELECT",
  "FROM",
  "WHERE",
  "JOIN",
  "LEFT",
  "RIGHT",
  "INNER",
  "OUTER",
  "GROUP",
  "ORDER",
  "BY",
  "HAVING",
  "LIMIT",
  "OFFSET",
  "INSERT",
  "UPDATE",
  "DELETE",
  "CREATE",
  "ALTER",
  "DROP",
  "TABLE",
  "INDEX",
  "VIEW",
  "INTO",
  "VALUES",
  "SET",
  "NOT",
  "NULL",
  "DEFAULT",
  "PRIMARY",
  "FOREIGN",
  "KEY",
  "AND",
  "OR",
  "IN",
  "BETWEEN",
  "LIKE",
  "IS",
  "AS",
  "DISTINCT",
  "COUNT",
  "SUM",
  "AVG",
  "MIN",
  "MAX",
  "ON",
  "ASC",
  "DESC",
].sort();

interface SQLEditorProps {
  query: string;
  onChangeQuery: (query: string) => void;
  onChangeSelectedQuery: (selectedQuery: string) => void;
  onExecute: () => void;
  placeholder?: string;
  caseId: string;
}

interface Token {
  type: "keyword" | "string" | "number" | "comment" | "text";
  value: string;
}

interface SuggestionPosition {
  top: number;
  left: number;
}

interface Suggestion {
  text: string;
  type: "keyword" | "table";
}

export function SQLEditor({
  query,
  onChangeQuery,
  onChangeSelectedQuery,
  onExecute,
  placeholder,
  caseId,
}: SQLEditorProps) {
  const locale = useLocale();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightViewportRef = useRef<HTMLDivElement>(null);
  const highlightRef = useRef<HTMLDivElement>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [suggestionPosition, setSuggestionPosition] =
    useState<SuggestionPosition | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [tableNames, setTableNames] = useState<string[]>([]);
  const { isInitialized } = useDatabase(caseId, locale);

  // Check if device is mobile
  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth <= 768);
    };
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  // Load saved query from localStorage on mount
  useEffect(() => {
    const savedQuery = localStorage.getItem(`sqlnoir-query-${caseId}`);
    if (savedQuery && query === "") {
      onChangeQuery(savedQuery);
    }
  }, [caseId]);

  // Save query to localStorage on change
  useEffect(() => {
    localStorage.setItem(`sqlnoir-query-${caseId}`, query);
  }, [query, caseId]);

  // Fetch table names when database is initialized
  useEffect(() => {
    const fetchTableNames = async () => {
      if (!isInitialized) return;

      try {
        const result = await db.executeQuery(`
          SELECT name FROM sqlite_master 
          WHERE type='table' AND name NOT LIKE 'sqlite_%'
        `);
        setTableNames(result.values.map(([name]) => name as string));
      } catch (error) {
        console.error("Error fetching table names:", error);
      }
    };

    fetchTableNames();
  }, [isInitialized]);

  // Handle keyboard shortcuts and suggestions
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Check for Ctrl+Enter or Cmd+Enter
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        onExecute();
        return;
      }

      // Handle suggestion navigation
      if (suggestions.length > 0) {
        if (e.key === "Tab" || e.key === "Enter") {
          e.preventDefault();
          if (suggestions[0]) {
            insertSuggestion(suggestions[0]);
          }
        }
      }
    };

    textarea.addEventListener("keydown", handleKeyDown);
    return () => textarea.removeEventListener("keydown", handleKeyDown);
  }, [onExecute, suggestions]);

  const syncHighlight = useCallback(() => {
    const textarea = textareaRef.current;
    const highlight = highlightRef.current;
    const viewport = highlightViewportRef.current;

    if (!textarea || !highlight) return;

    const tx = textarea.scrollLeft ? -textarea.scrollLeft : 0;
    const ty = textarea.scrollTop ? -textarea.scrollTop : 0;
    highlight.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;

    if (viewport) {
      const scrollbarWidth = Math.max(
        0,
        textarea.offsetWidth - textarea.clientWidth
      );
      const scrollbarHeight = Math.max(
        0,
        textarea.offsetHeight - textarea.clientHeight
      );
      viewport.style.right = `${scrollbarWidth}px`;
      viewport.style.bottom = `${scrollbarHeight}px`;
      if (viewport.scrollTop !== 0) viewport.scrollTop = 0;
      if (viewport.scrollLeft !== 0) viewport.scrollLeft = 0;
    }
  }, []);

  // Sync scroll and scrollbar gutter between textarea and highlight layer
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    syncHighlight();

    textarea.addEventListener("scroll", syncHighlight, { passive: true });
    window.addEventListener("resize", syncHighlight);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(syncHighlight);
      resizeObserver.observe(textarea);
    }

    return () => {
      textarea.removeEventListener("scroll", syncHighlight);
      window.removeEventListener("resize", syncHighlight);
      resizeObserver?.disconnect();
    };
  }, [syncHighlight]);

  // Re-sync highlight when query changes (edits, paste, clear, or scrollbar toggle)
  useEffect(() => {
    syncHighlight();
  }, [query, syncHighlight]);

  // Handle text selection
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const handleSelection = () => {
      const selectedText = textarea.value.substring(
        textarea.selectionStart,
        textarea.selectionEnd
      );
      onChangeSelectedQuery(selectedText);
    };

    textarea.addEventListener("mouseup", handleSelection);
    textarea.addEventListener("keyup", handleSelection);
    textarea.addEventListener("select", handleSelection);

    return () => {
      textarea.removeEventListener("mouseup", handleSelection);
      textarea.removeEventListener("keyup", handleSelection);
      textarea.removeEventListener("select", handleSelection);
    };
  }, [onChangeSelectedQuery]);

  const getCurrentWordAndPosition = () => {
    const textarea = textareaRef.current;
    if (!textarea) return { word: "", position: null };

    const cursorPosition = textarea.selectionStart;
    const textBeforeCursor = query.substring(0, cursorPosition);
    const words = textBeforeCursor.split(/\s+/);
    const currentWord = words[words.length - 1].toUpperCase();

    // Calculate position for suggestion popup
    const textLines = textBeforeCursor.split("\n");
    const currentLine = textLines[textLines.length - 1];
    const lineHeight = 20; // Approximate line height in pixels

    const rect = textarea.getBoundingClientRect();
    const position: SuggestionPosition = {
      top: rect.top + (textLines.length - 1) * lineHeight,
      left: rect.left + currentLine.length * 8, // Approximate character width
    };

    return { word: currentWord, position };
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newValue = e.target.value;
    onChangeQuery(newValue);

    if (!isMobile) {
      setSuggestions([]);
      setSuggestionPosition(null);
      return;
    }

    const { word, position } = getCurrentWordAndPosition();

    if (word.length >= 1) {
      // Get keyword matches
      const keywordMatches = SQL_KEYWORDS.filter(
        (keyword) => keyword.startsWith(word) && keyword !== word
      ).map((text) => ({ text, type: "keyword" as const }));

      // Get table name matches
      const tableMatches = tableNames
        .filter(
          (table) =>
            table.toUpperCase().startsWith(word) && table.toUpperCase() !== word
        )
        .map((text) => ({ text, type: "table" as const }));

      // Combine and limit suggestions
      const allSuggestions = [...keywordMatches, ...tableMatches].slice(0, 5);
      setSuggestions(allSuggestions);
      setSuggestionPosition(position);
    } else {
      setSuggestions([]);
      setSuggestionPosition(null);
    }
  };

  const insertSuggestion = (suggestion: Suggestion) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    // Prevent default button behavior that might cause focus loss
    event?.preventDefault();

    const cursorPosition = textarea.selectionStart;
    const textBeforeCursor = query.substring(0, cursorPosition);
    const textAfterCursor = query.substring(cursorPosition);
    const words = textBeforeCursor.split(/\s+/);
    const lastWord = words[words.length - 1];

    const newValue =
      textBeforeCursor.slice(0, -lastWord.length) +
      suggestion.text +
      textAfterCursor; // Removed space addition

    // Keep track of where cursor should be after the update
    const newCursorPosition =
      cursorPosition - lastWord.length + suggestion.text.length;

    onChangeQuery(newValue);
    setSuggestions([]);
    setSuggestionPosition(null);

    // Ensure textarea keeps focus and cursor position is maintained
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(newCursorPosition, newCursorPosition);
      syncHighlight();
    });
  };

  const tokenize = (code: string): Token[] => {
    const tokens: Token[] = [];
    let remaining = code;

    while (remaining.length > 0) {
      // Check for keywords - only match complete words
      const keywordMatch = remaining.match(/^([a-zA-Z_][a-zA-Z0-9_]*)/);
      if (
        keywordMatch &&
        SQL_KEYWORDS.includes(keywordMatch[0].toUpperCase())
      ) {
        tokens.push({ type: "keyword", value: keywordMatch[0] });
        remaining = remaining.slice(keywordMatch[0].length);
        continue;
      }

      // If we found a word but it's not a keyword, treat it as text
      if (keywordMatch) {
        tokens.push({ type: "text", value: keywordMatch[0] });
        remaining = remaining.slice(keywordMatch[0].length);
        continue;
      }

      // Check for strings
      const stringMatch = remaining.match(/^(['"][^'"]*['"])/);
      if (stringMatch) {
        tokens.push({ type: "string", value: stringMatch[0] });
        remaining = remaining.slice(stringMatch[0].length);
        continue;
      }

      // Check for numbers
      const numberMatch = remaining.match(/^(\d+(\.\d+)?)/);
      if (numberMatch) {
        tokens.push({ type: "number", value: numberMatch[0] });
        remaining = remaining.slice(numberMatch[0].length);
        continue;
      }

      // Check for comments
      const commentMatch = remaining.match(/^(--[^\n]*)/);
      if (commentMatch) {
        tokens.push({ type: "comment", value: commentMatch[0] });
        remaining = remaining.slice(commentMatch[0].length);
        continue;
      }

      // Take one character as text
      tokens.push({ type: "text", value: remaining[0] });
      remaining = remaining.slice(1);
    }

    return tokens;
  };

  return (
    <div className="relative font-mono text-sm">
      <div
        ref={highlightViewportRef}
        data-testid="sql-highlight-viewport"
        className="absolute inset-0 overflow-hidden pointer-events-none select-none"
        aria-hidden="true"
        onScroll={(e) => {
          e.currentTarget.scrollTop = 0;
          e.currentTarget.scrollLeft = 0;
        }}
      >
        <div
          ref={highlightRef}
          data-testid="sql-highlight-content"
          className="w-full p-4 whitespace-pre-wrap break-words text-amber-100 will-change-transform"
        >
          {query ? (
            <>
              {tokenize(query).map((token, i) => {
                switch (token.type) {
                  case "keyword":
                    return (
                      <span key={i} className="sql-keyword">
                        {token.value}
                      </span>
                    );
                  case "string":
                    return (
                      <span key={i} className="sql-string">
                        {token.value}
                      </span>
                    );
                  case "number":
                    return (
                      <span key={i} className="sql-number">
                        {token.value}
                      </span>
                    );
                  case "comment":
                    return (
                      <span key={i} className="sql-comment">
                        {token.value}
                      </span>
                    );
                  default:
                    return <span key={i}>{token.value}</span>;
                }
              })}
              {query.endsWith("\n") ? "\u200b" : null}
            </>
          ) : (
            <span className="sql-placeholder">{placeholder}</span>
          )}
        </div>
      </div>
      <textarea
        ref={textareaRef}
        value={query}
        onChange={handleInputChange}
        placeholder={placeholder}
        spellCheck={false}
        className="block w-full h-48 overflow-auto whitespace-pre-wrap break-words border-0 bg-transparent text-transparent placeholder:text-transparent caret-amber-100 p-4 resize-none focus:outline-none"
        style={{ caretColor: "#fef3c7" }}
      />
      {isMobile && suggestions.length > 0 && suggestionPosition && (
        <div
          className="absolute z-50 bg-amber-800 rounded-lg shadow-lg border border-amber-700 max-w-[200px]"
          style={{
            top: `${Math.max(0, suggestionPosition.top - 150)}px`,
            left: `${Math.min(
              suggestionPosition.left,
              window.innerWidth - 220
            )}px`,
            transform: "translateZ(0)", // Force GPU acceleration
          }}
        >
          {suggestions.map((suggestion, index) => (
            <button
              key={index}
              className="w-full px-4 py-3 text-left text-amber-100 hover:bg-amber-700 first:rounded-t-lg last:rounded-b-lg border-b border-amber-700 last:border-0 flex items-center touch-manipulation truncate"
              onMouseDown={(e) => {
                // Prevent focus loss and view shifting
                e.preventDefault();
                insertSuggestion(suggestion);
              }}
            >
              <span className="flex-1 truncate">{suggestion.text}</span>
              <span className="text-xs text-amber-400 ml-2">
                {suggestion.type === "table" ? "table" : "keyword"}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
