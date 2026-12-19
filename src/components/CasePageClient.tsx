"use client";

import { Link, useRouter } from "@/i18n/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, FileText, Lock, Target } from "lucide-react";
import { CaseSolver } from "./CaseSolver";
import { PaywallModal } from "./PaywallModal";
import { supabase } from "@/lib/supabase";
import { isCaseFree, getUserHasLicense } from "@/lib/license";
import { track } from "@vercel/analytics/react";
import { trackCaseStarted } from "@/lib/posthog-events";
import { useTranslations } from "next-intl";
import type { Case } from "@/types";

interface CasePageClientProps {
  caseData: Case;
}

function CasePreviewShell({
  caseData,
  backLabel,
  objectivesLabel,
  children,
}: {
  caseData: Case;
  backLabel: string;
  objectivesLabel: string;
  children: ReactNode;
}) {
  const caseNumber = caseData.id.split("-")[1] ?? caseData.id;

  return (
    <div className="min-h-screen bg-amber-50/50 px-4 py-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between gap-4">
          <Link
            href="/cases"
            className="inline-flex items-center text-sm font-detective text-amber-900 hover:text-amber-700 transition-colors"
          >
            <ArrowLeft className="mr-2 h-4 w-4" />
            {backLabel}
          </Link>
          <span className="font-mono text-sm text-amber-800">
            Case #{caseNumber} · {caseData.xpReward} XP
          </span>
        </div>

        <article className="space-y-6">
          <div className="rounded-xl border border-amber-900/15 bg-amber-100/50 p-6">
            <h1 className="mb-4 flex items-center font-detective text-2xl text-amber-900 sm:text-3xl">
              <FileText className="mr-3 h-6 w-6 shrink-0" />
              <span>
                Case #{caseNumber}: {caseData.title}
              </span>
            </h1>
            <p className="leading-relaxed text-amber-900/90">{caseData.brief}</p>
          </div>

          {caseData.objectives.length > 0 && (
            <section className="rounded-xl border border-amber-900/15 bg-amber-100/50 p-6">
              <h2 className="mb-3 flex items-center font-detective text-xl text-amber-900">
                <Target className="mr-2 h-5 w-5 shrink-0" />
                {objectivesLabel}
              </h2>
              <ol className="space-y-2 text-amber-900/90">
                {caseData.objectives.map((objective, index) => (
                  <li key={index} className="flex items-start">
                    <span className="mr-2 font-mono">{index + 1}.</span>
                    <span>{objective}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </article>

        {children}
      </div>
    </div>
  );
}

export function CasePageClient({ caseData }: CasePageClientProps) {
  const router = useRouter();
  const t = useTranslations("license");
  const tCaseStudy = useTranslations("caseStudy");
  const [userInfo, setUserInfo] = useState<any>(null);
  const [loading, setLoading] = useState(!isCaseFree(caseData));
  const [showPaywall, setShowPaywall] = useState(false);
  const [credentialError, setCredentialError] = useState(false);
  const [checkAttempt, setCheckAttempt] = useState(0);
  const [caseStartTime] = useState(() => Date.now());

  const hasLicense = getUserHasLicense(userInfo);
  const needsLicense = !isCaseFree(caseData);

  useEffect(() => {
    track("case_view", {
      case_slug: caseData.id,
      title: caseData.title,
      difficulty: caseData.difficulty,
      category: caseData.category,
      xp_reward: caseData.xpReward,
    });
    trackCaseStarted({
      case_id: caseData.id,
      case_name: caseData.title,
      difficulty: caseData.difficulty,
    });
  }, [caseData]);

  useEffect(() => {
    if (!needsLicense || !supabase) {
      setLoading(false);
      return;
    }
    const client = supabase;
    let generation = 0;
    let activeUserId: string | null = null;
    let work: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let deadline: ReturnType<typeof setTimeout>;
    const fail = () => {
      clearTimeout(deadline);
      generation++;
      controller?.abort();
      setUserInfo(null);
      setCredentialError(true);
      setLoading(false);
    };
    setLoading(true);
    setCredentialError(false);
    // Also covers an initial auth event that never arrives.
    deadline = setTimeout(fail, 10_000);
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      const revision = ++generation;
      clearTimeout(work);
      clearTimeout(deadline);
      controller?.abort();
      const currentUser = session?.user ?? null;
      const sameUser = currentUser?.id === activeUserId;
      activeUserId = currentUser?.id ?? null;
      if (!sameUser) setUserInfo(null);
      setCredentialError(false);
      if (!currentUser) {
        setLoading(false);
        return;
      }
      // Keep an open investigation mounted during same-user tab refocus.
      if (!sameUser) setLoading(true);
      controller = new AbortController();
      const signal = controller.signal;
      deadline = setTimeout(fail, 10_000);
      // Auth callbacks must return before a query asks the SDK for a session.
      work = setTimeout(() => {
        void (async () => {
          try {
            const { data, error } = await client.from("user_info")
              .select("*").eq("id", currentUser.id).abortSignal(signal).single();
            if (revision !== generation) return;
            if (error) throw error;
            setUserInfo(data);
            setLoading(false);
          } catch {
            if (revision === generation) fail();
          } finally {
            if (revision === generation) clearTimeout(deadline);
          }
        })();
      }, 0);
    });
    return () => {
      generation++;
      clearTimeout(work);
      clearTimeout(deadline);
      controller?.abort();
      subscription.unsubscribe();
    };
  }, [needsLicense, checkAttempt]);

  if (credentialError) {
    return (
      <CasePreviewShell
        caseData={caseData}
        backLabel={t('backToCaseFiles')}
        objectivesLabel={tCaseStudy('objectives')}
      >
        <div
          role="alert"
          className="paper-texture rounded-xl border border-amber-900/20 p-6 text-center shadow-lg space-y-4 text-amber-900"
        >
          <p>{t('credentialError')}</p>
          <button
            onClick={() => setCheckAttempt(value => value + 1)}
            className="rounded-lg bg-amber-800 px-6 py-3 text-amber-50 font-detective hover:bg-amber-700 transition-colors"
          >
            {t('retryCheck')}
          </button>
        </div>
      </CasePreviewShell>
    );
  }

  // Show public case brief immediately during SSR and while checking license
  if (loading) {
    return (
      <CasePreviewShell
        caseData={caseData}
        backLabel={t('backToCaseFiles')}
        objectivesLabel={tCaseStudy('objectives')}
      >
        <div className="paper-texture rounded-xl border border-amber-900/20 p-6 text-center shadow-lg">
          <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-amber-300 border-t-amber-700"></div>
          <p className="font-detective text-amber-800">
            {t('checkingCredentials')}
          </p>
        </div>
      </CasePreviewShell>
    );
  }

  // If case requires license and user doesn't have one, show public brief above unlock card
  if (needsLicense && !hasLicense) {
    return (
      <CasePreviewShell
        caseData={caseData}
        backLabel={t('backToCaseFiles')}
        objectivesLabel={tCaseStudy('objectives')}
      >
        <div className="paper-texture rounded-xl border border-amber-900/20 p-8 text-center shadow-xl">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-amber-900/10 text-amber-900">
            <Lock className="h-5 w-5" />
          </div>
          <h2 className="mb-3 font-detective text-2xl text-amber-900">
            {t('caseClassified')}
          </h2>
          <p className="mx-auto mb-6 max-w-md text-sm text-amber-800/80">
            {t('caseClassifiedDesc')}
          </p>
          <div className="mx-auto flex max-w-xs flex-col gap-3">
            <button
              onClick={() => setShowPaywall(true)}
              className="rounded-lg border-2 border-amber-900/50 bg-amber-800 px-6 py-3 font-detective text-amber-50 shadow-lg transition-colors hover:bg-amber-700"
            >
              {t('getLicense')}
            </button>
            <Link
              href="/cases"
              className="py-2 text-sm font-detective text-amber-700/70 transition-colors hover:text-amber-800"
            >
              {t('backToCaseFiles')}
            </Link>
          </div>
        </div>
        <PaywallModal
          isOpen={showPaywall}
          onClose={() => setShowPaywall(false)}
          caseId={caseData.id}
          triggerLocation="case_page"
        />
      </CasePreviewShell>
    );
  }

  return (
    <CaseSolver
      caseData={caseData}
      onBack={() => router.push("/cases")}
      onSolve={() => router.refresh()}
      caseStartTime={caseStartTime}
    />
  );
}
