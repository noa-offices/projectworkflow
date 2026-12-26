"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { LucideIcon } from "lucide-react";
import type { AppRole } from "@/lib/supabase/types";
import { canViewInventory } from "@/lib/inventory/access";
import { CONNECT_GUIDE_PATH, canSeeConnectGuide } from "@/lib/mcp/connect-guide";
import { ResolvedAvatar } from "@/components/ui/resolved-avatar";
import { ReadCacheSignOut } from "@/components/local-read-cache/sign-out";
import { isMyCollectionActive } from "@/lib/products/saved-setups/collection-view";
import { PENDING_SHARES_EVENT } from "@/lib/products/saved-setups/shares";
import { pendingShareCountAction } from "@/lib/products/saved-setups/shares-actions";
import { INVENTORY_NOTIFICATIONS_PATH, INVENTORY_PROFILE_PATH, isInventoryPath, profileHref } from "@/lib/inventory/profile";
import {
  Archive,
  BarChart3,
  BadgeCheck,
  BadgeDollarSign,
  Bell,
  Bookmark,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  DollarSign,
  Database,
  FileText,
  FolderKanban,
  GalleryThumbnails,
  HardHat,
  Layers,
  LayoutDashboard,
  Menu,
  Package,
  Plug,
  Settings,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  Tag,
  TrendingUp,
  Truck,
  User,
  Users,
  Users2,
  X,
} from "lucide-react";

type SidebarItem = {
  active?: boolean;
  /** Small red count (for example waiting shares). Nothing is shown for 0 or undefined. */
  badge?: number;
  children?: SidebarItem[];
  disabled?: boolean;
  hidden?: boolean;
  href?: string;
  icon: LucideIcon;
  label: string;
  suffix?: string;
};

type SidebarSection = {
  hiddenSection?: boolean;
  iconColors?: { bg: string; icon: string };
  items: SidebarItem[];
  title: string;
};

function isDashboardActive(pathname: string) {
  return pathname === "/" || pathname === "/dashboard";
}

function isProjectsActive(pathname: string) {
  return pathname === "/clients" || pathname.startsWith("/clients/") || pathname === "/projects/orders" || pathname.startsWith("/projects/orders/");
}

function isCompletedProjectsActive(pathname: string) {
  return pathname === "/projects/completed" || pathname.startsWith("/projects/completed/");
}

function isQuotationsActive(pathname: string) {
  return pathname === "/sales/quotations" || pathname.startsWith("/sales/quotations/") || pathname === "/quotations" || pathname.startsWith("/quotations/");
}

function isSalesApprovalsActive(pathname: string) {
  return pathname === "/sales/approvals" || pathname.startsWith("/sales/approvals/");
}

function isClientsActive(pathname: string) {
  return pathname === "/sales/clients" || pathname.startsWith("/sales/clients/");
}

function isNotificationsActive(pathname: string) {
  return pathname === "/notifications" || pathname.startsWith("/notifications/");
}

function isSettingsActive(pathname: string) {
  return pathname === "/settings" || pathname.startsWith("/settings/") || isHrActive(pathname);
}

function isHrActive(pathname: string) {
  return pathname === "/hr" || pathname.startsWith("/hr/");
}

function isRouteActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function isProcurementRfqActive(pathname: string) {
  return pathname.includes("/procurement-rfq");
}

function isPurchaseOrderActive(pathname: string) {
  return pathname.includes("/purchase-order");
}

function isOrderConfirmationActive(pathname: string) {
  return pathname.includes("/order-confirmation");
}

function isProductLibraryActive(pathname: string, priceStatus: string | null, manage: string | null) {
  return (
    (pathname === "/products" || pathname === "/products/templates") &&
    priceStatus !== "due" &&
    manage !== "1"
  );
}

function isProductManagementActive(pathname: string, manage: string | null) {
  return pathname === "/products/manage" || pathname === "/products/management" || (pathname === "/products/templates" && manage === "1");
}

function isPriceUpdatesActive(pathname: string, priceStatus: string | null) {
  return pathname === "/products/price-updates" || ((pathname === "/products" || pathname === "/products/templates") && priceStatus === "due");
}

function isSalesReportActive(pathname: string) {
  return pathname === "/insights/sales-report" || pathname.startsWith("/insights/sales-report");
}

function isCommissionsActive(pathname: string) {
  return pathname === "/commissions" || pathname.startsWith("/commissions/");
}

function sidebarRoleLabel(role: AppRole): string {
  switch (role) {
    case "system_owner": return "System Owner";
    case "admin_manager": return "Admin Manager";
    case "sales_designer": return "Sales Manager";
    case "sales_coordinator": return "Sales Coordinator";
    case "procurement_manager": return "Procurement";
    case "viewer": return "Viewer";
    case "warehouse_staff": return "Warehouse Staff";
    default: return role;
  }
}

function NavRow({
  iconColors,
  indent = false,
  item,
}: {
  iconColors?: { bg: string; icon: string };
  indent?: boolean;
  item: SidebarItem;
}) {
  if (item.hidden) return null;
  const Icon = item.icon;
  const className = [
    "flex items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium transition",
    indent ? "ml-3" : "",
    item.active ? "bg-emerald-50 text-emerald-900" : "text-zinc-700 hover:bg-zinc-100 hover:text-emerald-900",
    item.disabled ? "cursor-not-allowed opacity-60 hover:bg-transparent hover:text-zinc-700" : "",
  ].join(" ");

  const iconEl = iconColors ? (
    <span
      className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[7px] ${iconColors.bg}`}
    >
      <Icon className={`h-3.5 w-3.5 ${iconColors.icon}`} aria-hidden="true" />
    </span>
  ) : (
    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
  );

  const content = (
    <>
      {iconEl}
      <span className="flex-1">{item.label}</span>
      {item.suffix ? (
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
          {item.suffix}
        </span>
      ) : null}
      {item.badge && item.badge > 0 ? (
        <span aria-label={`${item.badge} waiting`} className="flex min-w-[1.1rem] items-center justify-center rounded-full bg-red-500 px-1 py-px text-[10px] font-bold leading-none text-white">
          {item.badge > 9 ? "9+" : item.badge}
        </span>
      ) : null}
    </>
  );

  if (!item.href || item.disabled) {
    return (
      <div className={className} aria-disabled="true">
        {content}
      </div>
    );
  }

  return (
    <Link href={item.href} aria-current={item.active ? "page" : undefined} className={className}>
      {content}
    </Link>
  );
}

export function ErpSidebar({
  role,
  isCompletedProject,
  userDisplayName,
  userAvatarUrl,
  userRole,
}: {
  role: AppRole | null;
  isCompletedProject?: boolean;
  userDisplayName?: string;
  userAvatarUrl?: string | null;
  userRole?: AppRole | null;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const priceStatus = searchParams.get("priceStatus");
  const manage = searchParams.get("manage");

  // Waiting shares for the My Collection entry: one light count per navigation. A failure or 0 shows no badge and never an error.
  const [pendingShares, setPendingShares] = useState(0);
  useEffect(() => {
    if (role === "warehouse_staff") return;
    let cancelled = false;
    pendingShareCountAction()
      .then((result) => { if (!cancelled) setPendingShares(result.ok ? result.count : 0); })
      .catch(() => { if (!cancelled) setPendingShares(0); });
    const onChange = (event: Event) => {
      const count = Number((event as CustomEvent<number>).detail);
      if (Number.isFinite(count)) setPendingShares(Math.max(0, Math.trunc(count)));
    };
    window.addEventListener(PENDING_SHARES_EVENT, onChange);
    return () => {
      cancelled = true;
      window.removeEventListener(PENDING_SHARES_EVENT, onChange);
    };
  }, [pathname, role]);

  const sections: SidebarSection[] = useMemo(
    () => {
      if (role === "warehouse_staff") {
        return [{
          title: "Workspace",
          iconColors: { bg: "bg-emerald-100", icon: "text-emerald-700" },
          items: [
            { label: "Inventory", href: "/inventory", icon: Package, active: isInventoryPath(pathname) && pathname !== INVENTORY_PROFILE_PATH && pathname !== INVENTORY_NOTIFICATIONS_PATH },
            { label: "My profile", href: INVENTORY_PROFILE_PATH, icon: User, active: pathname === INVENTORY_PROFILE_PATH },
            { label: "Notifications", href: INVENTORY_NOTIFICATIONS_PATH, icon: Bell, active: pathname === INVENTORY_NOTIFICATIONS_PATH },
          ],
        }];
      }
      const canProcure = role === "system_owner" || role === "admin_manager" || role === "procurement_manager";
      const canManageProducts =
        role === "system_owner" ||
        role === "admin_manager" ||
        role === "procurement_manager" ||
        role === "sales_designer" ||
        role === "sales_coordinator" ||
        role === "designer";
      // The gallery's own viewers (the database function product_gallery_can_view lists the same roles); the page checks again on the server.
      const canViewGallery =
        role === "system_owner" ||
        role === "admin_manager" ||
        role === "procurement_manager" ||
        role === "sales_designer" ||
        role === "sales_coordinator" ||
        role === "designer";
      const canManageMaterials =
        role === "system_owner" ||
        role === "admin_manager" ||
        role === "procurement_manager" ||
        role === "sales_designer" ||
        role === "sales_coordinator" ||
        role === "designer";
      const canManagePriceUpdates =
        role === "system_owner" ||
        role === "admin_manager" ||
        role === "procurement_manager" ||
        role === "designer";
      const canViewCommissions =
        role === "system_owner" || role === "admin_manager" || role === "sales_designer";
      const canViewCommissionSettings =
        role === "system_owner" || role === "admin_manager";
      const canManagePeople = role === "system_owner" || role === "admin_manager";
      const isSystemOwner = role === "system_owner";
      return [
      {
        title: "Workspace",
        iconColors: { bg: "bg-indigo-100", icon: "text-indigo-600" },
        items: [
          { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, active: isDashboardActive(pathname) },
          { label: "Notifications", href: "/notifications", icon: Bell, active: isNotificationsActive(pathname) },
          ...(canViewInventory(role) ? [{ label: "Inventory", href: "/inventory", icon: Package, active: pathname === "/inventory" || pathname.startsWith("/inventory/") }] : []),
        ],
      },
      {
        title: "Sales",
        iconColors: { bg: "bg-teal-100", icon: "text-teal-700" },
        items: [
          { label: "Quotations", href: "/sales/quotations", icon: FileText, active: isQuotationsActive(pathname) },
          { label: "Approved Quotations", href: "/sales/approvals", icon: BadgeCheck, active: isSalesApprovalsActive(pathname) },
          { label: "Clients", href: "/sales/clients", icon: Building2, active: isClientsActive(pathname) },
        ],
      },
      {
        title: "Projects",
        iconColors: { bg: "bg-emerald-100", icon: "text-emerald-700" },
        items: [
          { label: "Active Projects", href: "/projects/orders", icon: FolderKanban, active: isProjectsActive(pathname) && !isCompletedProject },
          { label: "Completed Projects", href: "/projects/completed", icon: CheckCircle2, active: isCompletedProjectsActive(pathname) || (isProjectsActive(pathname) && !!isCompletedProject) },
          { label: "Delivery & Installation", icon: Truck, disabled: true, suffix: "Coming soon", hidden: true },
          { label: "Project Archive", icon: Archive, disabled: true, suffix: "Coming soon", hidden: true },
        ],
      },
      {
        title: "Procurement",
        hiddenSection: !canProcure,
        iconColors: { bg: "bg-blue-100", icon: "text-blue-600" },
        items: [
          {
            label: "Procurement Hub",
            icon: ShoppingCart,
            href: "/procurement/orders",
            active: pathname === "/procurement/orders" || pathname.startsWith("/procurement/orders/"),
            hidden: !canProcure,
          },
          {
            label: "Completed Procurement",
            icon: CheckCircle2,
            href: "/procurement/completed",
            active:
              pathname === "/procurement/completed" ||
              pathname.startsWith("/procurement/completed/"),
            hidden: !canProcure,
          },
        ],
      },
      {
        title: "Products",
        iconColors: { bg: "bg-amber-100", icon: "text-amber-700" },
        items: [
          // Private, owner-only saved setups: visible to every signed-in user of this sidebar (not gated by canManageProducts).
          { label: "My Collection", href: "/products/my-collection", icon: Bookmark, active: isMyCollectionActive(pathname), badge: pendingShares },
          // Configured products the company has quoted: shown to every role that can view the gallery (not tied to canManageProducts).
          { label: "Product Gallery", href: "/products/gallery", icon: GalleryThumbnails, active: pathname === "/products/gallery" || pathname.startsWith("/products/gallery/"), hidden: !canViewGallery },
          { label: "Product Library", href: "/products", icon: Package, active: isProductLibraryActive(pathname, priceStatus, manage), hidden: !canManageProducts },
          { label: "Product Management", href: "/products/manage", icon: SlidersHorizontal, active: isProductManagementActive(pathname, manage), hidden: !canManageProducts },
          { label: "Brands", href: "/products/brands", icon: Tag, active: pathname === "/products/brands", hidden: !canManageProducts },
          { label: "Material Library", href: "/products/materials", icon: Layers, active: pathname === "/products/materials", hidden: !canManageMaterials },
          { label: "Price Updates", href: "/products/price-updates", icon: DollarSign, active: isPriceUpdatesActive(pathname, priceStatus), hidden: !canManagePriceUpdates },
        ],
      },
      {
        title: "Insights",
        iconColors: { bg: "bg-violet-100", icon: "text-violet-600" },
        items: [
          { label: "Sales Report", href: "/insights/sales-report", icon: BarChart3, active: isSalesReportActive(pathname) },
          {
            label: role === "sales_designer" ? "My Commission" : "Commissions",
            href: "/commissions",
            icon: BadgeDollarSign,
            active: isCommissionsActive(pathname),
            hidden: !canViewCommissions,
          },
        ],
      },
      {
        title: "System",
        iconColors: { bg: "bg-zinc-100", icon: "text-zinc-500" },
        items: [
          {
            label: "Settings",
            href: "/settings",
            icon: Settings,
            active: isSettingsActive(pathname),
            hidden: role === "viewer",
            children: [
              { label: "Company Profile", href: "/settings/company", icon: Building2, active: isRouteActive(pathname, "/settings/company") },
              { label: "Document Defaults", href: "/settings/documents", icon: FileText, active: isRouteActive(pathname, "/settings/documents") },
              { label: "My Profile", href: "/settings/profile", icon: User, active: isRouteActive(pathname, "/settings/profile") },
              { label: "ProjectWorkflow Activity", href: "/settings/activity", icon: BarChart3, active: isRouteActive(pathname, "/settings/activity"), hidden: !isSystemOwner },
              { label: "Database & Storage Health", href: "/settings/system-health", icon: Database, active: isRouteActive(pathname, "/settings/system-health"), hidden: !isSystemOwner },
              { label: "User Management", href: "/settings/users", icon: Users, active: isRouteActive(pathname, "/settings/users"), hidden: !isSystemOwner },
              { label: "HR Management", href: "/hr", icon: Users2, active: isHrActive(pathname), hidden: !canManagePeople },
              { label: "Worker Directory", href: "/settings/workers", icon: HardHat, active: isRouteActive(pathname, "/settings/workers"), hidden: !canManagePeople },
              { label: "Connect AI assistant", href: CONNECT_GUIDE_PATH, icon: Plug, active: isRouteActive(pathname, CONNECT_GUIDE_PATH), hidden: !canSeeConnectGuide(role) },
              { label: "Role Guide", href: "/settings/roles", icon: ShieldCheck, active: isRouteActive(pathname, "/settings/roles"), hidden: !isSystemOwner },
              { label: "Commission Settings", href: "/settings/commissions", icon: BadgeDollarSign, active: isRouteActive(pathname, "/settings/commissions"), hidden: !canViewCommissionSettings },
            ],
          },
        ],
      },
      ];
    },
    [manage, pathname, pendingShares, priceStatus, role],
  );
  const activeSectionTitle = sections.find((section) => section.items.some((item) => item.active))?.title;
  const [expandedSections, setExpandedSections] = useState<Set<string>>(() => new Set(["Workspace"]));
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileOpen]);

  function isSectionExpanded(title: string) {
    return title === activeSectionTitle || expandedSections.has(title);
  }

  function toggleSection(title: string) {
    setExpandedSections((current) => {
      const next = new Set(current);
      if (next.has(title)) {
        next.delete(title);
      } else {
        next.add(title);
      }
      return next;
    });
  }

  return (
    <>
      <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b border-zinc-200 bg-white px-3 lg:hidden">
        <button
          type="button"
          aria-controls="erp-navigation"
          aria-expanded={mobileOpen}
          aria-label="Open navigation"
          onClick={() => setMobileOpen(true)}
          className="rounded-md border border-zinc-200 bg-white inline-flex h-11 w-11 items-center justify-center text-zinc-700"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
        <Link href={role === "warehouse_staff" ? "/inventory" : "/dashboard"} className="flex min-w-0 items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-emerald-900 text-xs font-bold text-white">
            PW
          </span>
          <span className="hidden truncate text-sm font-semibold text-zinc-950 sm:block">
            ProjectWorkflow
          </span>
        </Link>
        <div className="ml-auto flex items-center gap-1.5">
          <Link href={profileHref(pathname)} aria-label="My profile" className="inline-flex h-11 w-11 items-center justify-center rounded-full">
            <ResolvedAvatar
              path={userAvatarUrl ?? null}
              alt={userDisplayName ?? "Profile"}
              className="h-8 w-8 rounded-full object-cover"
              fallback={
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100">
                  <User className="h-4 w-4 text-zinc-500" aria-hidden="true" />
                </span>
              }
            />
          </Link>
        </div>
      </header>

      {mobileOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-40 bg-zinc-950/40 lg:hidden"
        />
      ) : null}

      <aside
        id="erp-navigation"
        onClickCapture={(event) => {
          if (event.target instanceof Element && event.target.closest("a")) setMobileOpen(false);
        }}
        className={`fixed inset-y-0 left-0 z-50 flex w-[min(20rem,calc(100vw-3rem))] flex-col border-r border-zinc-200 bg-white shadow-xl transition-transform duration-200 lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:w-auto lg:translate-x-0 lg:border-b-0 lg:shadow-none ${mobileOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
      <div className="flex items-center gap-3 border-b border-zinc-200 px-5 py-5">
        <span className="flex h-10 w-10 items-center justify-center rounded-md bg-emerald-900 text-sm font-bold text-white">
          PW
        </span>
        <div>
          <p className="text-sm font-semibold text-zinc-950">ProjectWorkflow</p>
          <p className="text-xs text-zinc-500">ERP Command Center</p>
        </div>
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
          className="ml-auto rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 lg:hidden"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto grid content-start gap-6 px-3 py-5">
        {sections.map((section) => {
          if (section.hiddenSection) return null;
          return (
          <nav key={section.title} className="grid gap-1" aria-label={section.title}>
            <button
              type="button"
              aria-expanded={isSectionExpanded(section.title)}
              onClick={() => toggleSection(section.title)}
              className={[
                "flex w-full items-center gap-2 rounded-md px-3 py-1 text-left text-[10px] font-semibold uppercase tracking-[0.2em] transition",
                section.title === activeSectionTitle ? "text-emerald-900" : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-700",
              ].join(" ")}
            >
              {isSectionExpanded(section.title) ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span className="flex-1">{section.title}</span>
            </button>
            {isSectionExpanded(section.title) ? (
              <div className="grid gap-1">
                {section.items.map((item) => (
                  <div key={`${section.title}:${item.label}`} className="grid gap-1">
                    <NavRow
                      item={item}
                      iconColors={section.iconColors}
                      indent={section.title === "Products"}
                    />
                    {!item.hidden && item.active && item.children ? (
                      <div className="grid gap-0.5 border-l border-zinc-200 pl-1">
                        {item.children.map((child) => (
                          <NavRow
                            key={`${item.label}:${child.label}`}
                            item={child}
                            indent
                          />
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
          </nav>
          );
        })}
      </div>

      {/* User profile card */}
      <div className="border-t border-zinc-200 px-3 py-3">
        <Link
          href={profileHref(pathname)}
          className="flex items-center gap-3 rounded-md px-3 py-2 transition hover:bg-zinc-100"
        >
          <ResolvedAvatar
            path={userAvatarUrl ?? null}
            alt={userDisplayName ?? "Profile"}
            className="h-8 w-8 shrink-0 rounded-full object-cover"
            fallback={
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-100">
                <User className="h-4 w-4 text-zinc-500" aria-hidden="true" />
              </span>
            }
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium text-zinc-900">
              {userDisplayName ?? "My Profile"}
            </p>
            {userRole ? (
              <p className="truncate text-xs text-zinc-500">{sidebarRoleLabel(userRole)}</p>
            ) : null}
          </div>
        </Link>
      </div>
      {isInventoryPath(pathname) ? <div className="border-t border-zinc-200 px-3 py-3 lg:hidden"><ReadCacheSignOut large /></div> : null}
      </aside>
    </>
  );
}
