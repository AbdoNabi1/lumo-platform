import {
  BarChart3Icon,
  BlocksIcon,
  FileTextIcon,
  LayoutDashboardIcon,
  MegaphoneIcon,
  PackageIcon,
  PercentIcon,
  SettingsIcon,
  ShoppingBagIcon,
  SmartphoneIcon,
  StoreIcon,
  TagIcon,
  UsersIcon,
  WorkflowIcon,
  type LucideIcon,
} from "lucide-react";
import type { Dictionary } from "@/messages/en";

/**
 * The admin navigation, defined once and consumed by both the desktop sidebar and the
 * mobile drawer — the two must never drift apart.
 */

export interface NavItem {
  readonly id: string;
  readonly label: (t: Dictionary) => string;
  readonly href: string;
  readonly Icon: LucideIcon;
  /** Count shown as a badge next to the label. */
  readonly badge?: number;
  /** Sales channels open the customer-facing surface, outside the admin app. */
  readonly external?: boolean;
}

export const PRIMARY_NAV: readonly NavItem[] = [
  { id: "dashboard", label: (t) => t.nav.dashboard, href: "/", Icon: LayoutDashboardIcon },
  { id: "orders", label: (t) => t.nav.orders, href: "/orders", Icon: ShoppingBagIcon, badge: 32 },
  { id: "products", label: (t) => t.nav.products, href: "/products", Icon: PackageIcon },
  { id: "customers", label: (t) => t.nav.customers, href: "/customers", Icon: UsersIcon },
  { id: "analytics", label: (t) => t.nav.analytics, href: "/analytics", Icon: BarChart3Icon },
  { id: "marketing", label: (t) => t.nav.marketing, href: "/marketing", Icon: MegaphoneIcon },
  { id: "discounts", label: (t) => t.nav.discounts, href: "/discounts", Icon: PercentIcon },
  { id: "content", label: (t) => t.nav.content, href: "/content", Icon: FileTextIcon },
  { id: "automations", label: (t) => t.nav.automations, href: "/automations", Icon: WorkflowIcon },
  {
    id: "integrations",
    label: (t) => t.nav.integrations,
    href: "/integrations",
    Icon: BlocksIcon,
  },
  { id: "settings", label: (t) => t.nav.settings, href: "/settings", Icon: SettingsIcon },
];

export const SALES_CHANNEL_NAV: readonly NavItem[] = [
  {
    id: "storefront",
    label: (t) => t.nav.storefront,
    href: "/channels/storefront",
    Icon: StoreIcon,
    external: true,
  },
  {
    id: "pos",
    label: (t) => t.nav.pos,
    href: "/channels/pos",
    Icon: TagIcon,
    external: true,
  },
  {
    id: "mobile-app",
    label: (t) => t.nav.mobileApp,
    href: "/channels/mobile-app",
    Icon: SmartphoneIcon,
    external: true,
  },
];
