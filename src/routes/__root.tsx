import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useNavigate,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Menu, X, HardHat } from "lucide-react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { useAuth } from "@/hooks/use-auth";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useTotalUnreadCount } from "@/hooks/use-unread-count";
import { NotificationBell } from "@/components/notification-bell";
import { supabase } from "@/integrations/supabase/client";
import { Toaster } from "@/components/ui/sonner";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          That page isn't on the jobsite. Head back home.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Something cracked
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          We hit an error. Try again or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "BuildConnect USA — The Verified Contractor Network for America" },
      {
        name: "description",
        content:
          "Showcase your work, connect with trusted construction professionals, and grow your business. Verified contractors, GCs, architects, engineers, and suppliers.",
      },
      { name: "author", content: "BuildConnect USA" },
      { property: "og:title", content: "BuildConnect USA — The Verified Contractor Network" },
      {
        property: "og:description",
        content:
          "Verified contractor network for the construction industry. Profiles, project showcase, referrals, reviews.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Oswald:wght@500;600;700&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function SiteHeader() {
  const [open, setOpen] = useState(false);
  const { user, loading } = useAuth();
  const { isAdmin } = useIsAdmin();
  const { count: unreadCount } = useTotalUnreadCount();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const links = [
    { to: "/contractors", label: "Directory" },
    { to: "/feed", label: "Project Feed" },
    { to: "/referrals", label: "Referrals" },
    { to: "/pricing", label: "Membership" },
  ] as const;

  // Navigating away (not just calling signOut) forces the _authenticated
  // route guard to re-run beforeLoad — without it, a protected route you're
  // already mounted on keeps rendering its content after sign-out, since
  // only the header's own useAuth() state reactively updates.
  async function handleSignOut() {
    await supabase.auth.signOut();
    qc.clear();
    navigate({ to: "/" });
  }

  // The password-recovery link establishes a real (temporary) session, so
  // the full signed-in nav would otherwise render here -- including a
  // "Dashboard" link that lets someone navigate away before actually
  // submitting a new password, leaving their forgotten password unchanged
  // with no obvious sign anything's still incomplete. Logo-only, no way off
  // the page except finishing the form.
  if (pathname === "/auth/reset-password") {
    return (
      <header className="sticky top-0 z-50 border-b border-border bg-background/90 backdrop-blur">
        <div className="container-app flex h-16 items-center">
          <Link to="/" className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center bg-primary text-primary-foreground">
              <HardHat className="h-5 w-5" />
            </div>
            <span className="font-display text-lg font-bold tracking-tight">
              BUILD<span className="text-gold">CONNECT</span>
              <span className="ml-1 text-xs font-medium tracking-widest text-muted-foreground">USA</span>
            </span>
          </Link>
        </div>
      </header>
    );
  }

  return (
    <header className="sticky top-0 z-50 border-b border-border bg-background/90 backdrop-blur">
      <div className="container-app flex h-16 items-center justify-between">
        <Link to="/" className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center bg-primary text-primary-foreground">
            <HardHat className="h-5 w-5" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight">
            BUILD<span className="text-gold">CONNECT</span>
            <span className="ml-1 text-xs font-medium tracking-widest text-muted-foreground">USA</span>
          </span>
        </Link>

        <nav className="hidden items-center gap-7 md:flex">
          {links.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className="text-sm font-medium text-foreground/80 transition-colors hover:text-foreground"
              activeProps={{ className: "text-foreground" }}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          {loading ? null : user ? (
            <>
              <Link
                to="/dashboard"
                className="text-sm font-medium text-foreground/80 hover:text-foreground"
              >
                Dashboard
              </Link>
              {isAdmin && (
                <Link
                  to="/admin"
                  className="text-sm font-medium text-foreground/80 hover:text-foreground"
                >
                  Admin
                </Link>
              )}
              <Link
                to="/dashboard/messages"
                className="relative text-sm font-medium text-foreground/80 hover:text-foreground"
              >
                Messages
                {unreadCount > 0 && (
                  <span className="absolute -right-3 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-bold text-gold-foreground">
                    {unreadCount}
                  </span>
                )}
              </Link>
              <NotificationBell />
              <button
                onClick={handleSignOut}
                className="inline-flex items-center justify-center bg-gold px-4 py-2 text-sm font-semibold text-gold-foreground transition-transform hover:-translate-y-0.5"
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link
                to="/auth"
                className="text-sm font-medium text-foreground/80 hover:text-foreground"
              >
                Sign in
              </Link>
              <Link
                to="/auth"
                search={{ mode: "signup" }}
                className="inline-flex items-center justify-center bg-gold px-4 py-2 text-sm font-semibold text-gold-foreground transition-transform hover:-translate-y-0.5"
              >
                Join the Network
              </Link>
            </>
          )}
        </div>

        <button
          className="md:hidden"
          onClick={() => setOpen((v) => !v)}
          aria-label="Toggle menu"
        >
          {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>

      {open && (
        <div className="border-t border-border bg-background md:hidden">
          <div className="container-app flex flex-col gap-3 py-4">
            {links.map((l) => (
              <Link
                key={l.to}
                to={l.to}
                onClick={() => setOpen(false)}
                className="text-sm font-medium"
              >
                {l.label}
              </Link>
            ))}
            <div className="mt-2 flex gap-2 border-t border-border pt-3">
              {loading ? null : user ? (
                <>
                  <Link
                    to="/dashboard"
                    onClick={() => setOpen(false)}
                    className="flex-1 border border-border px-4 py-2 text-center text-sm font-medium"
                  >
                    Dashboard
                  </Link>
                  {isAdmin && (
                    <Link
                      to="/admin"
                      onClick={() => setOpen(false)}
                      className="flex-1 border border-border px-4 py-2 text-center text-sm font-medium"
                    >
                      Admin
                    </Link>
                  )}
                  <Link
                    to="/dashboard/messages"
                    onClick={() => setOpen(false)}
                    className="relative flex-1 border border-border px-4 py-2 text-center text-sm font-medium"
                  >
                    Messages
                    {unreadCount > 0 && (
                      <span className="absolute -right-1 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-bold text-gold-foreground">
                        {unreadCount}
                      </span>
                    )}
                  </Link>
                  <div className="flex items-center justify-center">
                    <NotificationBell />
                  </div>
                  <button
                    onClick={() => { handleSignOut(); setOpen(false); }}
                    className="flex-1 bg-gold px-4 py-2 text-center text-sm font-semibold text-gold-foreground"
                  >
                    Sign out
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/auth"
                    onClick={() => setOpen(false)}
                    className="flex-1 border border-border px-4 py-2 text-center text-sm font-medium"
                  >
                    Sign in
                  </Link>
                  <Link
                    to="/auth"
                    search={{ mode: "signup" }}
                    onClick={() => setOpen(false)}
                    className="flex-1 bg-gold px-4 py-2 text-center text-sm font-semibold text-gold-foreground"
                  >
                    Join
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}

function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-border bg-ink text-background">
      <div className="container-app grid gap-10 py-14 md:grid-cols-4">
        <div className="md:col-span-1">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center bg-gold text-gold-foreground">
              <HardHat className="h-5 w-5" />
            </div>
            <span className="font-display text-lg font-bold tracking-tight">
              BUILD<span className="text-gold">CONNECT</span>
            </span>
          </div>
          <p className="mt-4 text-sm text-background/70">
            The verified contractor network for America. Built for builders.
          </p>
        </div>

        <div>
          <h4 className="text-sm font-semibold uppercase tracking-wider text-gold">Network</h4>
          <ul className="mt-4 space-y-2 text-sm text-background/70">
            <li><Link to="/contractors">Find Contractors</Link></li>
            <li><Link to="/feed">Project Feed</Link></li>
            <li><Link to="/referrals">Referral Board</Link></li>
          </ul>
        </div>

        <div>
          <h4 className="text-sm font-semibold uppercase tracking-wider text-gold">For Pros</h4>
          <ul className="mt-4 space-y-2 text-sm text-background/70">
            <li><Link to="/auth" search={{ mode: "signup" }}>Join as Contractor</Link></li>
            <li><Link to="/pricing">Membership Plans</Link></li>
            <li><Link to="/dashboard">Pro Dashboard</Link></li>
          </ul>
        </div>

        <div>
          <h4 className="text-sm font-semibold uppercase tracking-wider text-gold">Company</h4>
          <ul className="mt-4 space-y-2 text-sm text-background/70">
            <li>Los Angeles County, CA</li>
            <li>hello@buildconnectusa.com</li>
          </ul>
        </div>
      </div>
      <div className="border-t border-background/10">
        <div className="container-app flex flex-col items-center justify-between gap-2 py-5 text-xs text-background/50 md:flex-row">
          <p>© {new Date().getFullYear()} BuildConnect USA. All rights reserved.</p>
          <p>Built for the trades.</p>
        </div>
      </div>
    </footer>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <div className="flex min-h-screen flex-col">
        <SiteHeader />
        <main className="flex-1">
          <Outlet />
        </main>
        <SiteFooter />
      </div>
      <Toaster />
    </QueryClientProvider>
  );
}
