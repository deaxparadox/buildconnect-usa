import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/admin/waitlist")({
  head: () => ({ meta: [{ title: "Waitlist — Admin — BuildConnect USA" }] }),
  component: AdminWaitlist,
});

interface WaitlistRow {
  id: string;
  name: string;
  email: string;
  city: string;
  state: string;
  created_at: string;
  notified_at: string | null;
}

const DEFAULT_MESSAGE =
  "Hi {name}, great news — BuildConnect USA is now live in {city}, {state}! Create your free contractor profile and start connecting with verified pros in your area.";

interface NotifyResult {
  id: string;
  status: "sent" | "failed";
  error?: string;
}

function AdminWaitlist() {
  const [rows, setRows] = useState<WaitlistRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    (supabase as any)
      .rpc("admin_list_waitlist")
      .then(({ data, error: rpcError }: { data: WaitlistRow[] | null; error: unknown }) => {
        if (rpcError) {
          toast.error(rpcError instanceof Error ? rpcError.message : "Failed to load waitlist");
          setError(true);
          return;
        }
        setRows((data ?? []) as WaitlistRow[]);
      })
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        r.city.toLowerCase().includes(q) ||
        r.state.toLowerCase().includes(q),
    );
  }, [rows, search]);

  function toggleRow(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleSend() {
    const ids = Array.from(selected);
    setSending(true);
    try {
      const { data, error } = await supabase.functions.invoke("notify-waitlist", {
        body: { ids, message },
      });
      if (error) throw error;
      const results: NotifyResult[] = data?.results ?? [];
      const sentIds = results.filter((r) => r.status === "sent").map((r) => r.id);
      const failedCount = results.length - sentIds.length;
      if (sentIds.length > 0) {
        setRows((rs) =>
          rs.map((r) => (sentIds.includes(r.id) ? { ...r, notified_at: new Date().toISOString() } : r)),
        );
      }
      if (failedCount > 0) {
        toast.error(`Sent to ${sentIds.length} of ${results.length} — ${failedCount} failed`);
      } else {
        toast.success(`Sent to ${sentIds.length} of ${results.length}`);
      }
      setSelected(new Set());
    } catch (err) {
      let msg = "Failed to send launch emails";
      if (err instanceof FunctionsHttpError) {
        try {
          const body = await err.context.json();
          msg = body?.error ?? msg;
        } catch {
          // not JSON -- keep the generic message
        }
      } else if (err instanceof Error) {
        msg = err.message;
      }
      toast.error(msg);
    } finally {
      setSending(false);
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
    <div className="container-app py-12 max-w-4xl">
      <h1 className="mt-4 font-display text-3xl font-bold uppercase">Waitlist ({filtered.length})</h1>

      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Filter by name, email, city, or state…"
        className="mt-6 w-full border border-border bg-background p-2 text-sm"
      />

      <Textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        rows={3}
        className="mt-4"
      />
      <p className="mt-1 text-xs text-muted-foreground">
        {"{name}"}, {"{city}"}, {"{state}"} are replaced per-recipient.
      </p>

      <Button
        onClick={handleSend}
        disabled={selected.size === 0 || sending}
        className="mt-4 bg-gold text-gold-foreground hover:bg-gold/90"
      >
        {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Send launch email to selected ({selected.size})
      </Button>

      {error ? (
        <p className="mt-8 text-destructive">Something went wrong loading the waitlist.</p>
      ) : filtered.length === 0 ? (
        <p className="mt-8 text-muted-foreground">No one on the waitlist matches.</p>
      ) : (
        <div className="mt-6 divide-y divide-border border border-border">
          {filtered.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-4 p-4">
              <input
                type="checkbox"
                checked={selected.has(r.id)}
                onChange={() => toggleRow(r.id)}
              />
              <div className="min-w-[200px] flex-1">
                <p className="font-medium">{r.name}</p>
                <p className="text-sm text-muted-foreground">{r.email}</p>
                <p className="text-sm text-muted-foreground">{r.city}, {r.state}</p>
              </div>
              <span className="text-xs uppercase text-muted-foreground">
                {r.notified_at ? `Notified ${new Date(r.notified_at).toLocaleDateString()}` : "Not yet"}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
