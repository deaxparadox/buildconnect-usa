import { useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { ProjectFeedCard, type FeedItem } from "@/components/project-feed-card";

export const Route = createFileRoute("/feed")({
  head: () => ({
    meta: [
      { title: "Project Feed — BuildConnect USA" },
      { name: "description", content: "Real construction projects from verified pros across America." },
    ],
  }),
  component: ProjectFeed,
});

const PAGE_SIZE = 20;

async function fetchFeedPage(cursor: { created_at: string; id: string } | null): Promise<FeedItem[]> {
  const { data, error } = await (supabase as any).rpc("get_project_feed", {
    cursor_created_at: cursor?.created_at ?? null,
    cursor_id: cursor?.id ?? null,
    page_size: PAGE_SIZE,
  });
  if (error) throw error;
  return (data ?? []) as FeedItem[];
}

function ProjectFeed() {
  const { user, loading: authLoading } = useAuth();
  const { isAdmin } = useIsAdmin();
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const fetchingRef = useRef(false);
  const itemsRef = useRef<FeedItem[]>([]);

  function handleItemChange(updated: FeedItem) {
    setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
  }

  useEffect(() => {
    fetchFeedPage(null)
      .then((page) => {
        setItems(page);
        setHasMore(page.length === PAGE_SIZE);
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : "Failed to load the feed");
        setError(true);
      })
      .finally(() => setLoadingInitial(false));
  }, []);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    if (loadingInitial || !hasMore) return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        if (fetchingRef.current) return;
        const last = itemsRef.current[itemsRef.current.length - 1];
        if (!last) return;
        fetchingRef.current = true;
        setLoadingMore(true);
        fetchFeedPage({ created_at: last.created_at, id: last.id })
          .then((page) => {
            setItems((prev) => [...prev, ...page]);
            setHasMore(page.length === PAGE_SIZE);
          })
          .catch((err) => {
            toast.error(err instanceof Error ? err.message : "Failed to load more projects");
            setHasMore(false);
          })
          .finally(() => {
            setLoadingMore(false);
            fetchingRef.current = false;
          });
      },
      { rootMargin: "200px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadingInitial, hasMore]);

  if (loadingInitial) {
    return (
      <div className="container-app flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="container-app py-16">
      <h1 className="font-display text-4xl font-bold uppercase">Project Feed</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Photos, before/afters, and jobsite updates from contractors on the network.
      </p>

      {error ? (
        <p className="mt-8 text-destructive">Something went wrong loading the feed. Please try again.</p>
      ) : items.length === 0 ? (
        <p className="mt-8 text-muted-foreground">No projects yet.</p>
      ) : (
        <div className="mt-8 space-y-6">
          {items.map((item) => (
            <ProjectFeedCard
              key={item.id}
              item={item}
              user={user}
              authLoading={authLoading}
              isAdmin={isAdmin}
              onItemChange={handleItemChange}
            />
          ))}
        </div>
      )}

      {hasMore && (
        <div ref={sentinelRef} className="mt-6 flex items-center justify-center py-4">
          {loadingMore && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
        </div>
      )}
    </div>
  );
}
