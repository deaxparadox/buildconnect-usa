import { createFileRoute, Link, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

const SUB_NAV_LINKS = [
  { to: "/admin", label: "Overview" },
  { to: "/admin/verification", label: "Verification" },
  { to: "/admin/moderation", label: "Moderation" },
  { to: "/admin/users", label: "Users" },
  { to: "/admin/waitlist", label: "Waitlist" },
] as const;

export const Route = createFileRoute("/admin")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });

    const { data: roles } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", data.user.id)
      .eq("role", "admin");
    if (!roles?.length) throw redirect({ to: "/" });

    return { user: data.user };
  },
  component: AdminLayout,
});

function AdminLayout() {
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
              activeOptions={{ exact: l.to === "/admin" }}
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
