import { createFileRoute, Link, Outlet } from "@tanstack/react-router";

const SUB_NAV_LINKS = [
  { to: "/dashboard", label: "Profile" },
  { to: "/dashboard/verification", label: "Verification" },
  { to: "/dashboard/portfolio", label: "Portfolio" },
  { to: "/dashboard/messages", label: "Messages" },
  { to: "/dashboard/saved", label: "Saved" },
] as const;

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: DashboardLayout,
});

function DashboardLayout() {
  return (
    <>
      <div className="border-b border-border bg-background">
        <div className="container-app flex flex-wrap gap-1 py-2">
          {SUB_NAV_LINKS.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className="px-3 py-1.5 text-sm font-medium text-foreground/70 hover:text-foreground"
              activeProps={{ className: "text-foreground border-b-2 border-gold" }}
              activeOptions={{ exact: l.to === "/dashboard" }}
            >
              {l.label}
            </Link>
          ))}
        </div>
      </div>
      <Outlet />
    </>
  );
}
