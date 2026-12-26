import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { FeasibilityListView } from "@/components/feasibility/FeasibilityListView";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/feasibility/")({
  head: () => ({
    meta: [
      { title: "Feasibility Studies — Property Valuer-Pro" },
      {
        name: "description",
        content: "Australian and Queensland property development feasibility workbench.",
      },
    ],
  }),
  component: FeasibilityIndexRoute,
});

function FeasibilityIndexRoute() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  if (!loading && !user) {
    void navigate({ to: "/login" });
    return null;
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        Checking session…
      </div>
    );
  }

  return <FeasibilityListView />;
}
