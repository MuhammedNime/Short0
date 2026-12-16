import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { StudioHomeHub } from './components/StudioHomeHub';
import { CreateSeriesPage } from './components/series/CreateSeriesPage';
import { startGlobalSeriesJobWatcher } from './services/backgroundSeriesSync';
import { ProjectWorkspaceType, SlideType, VIRAL_GAME_OPTIONS, WORKSPACE_TYPES } from './types/quiz';
import { isAndroidNativeApp } from './utils/nativeDownload';

const loadApp = () => import('./App');
const loadSeriesDashboardPage = () => import('./components/series/SeriesDashboardPage');
const loadInteractiveChallengePage = () => import('./components/InteractiveChallengePage');

const LazyApp = lazy(loadApp);
const LazySeriesDashboardPage = lazy(() =>
  loadSeriesDashboardPage().then((m) => ({ default: m.SeriesDashboardPage }))
);
const LazyInteractiveChallengePage = lazy(() =>
  loadInteractiveChallengePage().then((m) => ({ default: m.InteractiveChallengePage }))
);

const RouteLoadingFallback: React.FC<{ label?: string }> = ({
  label = 'جارٍ تحميل الاستوديو...',
}) => (
  <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-3 bg-[#0c0c0c] text-[#EDD6A2] p-4">
    <Loader2 className="w-6 h-6 animate-spin text-[#00B050]" />
    <p className="text-xs font-bold opacity-85">{label}</p>
  </div>
);

export type ParsedRoute =
  | { view: 'hub' }
  | {
      view: 'studio';
      projectId?: string;
      workspaceType?: ProjectWorkspaceType;
      gameSlideType?: SlideType;
      returnSeriesId?: string;
    }
  | { view: 'create' }
  | { view: 'series'; seriesId: string }
  | { view: 'challenge'; token: string };

function getNormalizedBasePath(): string {
  const base = (import.meta.env.BASE_URL || '/').trim();
  if (!base || base === '/' || base === './') return '';
  return base.endsWith('/') ? base.slice(0, -1) : base;
}

export function parseStudioRoute(pathname: string, search: string): ParsedRoute {
  const params = new URLSearchParams(search);
  if (!isAndroidNativeApp() && params.get('apk_login') === '1') {
    return { view: 'studio' };
  }

  const base = getNormalizedBasePath();
  let rel = pathname || '/';
  if (base && rel.startsWith(base)) {
    rel = rel.slice(base.length) || '/';
  }
  if (!rel.startsWith('/')) rel = `/${rel}`;
  if (rel.length > 1 && rel.endsWith('/')) {
    rel = rel.slice(0, -1);
  }

  const challengeQueryToken = params.get('challenge') || params.get('c');
  if (rel === '/challenge' || (challengeQueryToken && challengeQueryToken.trim().length > 0)) {
    return { view: 'challenge', token: (challengeQueryToken || '').trim() };
  }

  if (rel === '/create') {
    return { view: 'create' };
  }

  const seriesMatch = rel.match(/^\/series\/([^/]+)$/);
  if (seriesMatch) {
    return { view: 'series', seriesId: decodeURIComponent(seriesMatch[1]) };
  }

  if (rel === '/' || rel === '/hub') {
    return { view: 'hub' };
  }

  const wsMatch = rel.match(/^\/workspace\/([^/]+)$/);
  if (wsMatch) {
    const candidate = decodeURIComponent(wsMatch[1]) as ProjectWorkspaceType;
    const valid = WORKSPACE_TYPES.some((w) => w.id === candidate);
    const gameParam = params.get('game') as SlideType | null;
    const validGame =
      gameParam && VIRAL_GAME_OPTIONS.some((g) => g.id === gameParam) ? gameParam : undefined;
    return {
      view: 'studio',
      workspaceType: valid ? candidate : undefined,
      gameSlideType: validGame,
      returnSeriesId: params.get('seriesId') || undefined,
    };
  }

  if (rel === '/advanced') {
    return {
      view: 'studio',
      returnSeriesId: params.get('seriesId') || undefined,
    };
  }

  const advancedMatch = rel.match(/^\/advanced\/([^/]+)$/);
  if (advancedMatch) {
    return {
      view: 'studio',
      projectId: decodeURIComponent(advancedMatch[1]),
      returnSeriesId: params.get('seriesId') || undefined,
    };
  }

  return { view: 'hub' };
}

export function buildAbsoluteStudioHref(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const base = getNormalizedBasePath();
  return `${base}${normalized}`;
}

export const StudioRouter: React.FC = () => {
  const [locationTick, setLocationTick] = useState(0);

  useEffect(() => {
    const onPopState = () => setLocationTick((n) => n + 1);
    window.addEventListener('popstate', onPopState);
    const stopWatcher = startGlobalSeriesJobWatcher();

    return () => {
      window.removeEventListener('popstate', onPopState);
      stopWatcher();
    };
  }, []);

  const navigate = useCallback((path: string) => {
    const href = buildAbsoluteStudioHref(path);
    if (window.location.protocol === 'file:') {
      window.location.hash = `#${path}`;
      setLocationTick((n) => n + 1);
      return;
    }
    window.history.pushState({}, '', href);
    setLocationTick((n) => n + 1);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const currentPath =
    typeof window !== 'undefined'
      ? window.location.protocol === 'file:' && window.location.hash.startsWith('#/')
        ? window.location.hash.slice(1).split('?')[0]
        : window.location.pathname
      : '/';

  const currentSearch =
    typeof window !== 'undefined'
      ? window.location.protocol === 'file:' && window.location.hash.includes('?')
        ? `?${window.location.hash.split('?')[1]}`
        : window.location.search
      : '';

  void locationTick;
  const route = parseStudioRoute(currentPath, currentSearch);

  if (route.view === 'hub') {
    return <StudioHomeHub onNavigate={navigate} />;
  }

  if (route.view === 'challenge') {
    return (
      <Suspense fallback={<RouteLoadingFallback label="جارٍ فتح التحدي التفاعلي..." />}>
        <LazyInteractiveChallengePage
          encodedToken={route.token}
          onNavigateHome={() => navigate('/')}
        />
      </Suspense>
    );
  }

  if (route.view === 'series') {
    return (
      <Suspense fallback={<RouteLoadingFallback label="جارٍ فتح لوحة السلسلة..." />}>
        <LazySeriesDashboardPage seriesId={route.seriesId} onNavigate={navigate} />
      </Suspense>
    );
  }

  if (route.view === 'create') {
    return <CreateSeriesPage onNavigate={navigate} />;
  }

  return (
    <Suspense fallback={<RouteLoadingFallback label="جارٍ تحميل استوديو المشروع..." />}>
      <LazyApp
        initialProjectId={route.projectId}
        initialWorkspaceType={route.workspaceType}
        initialGameSlideType={route.gameSlideType}
        returnSeriesId={route.returnSeriesId}
        returnLabel={route.returnSeriesId ? 'العودة للسلسلة' : 'البوابة'}
        onBackToStudio={
          route.returnSeriesId
            ? () => navigate(`/series/${encodeURIComponent(route.returnSeriesId!)}`)
            : () => navigate('/')
        }
        onOpenSeriesStudio={() => navigate('/create')}
      />
    </Suspense>
  );
};
