import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { FeasibilityWorkbench } from "@/components/feasibility/FeasibilityWorkbench";
import { useAuth } from "@/lib/auth";
import type { FeasibilityStudy } from "@/lib/feasibility";
import { getFeasibility, type StorageMode } from "@/lib/feasibility/storage";

export const Route = createFileRoute("/feasibility/$id")({
  head: () => ({
    meta: [{ title: "Feasibility Workbench — Property Valuer-Pro" }],
  }),
  component: FeasibilityDetailRoute,
});

function FeasibilityDetailRoute() {
  const { id } = Route.useParams();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [study, setStudy] = useState<FeasibilityStudy | null>(null);
  const [storageMode, setStorageMode] = useState<StorageMode>("cloud");
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;
    setLoading(true);
    setError(null);
    void getFeasibility(id)
      .then((res) => {
        if (!active) return;
        setStudy(res.data?.study ?? null);
        setStorageMode(res.storageMode);
        setNotice(res.notice);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load feasibility study");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, authLoading, user]);

  if (!authLoading && !user) {
    void navigate({ to: "/login" });
    return null;
  }

  if (authLoading || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        Loading feasibility study…
      </div>
    );
  }

  if (error || !study) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
        <p className="text-sm text-destructive">{error || "Feasibility study not found."}</p>
        <Button asChild variant="outline">
          <Link to="/feasibility">Back to Feasibility Studies</Link>
        </Button>
      </div>
    );
  }

  return (
    <FeasibilityWorkbench
      initialStudy={study}
      initialStorageMode={storageMode}
      {...(notice ? { initialNotice: notice } : {})}
    />
  );
}
