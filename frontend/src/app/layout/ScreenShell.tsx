import { Suspense, lazy } from 'react';
import type { ComponentType } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useAuthStore } from '../../shared/auth/authStore';
import { findScreen, screenPath, WORKFLOWS } from '../screens';

const panelLoaders = import.meta.glob('../../modules/*/pages/*Panel.tsx') as Record<string, () => Promise<Record<string, ComponentType>>>;

// One stable lazy component per panel file. Creating lazy() during render (or
// in a memo keyed on a fresh object) gives React a new, never-loaded component
// on every render; React Router navigates inside a transition, so React kept
// showing the previous screen while waiting for it — the URL changed, the
// screen didn't.
const panelCache = new Map<string, ComponentType>();
function panelComponent(moduleName: string, panel: string): ComponentType | null {
  const key = `../../modules/${moduleName}/pages/${panel}.tsx`;
  const cached = panelCache.get(key);
  if (cached) return cached;
  const loader = panelLoaders[key];
  if (!loader) return null;
  const component = lazy(() => loader().then((m) => ({ default: m[panel] })));
  panelCache.set(key, component);
  return component;
}

/** One workflow screen: step bar on top, the screen's panel, previous/next step below. */
export function ScreenShell() {
  const { moduleName = '', screenSlug = '' } = useParams();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const hit = findScreen(moduleName, screenSlug);
  const workflow = WORKFLOWS[moduleName];

  const Panel = hit?.screen.panel ? panelComponent(moduleName, hit.screen.panel) : null;

  if (!hit || !workflow || !Panel) return <Navigate to={workflow ? screenPath(moduleName, workflow.screens[0]) : '/dashboard'} replace />;
  if (!hasPermission(hit.screen.permission ?? workflow.permission)) {
    return <p className="p-6 text-sm text-text-muted">You do not have access to this screen.</p>;
  }

  // Step bar lists only the steps this user may open.
  const screens = workflow.screens.filter((s) => hasPermission(s.permission ?? workflow.permission));
  const position = screens.indexOf(hit.screen);
  hit.index = position < 0 ? hit.index : position;
  const prev = screens[hit.index - 1];
  const next = screens[hit.index + 1];

  // Group steps under their stage heading, keeping workflow order.
  const stages: Array<{ stage: string; items: Array<{ i: number; title: string; path: string }> }> = [];
  screens.forEach((s, i) => {
    let group = stages[stages.length - 1];
    if (!group || group.stage !== s.stage) {
      group = { stage: s.stage, items: [] };
      stages.push(group);
    }
    group.items.push({ i, title: s.title, path: screenPath(moduleName, s) });
  });

  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">
          {hit.screen.stage} · Step {hit.index + 1} of {screens.length}
        </p>
        <h1 className="text-xl font-bold text-text">{hit.screen.title}</h1>
        <p className="text-sm text-text-muted">{hit.screen.description}</p>
      </div>

      <nav aria-label="Workflow steps" className="overflow-x-auto rounded-xl border border-border bg-surface p-3">
        <div className="flex min-w-max gap-5">
          {stages.map((g) => (
            <div key={g.stage}>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-muted">{g.stage}</p>
              <div className="flex gap-1.5">
                {g.items.map((it) => (
                  <Link
                    key={it.i}
                    to={it.path}
                    aria-current={it.i === hit.index ? 'step' : undefined}
                    className={`flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs transition-colors ${
                      it.i === hit.index
                        ? 'border-primary bg-primary text-primary-foreground'
                        : it.i < hit.index
                          ? 'border-border bg-surface-muted text-text'
                          : 'border-border text-text-muted hover:bg-surface-muted'
                    }`}
                  >
                    <span className="font-semibold">{it.i + 1}</span>
                    {it.title}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      </nav>

      <Suspense fallback={<p className="p-6 text-sm text-text-muted">Loading…</p>}>
        <Panel />
      </Suspense>

      <div className="flex items-center justify-between border-t border-border pt-4 text-sm">
        {prev ? (
          <Link to={screenPath(moduleName, prev)} className="flex items-center gap-1 text-text-muted hover:text-text">
            <ChevronLeft size={16} /> Previous: {prev.title}
          </Link>
        ) : (
          <span />
        )}
        {next ? (
          <Link to={screenPath(moduleName, next)} className="flex items-center gap-1 font-medium text-primary hover:underline">
            Next: {next.title} <ChevronRight size={16} />
          </Link>
        ) : (
          <span />
        )}
      </div>
    </div>
  );
}
