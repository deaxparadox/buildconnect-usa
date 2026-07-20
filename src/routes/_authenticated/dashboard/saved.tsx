import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { ProjectFeedCard, type FeedItem } from "@/components/project-feed-card";

export const Route = createFileRoute("/_authenticated/dashboard/saved")({
  component: SavedProjects,
});

function SavedProjects() {
  const { user, loading: authLoading } = useAuth();
  const { isAdmin } = useIsAdmin();
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (supabase as any)
      .rpc("get_saved_projects")
      .then(({ data, error }: { data: FeedItem[] | null; error: unknown }) => {
        if (!error) setItems((data ?? []) as FeedItem[]);
      })
      .finally(() => setLoading(false));
  }, []);

  function handleItemChange(updated: FeedItem) {
    if (!updated.saved_by_me) {
      setItems((prev) => prev.filter((i) => i.id !== updated.id));
    } else {
      setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
    }
  }

  if (loading) {
    return (
      <div className="container-app flex min-h-[40vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="container-app py-12 max-w-3xl">
      <h1 className="mt-4 font-display text-3xl font-bold uppercase">Saved Projects</h1>

      {items.length === 0 ? (
        <p className="mt-8 text-muted-foreground">You haven't saved any projects yet.</p>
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
    </div>
  );
}
