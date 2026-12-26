import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  Calculator,
  Cloud,
  Copy,
  HardDrive,
  Link2,
  Plus,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  createStudyFromPreset,
  FEASIBILITY_PRESETS,
  type FeasibilityPresetKey,
} from "@/lib/feasibility/presets";
import {
  deleteFeasibility,
  listFeasibilities,
  saveFeasibility,
  type StorageMode,
  type StoredFeasibilityRecord,
} from "@/lib/feasibility/storage";

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-AU", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function FeasibilityListView() {
  const navigate = useNavigate();
  const [records, setRecords] = useState<StoredFeasibilityRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState<string | null>(null);
  const [storageMode, setStorageMode] = useState<StorageMode>("cloud");
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listFeasibilities();
      setRecords(res.data);
      setStorageMode(res.storageMode);
      setNotice(res.notice);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load feasibility studies");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const createFromPreset = async (key: FeasibilityPresetKey) => {
    setCreating(key);
    try {
      const study = createStudyFromPreset(key);
      await saveFeasibility(study);
      void navigate({ to: "/feasibility/$id", params: { id: study.id } });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create study");
    } finally {
      setCreating(null);
    }
  };

  const handleDuplicate = async (rec: StoredFeasibilityRecord) => {
    const newId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `feas-${crypto.randomUUID().slice(0, 8)}`
        : `feas-${Date.now().toString(36)}`;
    const copy = {
      ...structuredClone(rec.study),
      id: newId,
      name: `${rec.study.name} (Copy)`,
    };
    await saveFeasibility(copy);
    await load();
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Delete this feasibility study?")) return;
    await deleteFeasibility(id);
    await load();
  };

  return (
    <div className="min-h-screen bg-muted/40">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-6 sm:px-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Property Valuer-Pro · Queensland Advisory
            </p>
            <h1 className="font-serif text-2xl font-semibold text-foreground sm:text-3xl">
              Development Feasibility Studies
            </h1>
            <p className="text-sm text-muted-foreground">
              Static, Residual Land Value, Monthly DCF &amp; Sensitivity Workbench
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={storageMode === "cloud" ? "secondary" : "outline"} className="gap-1">
              {storageMode === "cloud" ? (
                <>
                  <Cloud className="size-3" /> Cloud
                </>
              ) : (
                <>
                  <HardDrive className="size-3" /> Local
                </>
              )}
            </Badge>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/">
                <ArrowLeft className="size-4" />
                Inspections
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-6 sm:px-6">
        {notice ? (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
            {notice}
          </div>
        ) : null}

        {error ? (
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        ) : null}

        {/* New Study Starter Presets */}
        <section className="space-y-3">
          <div>
            <h2 className="font-serif text-lg font-semibold text-foreground">New Feasibility Study</h2>
            <p className="text-sm text-muted-foreground">
              Start from a Queensland preset pre-configured with QRO transfer duty, QLeave, land tax and GST defaults.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FEASIBILITY_PRESETS.map((preset) => (
              <Card key={preset.key} className="flex flex-col justify-between">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-sm">{preset.label}</CardTitle>
                    <Badge variant="outline" className="capitalize text-[10px]">
                      {preset.developmentType}
                    </Badge>
                  </div>
                  <CardDescription className="text-xs">{preset.description}</CardDescription>
                </CardHeader>
                <CardContent className="pt-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="w-full"
                    disabled={creating != null}
                    onClick={() => void createFromPreset(preset.key)}
                  >
                    <Plus className="size-3.5" />
                    {creating === preset.key ? "Creating…" : "Start Study"}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Saved Studies */}
        <section className="space-y-3">
          <h2 className="font-serif text-lg font-semibold text-foreground">Saved Studies</h2>

          {loading ? (
            <div className="rounded-lg border border-dashed border-border bg-card px-6 py-12 text-center text-sm text-muted-foreground">
              Loading feasibility studies…
            </div>
          ) : records.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-card px-6 py-12 text-center">
              <Calculator className="mx-auto size-8 text-muted-foreground" />
              <p className="mt-3 text-sm text-muted-foreground">
                No feasibility studies yet. Pick a Queensland starter preset above to create your first model.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {records.map((rec) => {
                const primaryType = rec.study.scenarios[0]?.developmentType ?? "residential";
                return (
                  <li
                    key={rec.id}
                    className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to="/feasibility/$id"
                          params={{ id: rec.id }}
                          className="font-medium text-foreground hover:underline"
                        >
                          {rec.study.name}
                        </Link>
                        <Badge variant="outline" className="capitalize text-xs">
                          {primaryType}
                        </Badge>
                        {rec.study.linkedInspectionId ? (
                          <Badge variant="secondary" className="gap-1 text-xs">
                            <Link2 className="size-3" />
                            {rec.study.linkedInspectionLabel || "Linked Inspection"}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        {rec.study.site.address || "No site address entered"} ·{" "}
                        {rec.study.scenarios.length} scenario
                        {rec.study.scenarios.length === 1 ? "" : "s"} · Updated{" "}
                        {formatDate(rec.updatedAt)}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button size="sm" variant="default" asChild>
                        <Link to="/feasibility/$id" params={{ id: rec.id }}>
                          Open
                        </Link>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleDuplicate(rec)}
                        title="Duplicate study"
                      >
                        <Copy className="size-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void handleDelete(rec.id)}
                        title="Delete study"
                      >
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
