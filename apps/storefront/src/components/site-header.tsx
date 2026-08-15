import Link from "next/link";
import { ShoppingCartIcon } from "lucide-react";
import { Button, ThemeToggle } from "@platform/ui";
import { LocaleSwitch } from "@/components/locale-switch";
import type { Locale } from "@/lib/i18n";
import type { Dictionary } from "@/messages/en";

/** The storefront's single shared header — brand link, cart link, theme toggle, language switch. */
export function SiteHeader({ t, locale }: { readonly t: Dictionary; readonly locale: Locale }) {
  return (
    <header className="flex items-center justify-between">
      <Link href="/" className="text-sm font-medium">
        {t.brand}
      </Link>
      <div className="flex items-center gap-1">
        <Button asChild variant="ghost" size="icon" aria-label={t.nav.cart}>
          <Link href="/cart">
            <ShoppingCartIcon aria-hidden="true" className="size-4" />
          </Link>
        </Button>
        <LocaleSwitch locale={locale} label={t.language.switch} />
        <ThemeToggle />
      </div>
    </header>
  );
}
