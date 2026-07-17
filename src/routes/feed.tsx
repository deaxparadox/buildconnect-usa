import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/feed")({
  head: () => ({
    meta: [
      { title: "Project Feed — BuildConnect USA" },
      { name: "description", content: "Real construction projects from verified pros across America." },
    ],
  }),
  component: ProjectFeed,
});

interface FeedItem {
  id: string;
  title: string;
  description: string | null;
  created_at: string;
  photos: { id: string; photo_url: string; created_at: string }[];
  contractor_id: string;
  company_name: string;
  logo_url: string | null;
  slug: string;
  like_count: number;
  liked_by_me: boolean;
}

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
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState(false);
  const [togglingLikeId, setTogglingLikeId] = useState<string | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const fetchingRef = useRef(false);
  const itemsRef = useRef<FeedItem[]>([]);

  async function handleToggleLike(projectId: string) {
    setTogglingLikeId(projectId);
    try {
      const { data: nowLiked, error: toggleError } = await (supabase as any).rpc("toggle_project_like", {
        p_project_id: projectId,
      });
      if (toggleError) throw toggleError;
      setItems((prev) =>
        prev.map((item) =>
          item.id === projectId
            ? { ...item, liked_by_me: nowLiked, like_count: item.like_count + (nowLiked ? 1 : -1) }
            : item,
        ),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update like");
    } finally {
      setTogglingLikeId(null);
    }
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
            <div key={item.id} className="border border-border bg-card p-4">
              <Link to="/contractor/$slug" params={{ slug: item.slug }} className="flex items-center gap-3">
                {item.logo_url ? (
                  <img src={item.logo_url} alt={item.company_name} className="h-10 w-10 object-cover" />
                ) : (
                  <div className="h-10 w-10 bg-muted" />
                )}
                <span className="font-medium">{item.company_name}</span>
              </Link>
              <div className="mt-3">
                <p className="font-medium">{item.title}</p>
                {item.description && <p className="mt-1 text-sm text-foreground/80">{item.description}</p>}
              </div>
              <div className="mt-3 flex flex-wrap gap-3">
                {item.photos.map((photo) => (
                  <a key={photo.id} href={photo.photo_url} target="_blank" rel="noreferrer">
                    <img src={photo.photo_url} alt={item.title} className="h-24 w-24 object-cover" />
                  </a>
                ))}
              </div>
              <div className="mt-3">
                {authLoading ? null : user ? (
                  <button
                    onClick={() => handleToggleLike(item.id)}
                    disabled={togglingLikeId === item.id}
                    className="text-sm text-muted-foreground hover:text-foreground"
                  >
                    {item.liked_by_me ? "♥" : "♡"} {item.like_count}
                  </button>
                ) : (
                  <Link
                    to="/auth"
                    search={{ mode: "signin" }}
                    className="text-sm text-muted-foreground underline hover:text-foreground"
                  >
                    ♡ {item.like_count} — Sign in to like
                  </Link>
                )}
              </div>
            </div>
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
