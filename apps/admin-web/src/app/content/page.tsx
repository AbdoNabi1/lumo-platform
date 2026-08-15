import type { ReactNode } from "react";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { AlertTriangleIcon, FileTextIcon, LockIcon } from "lucide-react";
import {
  Badge,
  Card,
  CardContent,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@platform/ui";
import { AppShell, type CurrentUser } from "@/components/app-shell";
import { ContentPagination } from "@/components/content/content-pagination";
import { fetchContentBlocksPage } from "@/lib/api/content";
import { DEFAULT_LOCALE, dictionaryFor, isLocale, LOCALE_COOKIE } from "@/lib/i18n";
import type { Dictionary } from "@/messages/en";

/** No authenticated session in admin-web yet — see `app/page.tsx`'s identical placeholder. */
const CURRENT_USER: CurrentUser = {
  name: "Abdullah Nabil",
  role: "Owner",
  initials: "AN",
};

const PAGE_SIZE = 20;

const STATUS_VARIANT: Readonly<Record<string, "neutral" | "warning" | "success" | "outline">> = {
  draft: "neutral",
  scheduled: "warning",
  published: "success",
  archived: "outline",
};

interface ContentPageProps {
  readonly searchParams: Promise<{ readonly after?: string }>;
}

/**
 * The Content screen (Phase A.30), backed by `GET /content-blocks` (Content had create/edit
 * mutations wired but no read route at all before this). List-only for now — an edit UI for
 * `updateBody` is real backend capability but a larger follow-up, out of this pass's scope.
 */
export default async function ContentPage({ searchParams }: ContentPageProps) {
  const stored = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(stored) ? stored : DEFAULT_LOCALE;
  const t = dictionaryFor(locale);
  const params = await searchParams;

  return (
    <AppShell t={t} locale={locale} activeNavId="content" user={CURRENT_USER}>
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6">
        <header>
          <h1 className="text-4xl font-semibold tracking-tight">{t.contentPage.title}</h1>
          <p className="text-md text-muted-foreground mt-1">{t.contentPage.subtitle}</p>
        </header>

        <Suspense key={params.after ?? ""} fallback={<ContentTableSkeleton />}>
          <ContentResults first={PAGE_SIZE} after={params.after} t={t} />
        </Suspense>
      </div>
    </AppShell>
  );
}

async function ContentResults({
  first,
  after,
  t,
}: {
  readonly first: number;
  readonly after: string | undefined;
  readonly t: Dictionary;
}) {
  const result = await fetchContentBlocksPage({ first, after });

  if (result.outcome === "unauthorized") {
    return (
      <StatePanel
        icon={<LockIcon aria-hidden="true" className="size-5" />}
        message={t.contentPage.unauthorized}
      />
    );
  }
  if (result.outcome === "error") {
    return (
      <StatePanel
        icon={<AlertTriangleIcon aria-hidden="true" className="size-5" />}
        message={t.contentPage.error}
      />
    );
  }
  if (result.items.length === 0) {
    return (
      <StatePanel
        icon={<FileTextIcon aria-hidden="true" className="size-5" />}
        message={t.contentPage.empty}
      />
    );
  }

  return (
    <Card>
      <CardContent className="p-0 sm:p-0">
        <Table aria-label={t.contentPage.title}>
          <TableHeader>
            <TableRow>
              <TableHead>{t.contentPage.columns.name}</TableHead>
              <TableHead>{t.contentPage.columns.type}</TableHead>
              <TableHead>{t.contentPage.columns.status}</TableHead>
              <TableHead>{t.contentPage.columns.locale}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.items.map((block) => (
              <TableRow key={block.id}>
                <TableCell className="font-medium">{block.name}</TableCell>
                <TableCell className="text-muted-foreground">{block.blockType}</TableCell>
                <TableCell>
                  <Badge variant={STATUS_VARIANT[block.status] ?? "neutral"}>
                    {(t.contentStatus as Record<string, string>)[block.status] ?? block.status}
                  </Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {block.locale ?? t.contentPage.noLocale}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
      <div className="border-border flex items-center justify-end gap-2 border-t px-4 py-3 sm:px-5">
        <ContentPagination
          hasNextPage={result.pageInfo.hasNextPage}
          endCursor={result.pageInfo.endCursor}
          t={t}
        />
      </div>
    </Card>
  );
}

function StatePanel({ icon, message }: { readonly icon: ReactNode; readonly message: string }) {
  return (
    <Card>
      <CardContent className="text-muted-foreground flex flex-col items-center gap-2 px-4 py-16 text-center text-base sm:px-5">
        {icon}
        <p role="note">{message}</p>
      </CardContent>
    </Card>
  );
}

function ContentTableSkeleton() {
  return (
    <Card aria-busy="true">
      <CardContent className="p-0 sm:p-0">
        <div className="flex flex-col">
          {Array.from({ length: 6 }, (_, index) => (
            <div
              key={index}
              className="border-border flex items-center gap-4 border-t px-4 py-3 first:border-t-0 sm:px-5"
            >
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-5 w-16 rounded-full" />
              <Skeleton className="h-4 w-16" />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
