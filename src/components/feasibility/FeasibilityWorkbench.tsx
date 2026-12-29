import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Cloud,
  Copy,
  HardDrive,
  Pencil,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  createDefaultScenario,
  normalizeFeasibilityStudy,
  runDcfFeasibility,
  runStaticFeasibility,
  solveResidualLandValue,
  type FeasibilityScenario,
  type FeasibilityStudy,
  type ResolvedContext,
} from "@/lib/feasibility";
import {
  listExistingInspections,
  saveFeasibility,
  type ExistingInspectionOption,
  type StorageMode,
} from "@/lib/feasibility/storage";
import { AcquisitionTab } from "./AcquisitionTab";
import { CostsTab } from "./CostsTab";
import { FundingTab } from "./FundingTab";
import { KpiStrip } from "./KpiStrip";
import { ResultsTab } from "./ResultsTab";
import { RevenueTab } from "./RevenueTab";
import { SiteAndLinkTab } from "./SiteAndLinkTab";

interface FeasibilityWorkbenchProps {
  initialStudy: FeasibilityStudy;
  initialStorageMode: StorageMode;
  initialNotice?: string;
}

function makeScenarioId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `scen-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `scen-${Date.now().toString(36)}`;
}

export function FeasibilityWorkbench({
  initialStudy,
  initialStorageMode,
  initialNotice,
}: FeasibilityWorkbenchProps) {
  const [study, setStudy] = useState<FeasibilityStudy>(() => {
    const normalized = normalizeFeasibilityStudy(initialStudy);
    return normalized.scenarios.length > 0
      ? normalized
      : {
          ...normalized,
          scenarios: [createDefaultScenario({ id: makeScenarioId(), name: "Base Case" })],
        };
  });
  const [activeScenarioId, setActiveScenarioId] = useState<string>(
    () => study.scenarios[0]?.id ?? "",
  );
  const [renamingScenario, setRenamingScenario] = useState(false);
  const [storageMode, setStorageMode] = useState<StorageMode>(initialStorageMode);
  const [notice, setNotice] = useState<string | undefined>(initialNotice);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "dirty" | "error">("saved");
  const [inspections, setInspections] = useState<ExistingInspectionOption[]>([]);
  const [inspectionsLoading, setInspectionsLoading] = useState(true);

  const studyRef = useRef(study);
  studyRef.current = study;
  const saveTimerRef = useRef<number | null>(null);
  const isFirstRender = useRef(true);

  useEffect(() => {
    let active = true;
    setInspectionsLoading(true);
    void listExistingInspections()
      .then((list) => {
        if (active) setInspections(list);
      })
      .catch(() => {
        if (active) setInspections([]);
      })
      .finally(() => {
        if (active) setInspectionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const persistNow = useCallback(async (toSave: FeasibilityStudy) => {
    setSaveState("saving");
    try {
      const res = await saveFeasibility(toSave);
      setStorageMode(res.storageMode);
      setNotice(res.notice);
      setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  }, []);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    setSaveState("dirty");
    if (saveTimerRef.current != null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void persistNow(studyRef.current);
    }, 900);
    return () => {
      if (saveTimerRef.current != null) window.clearTimeout(saveTimerRef.current);
    };
  }, [study, persistNow]);

  const activeScenario =
    study.scenarios.find((s) => s.id === activeScenarioId) ?? study.scenarios[0]!;

  const updateActiveScenario = (nextScenario: FeasibilityScenario) => {
    setStudy((prev) => ({
      ...prev,
      scenarios: prev.scenarios.map((s) => (s.id === nextScenario.id ? nextScenario : s)),
    }));
  };

  const addScenario = () => {
    const fresh = createDefaultScenario({
      id: makeScenarioId(),
      name: `Scenario ${study.scenarios.length + 1}`,
      developmentType: activeScenario.developmentType,
    });
    setStudy((prev) => ({ ...prev, scenarios: [...prev.scenarios, fresh] }));
    setActiveScenarioId(fresh.id);
  };

  const duplicateScenario = () => {
    const copy: FeasibilityScenario = {
      ...structuredClone(activeScenario),
      id: makeScenarioId(),
      name: `${activeScenario.name} (Copy)`,
    };
    setStudy((prev) => ({ ...prev, scenarios: [...prev.scenarios, copy] }));
    setActiveScenarioId(copy.id);
  };

  const deleteScenario = () => {
    if (study.scenarios.length <= 1) return;
    const remaining = study.scenarios.filter((s) => s.id !== activeScenario.id);
    setStudy((prev) => ({ ...prev, scenarios: remaining }));
    setActiveScenarioId(remaining[0]?.id ?? "");
  };

  const ctx = useMemo<ResolvedContext>(() => {
    const c: ResolvedContext = {};
    if (study.site.gfaM2 != null) c.studyGfaM2 = study.site.gfaM2;
    if (study.site.siteAreaM2 != null) c.siteAreaM2 = study.site.siteAreaM2;
    return c;
  }, [study.site.gfaM2, study.site.siteAreaM2]);

  const staticResult = useMemo(
    () => runStaticFeasibility(activeScenario, ctx),
    [activeScenario, ctx],
  );
  const dcfResult = useMemo(
    () => runDcfFeasibility(activeScenario, ctx),
    [activeScenario, ctx],
  );
  const rlvResult = useMemo(
    () => solveResidualLandValue(activeScenario, ctx),
    [activeScenario, ctx],
  );

  return (
    <div className="min-h-screen bg-muted/30 pb-16">
      {/* Header */}
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <Button variant="ghost" size="sm" asChild>
                <Link to="/feasibility">
                  <ArrowLeft className="size-4" />
                  Studies
                </Link>
              </Button>
              <Input
                value={study.name}
                onChange={(e) => setStudy((prev) => ({ ...prev, name: e.target.value }))}
                aria-label="Study name"
                className="max-w-md font-serif text-lg font-semibold"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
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

              <span className="text-xs text-muted-foreground">
                {saveState === "saving"
                  ? "Saving…"
                  : saveState === "dirty"
                    ? "Unsaved changes"
                    : saveState === "error"
                      ? "Save failed"
                      : "Saved"}
              </span>

              <Button size="sm" onClick={() => void persistNow(study)} disabled={saveState === "saving"}>
                <Save className="size-3.5" />
                Save
              </Button>
            </div>
          </div>

          {/* Scenario switcher bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Scenario
              </span>
              {renamingScenario ? (
                <div className="flex items-center gap-1.5">
                  <Input
                    value={activeScenario.name}
                    onChange={(e) =>
                      updateActiveScenario({ ...activeScenario, name: e.target.value })
                    }
                    className="h-8 w-56 text-sm"
                    autoFocus
                    onBlur={() => setRenamingScenario(false)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") setRenamingScenario(false);
                    }}
                  />
                  <Button size="sm" variant="outline" onClick={() => setRenamingScenario(false)}>
                    Done
                  </Button>
                </div>
              ) : (
                <Select value={activeScenario.id} onValueChange={setActiveScenarioId}>
                  <SelectTrigger className="h-8 w-64 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {study.scenarios.map((sc) => (
                      <SelectItem key={sc.id} value={sc.id}>
                        {sc.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              <Button size="sm" variant="outline" onClick={addScenario} title="Add new scenario">
                <Plus className="size-3.5" />
                Add
              </Button>
              <Button size="sm" variant="outline" onClick={duplicateScenario} title="Duplicate scenario">
                <Copy className="size-3.5" />
                Duplicate
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setRenamingScenario(true)}
                title="Rename scenario"
              >
                <Pencil className="size-3.5" />
                Rename
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={deleteScenario}
                disabled={study.scenarios.length <= 1}
                title="Delete scenario"
              >
                <Trash2 className="size-3.5 text-destructive" />
              </Button>
            </div>

            {notice ? (
              <p className="text-xs text-amber-700 dark:text-amber-400">{notice}</p>
            ) : null}
          </div>
        </div>
      </header>

      {/* Sticky Live KPI Strip */}
      <KpiStrip
        staticResult={staticResult}
        dcfResult={dcfResult}
        rlvResult={rlvResult}
        targetIrrPaPct={activeScenario.hurdles?.targetIrrPaPct ?? 18}
      />

      {/* 6-Step Workbench Tabs (Estate Master / API Flow) */}
      <main className="mx-auto max-w-7xl px-4 py-6">
        <Tabs defaultValue="site" className="space-y-6">
          <TabsList className="grid w-full grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
            <TabsTrigger value="site">1. Site &amp; Setup</TabsTrigger>
            <TabsTrigger value="land">2. Acquisition</TabsTrigger>
            <TabsTrigger value="revenue">3. Product &amp; Revenue</TabsTrigger>
            <TabsTrigger value="costs">4. Costs &amp; Statutory</TabsTrigger>
            <TabsTrigger value="funding">5. Program &amp; Funding</TabsTrigger>
            <TabsTrigger value="results">6. Results &amp; DCF</TabsTrigger>
          </TabsList>

          <TabsContent value="site">
            <SiteAndLinkTab
              study={study}
              scenario={activeScenario}
              inspections={inspections}
              inspectionsLoading={inspectionsLoading}
              onChangeStudy={setStudy}
              onChangeScenario={updateActiveScenario}
            />
          </TabsContent>

          <TabsContent value="land">
            <AcquisitionTab
              scenario={activeScenario}
              staticResult={staticResult}
              onChange={updateActiveScenario}
            />
          </TabsContent>

          <TabsContent value="revenue">
            <RevenueTab scenario={activeScenario} onChange={updateActiveScenario} />
          </TabsContent>

          <TabsContent value="costs">
            <CostsTab
              scenario={activeScenario}
              {...(study.site.gfaM2 != null ? { studyGfaM2: study.site.gfaM2 } : {})}
              staticResult={staticResult}
              onChange={updateActiveScenario}
            />
          </TabsContent>

          <TabsContent value="funding">
            <FundingTab
              scenario={activeScenario}
              dcfResult={dcfResult}
              onChange={updateActiveScenario}
            />
          </TabsContent>

          <TabsContent value="results">
            <ResultsTab
              scenario={activeScenario}
              allScenarios={study.scenarios}
              ctx={ctx}
              staticResult={staticResult}
              dcfResult={dcfResult}
              rlvResult={rlvResult}
            />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
