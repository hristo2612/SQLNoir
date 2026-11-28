"use client";

import { useEffect, useState } from "react";
import {
  Play,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Command,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { SQLEditor } from "./SQLEditor";
import { useDatabase } from "../../hooks/useDatabase";
import {
  MAX_QUERY_ROWS,
  type QueryResult,
} from "../../services/DatabaseService";
import { trackSqlQuerySubmitted } from "../../lib/posthog-events";
import { translateSqlError } from "../../lib/translateSqlError";
import { useTranslations, useLocale } from "next-intl";

export const RESULTS_PAGE_SIZE = 50;

interface SQLWorkspaceProps {
  caseId: string;
}

export function SQLWorkspace({ caseId }: SQLWorkspaceProps) {
  const t = useTranslations();
  const locale = useLocale();
  const [query, setQuery] = useState("");
  const [selectedQuery, setSelectedQuery] = useState("");
  const [error, setError] = useState("");
  const [results, setResults] = useState<QueryResult>({
    columns: [],
    values: [],
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [isExecuting, setIsExecuting] = useState(false);
  const [isResultsExpanded, setIsResultsExpanded] = useState(true);
  const hasSelection = selectedQuery.trim().length > 0;
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [platform, setPlatform] = useState<"mac" | "windows" | "other">("other");

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const updateViewport = () => {
      setIsMobileViewport(window.innerWidth <= 768);
    };

    updateViewport();
    window.addEventListener("resize", updateViewport);
    return () => window.removeEventListener("resize", updateViewport);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const nav = window.navigator;
    const platformString = (nav.platform || nav.userAgent || "").toLowerCase();
    if (platformString.includes("mac")) {
      setPlatform("mac");
    } else if (platformString.includes("win")) {
      setPlatform("windows");
    } else {
      setPlatform("other");
    }
  }, []);

  const { isLoading, error: dbError, executeQuery } = useDatabase(caseId, locale);

  useEffect(() => {
    setResults({ columns: [], values: [] });
    setError("");
    setCurrentPage(1);
  }, [caseId, locale]);

  const handleExecute = async () => {
    const trimmedSelection = selectedQuery.trim();
    const rawQueryToExecute = trimmedSelection.length > 0 ? selectedQuery : query;
    const sanitizedQuery = rawQueryToExecute.trim();

    try {
      if (!sanitizedQuery) {
        setError(t('caseStudy.queryEmpty'));
        setResults({ columns: [], values: [] });
        setCurrentPage(1);
        return;
      }

      setIsExecuting(true);
      setError("");
      setIsResultsExpanded(true);

      // Clear previous results first to avoid stale state
      setResults({ columns: [], values: [] });
      setCurrentPage(1);

      const result = await executeQuery(sanitizedQuery);

      trackSqlQuerySubmitted({
        case_id: caseId,
        is_correct: !result.error,
        query_length: sanitizedQuery.length,
      });

      if (result.error) {
        setError(translateSqlError(result.error, locale));
        setResults({ columns: [], values: [] });
        setCurrentPage(1);
      } else {
        const effectiveLimit =
          result.rowLimit && result.rowLimit > 0
            ? result.rowLimit
            : MAX_QUERY_ROWS;
        const cappedValues =
          result.values.length > effectiveLimit
            ? result.values.slice(0, effectiveLimit)
            : result.values;
        const truncated =
          Boolean(result.truncated) || result.values.length > effectiveLimit;

        // Validate that the number of columns matches the data
        const isValid = cappedValues.every(
          (row) => row.length === result.columns.length
        );
        if (!isValid) {
          setError(t('caseStudy.queryResultInvalid'));
          setResults({ columns: [], values: [] });
          setCurrentPage(1);
          return;
        }

        // Set the new results atomically
        setResults({
          columns: result.columns,
          values: cappedValues,
          truncated,
          rowLimit: effectiveLimit,
        });
        setCurrentPage(1);
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : "An error occurred";
      setError(translateSqlError(rawMsg, locale));
      setResults({ columns: [], values: [] });
      setCurrentPage(1);
    } finally {
      setIsExecuting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-8">
        <Loader2 className="w-6 h-6 text-amber-700 animate-spin" />
        <span className="ml-2 text-amber-900">{t('caseStudy.loadingDatabase')}</span>
      </div>
    );
  }

  if (dbError) {
    return (
      <div className="bg-red-100 border border-red-300 text-red-800 px-4 py-3 rounded">
        <p className="font-bold">{t('caseStudy.failedToLoadDatabase')}</p>
        <p className="text-sm">{dbError}</p>
      </div>
    );
  }

  const totalRows = results.values.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / RESULTS_PAGE_SIZE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safePage - 1) * RESULTS_PAGE_SIZE;
  const endIndex = Math.min(startIndex + RESULTS_PAGE_SIZE, totalRows);
  const visibleRows = results.values.slice(startIndex, endIndex);
  const rowLimit = results.rowLimit ?? MAX_QUERY_ROWS;

  return (
    <div className="space-y-4">
      <div className="bg-amber-900 rounded-lg overflow-hidden">
        <div className="bg-amber-800 px-4 py-2 flex justify-between items-center">
          <span className="text-amber-100 font-detective">{t('caseStudy.sqlQuery')}</span>
          <button
            onClick={handleExecute}
            disabled={isExecuting}
            title={
              hasSelection
                ? t('caseStudy.executesSelection')
                : t('caseStudy.executesAll')
            }
            className={`flex items-center px-4 py-1 rounded text-sm transition-colors ${
              isExecuting
                ? "bg-amber-800 text-amber-300 cursor-not-allowed"
                : "bg-amber-700 hover:bg-amber-600 text-amber-100"
            }`}
          >
            {isExecuting ? (
              <Loader2 className="w-4 h-4 mr-1 animate-spin" />
            ) : (
              <Play className="w-4 h-4 mr-1" />
            )}
            {isExecuting ? t('caseStudy.executing') : t('caseStudy.execute')}
            {!isMobileViewport && (
              <span className="hidden md:flex items-center ml-2 text-xs opacity-75">
                {platform === "mac" ? (
                  <>
                    <Command className="w-3 h-3 mr-1" />
                    {t('caseStudy.enter')}
                  </>
                ) : (
                  <>{t('caseStudy.ctrlEnter')}</>
                )}
              </span>
            )}
          </button>
        </div>
        <div className="bg-amber-950">
          <SQLEditor
            query={query}
            onChangeQuery={setQuery}
            onChangeSelectedQuery={setSelectedQuery}
            onExecute={handleExecute}
            placeholder={t('caseStudy.editorPlaceholder')}
            caseId={caseId}
          />
        </div>
      </div>

      {error && (
        <div className="bg-red-100 border border-red-300 text-red-800 px-4 py-3 rounded flex items-start">
          <AlertCircle className="w-5 h-5 mr-2 flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">{t('caseStudy.errorInQuery')}</p>
            <p className="text-sm">{error}</p>
          </div>
        </div>
      )}

      <div className="bg-white rounded-lg overflow-hidden shadow border border-amber-900/10">
        <button
          onClick={() => setIsResultsExpanded(!isResultsExpanded)}
          className="w-full bg-amber-100 px-4 py-2 flex items-center justify-between hover:bg-amber-200/50 transition-colors"
        >
          <span className="text-amber-900 font-detective">{t('caseStudy.results')}</span>
          {isResultsExpanded ? (
            <ChevronUp className="w-4 h-4 text-amber-700" />
          ) : (
            <ChevronDown className="w-4 h-4 text-amber-700" />
          )}
        </button>

        {isResultsExpanded && (
          <div>
            {results.truncated && (
              <div
                role="status"
                className="bg-amber-50 border-b border-amber-300 text-amber-900 px-4 py-2.5 text-sm flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-amber-700 flex-shrink-0 mt-0.5" />
                <span>
                  {t("caseStudy.resultsTruncated", { limit: rowLimit })}
                </span>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="min-w-full">
                <thead className="bg-amber-50">
                  <tr>
                    {results.columns.map((column, index) => (
                      <th
                        key={`${column}-${index}`}
                        className="px-6 py-3 text-left text-xs font-detective text-amber-900 tracking-wider"
                      >
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-amber-200">
                  {visibleRows.map((row, i) => (
                    <tr key={startIndex + i}>
                      {row.map((value: any, j) => (
                        <td
                          key={j}
                          className="px-6 py-4 whitespace-nowrap text-sm text-amber-900"
                        >
                          {value === null ? (
                            <span className="text-amber-400 italic">NULL</span>
                          ) : (
                            value
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {results.values.length === 0 && (
                    <tr>
                      <td
                        colSpan={Math.max(1, results.columns.length)}
                        className="px-6 py-4 whitespace-nowrap text-sm text-amber-900 italic"
                      >
                        {t('caseStudy.noResults')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {totalRows > RESULTS_PAGE_SIZE && (
              <div className="bg-amber-50 border-t border-amber-200 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-sm text-amber-900">
                <span>
                  {results.truncated
                    ? t("caseStudy.showingRowsTruncated", {
                        start: startIndex + 1,
                        end: endIndex,
                        total: totalRows,
                      })
                    : t("caseStudy.showingRows", {
                        start: startIndex + 1,
                        end: endIndex,
                        total: totalRows,
                      })}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={safePage <= 1}
                    className="px-3 py-1 rounded border border-amber-300 bg-white hover:bg-amber-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    {t("caseStudy.previousPage")}
                  </button>
                  <span className="text-xs font-medium">
                    {t("caseStudy.pageOf", {
                      page: safePage,
                      totalPages,
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentPage((p) => Math.min(totalPages, p + 1))
                    }
                    disabled={safePage >= totalPages}
                    className="px-3 py-1 rounded border border-amber-300 bg-white hover:bg-amber-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    {t("caseStudy.nextPage")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
