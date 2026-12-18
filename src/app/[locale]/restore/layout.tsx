import type { Metadata } from "next";
import { getTranslations, getLocale } from "next-intl/server";
import { localePath } from "@/lib/seo";

// /restore is a utility form for buyers, with nothing for a search result.
// The page is a client component and cannot export metadata, so without this
// layout it inherited the home page's title, canonical and hreflang and stayed
// indexable. Same approach as checkout/success/layout.tsx.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("restore");
  const locale = await getLocale();

  return {
    title: t("title"),
    description: t("intro"),
    alternates: { canonical: localePath("/restore", locale) },
    robots: { index: false, follow: false },
  };
}

export default function RestoreLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
