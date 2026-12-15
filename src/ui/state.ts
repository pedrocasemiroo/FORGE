import { createContext, type ComponentChildren } from 'preact';
import { useCallback, useContext, useEffect, useRef, useState } from 'preact/hooks';
import type { Repo } from '../data/repo';
import type { Engine } from '../data/engine';
import { errorMessage, log } from '../data/log';

export interface AppServices {
  repo: Repo;
  engine: Engine;
  version: string;
}

export const Services = createContext<AppServices>(null as unknown as AppServices);
export const useServices = () => useContext(Services);

/** Revisão global: qualquer gravação no banco dispara re-render das consultas. */
export function useRevision(): number {
  const { engine } = useServices();
  const [rev, setRev] = useState(engine.revision);
  useEffect(() => engine.subscribe(() => setRev(engine.revision)), [engine]);
  return rev;
}

export interface QueryState<T> {
  data: T | undefined;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

/** Consulta assíncrona reativa (recarrega quando os dados mudam). */
export function useQuery<T>(fn: () => Promise<T>, deps: unknown[] = []): QueryState<T> {
  const rev = useRevision();
  const [state, setState] = useState<{ data: T | undefined; loading: boolean; error: string | null }>({ data: undefined, loading: true, error: null });
  const [nonce, setNonce] = useState(0);
  const seq = useRef(0);
  useEffect(() => {
    const id = ++seq.current;
    setState((s) => ({ ...s, loading: true }));
    fn()
      .then((data) => id === seq.current && setState({ data, loading: false, error: null }))
      .catch((e) => {
        log('error', 'query.failed', errorMessage(e));
        if (id === seq.current) setState((s) => ({ ...s, loading: false, error: errorMessage(e) }));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev, nonce, ...deps]);
  return { ...state, reload: useCallback(() => setNonce((n) => n + 1), []) };
}

// ---------------------------------------------------------------- toasts
export interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'err' | 'info';
  action?: { label: string; run: () => void };
}
type ToastFn = (t: Omit<Toast, 'id'>) => void;
let toastSink: ToastFn = () => {};
export const setToastSink = (fn: ToastFn) => (toastSink = fn);
export const toast = (text: string, kind: Toast['kind'] = 'ok', action?: Toast['action']) => toastSink({ text, kind, action });

/** Executa uma ação com feedback de sucesso/erro padronizado. */
export async function act<T>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> {
  try {
    const r = await fn();
    if (ok) toast(ok, 'ok');
    return r;
  } catch (e) {
    toast(errorMessage(e), 'err');
    log('warn', 'action.failed', errorMessage(e));
    return undefined;
  }
}

// ---------------------------------------------------------------- sheets (modais)
export interface SheetSpec {
  id: string;
  title: string;
  render: (close: () => void) => ComponentChildren;
  full?: boolean;
}
type SheetFn = (s: SheetSpec | null) => void;
let sheetSink: SheetFn = () => {};
export const setSheetSink = (fn: SheetFn) => (sheetSink = fn);
export const openSheet = (s: SheetSpec) => sheetSink(s);
export const closeSheet = () => sheetSink(null);

// ---------------------------------------------------------------- rotas (hash)
export interface Route {
  tab: 'hoje' | 'nutricao' | 'treino' | 'evolucao' | 'perfil';
  sub: string;
  params: URLSearchParams;
}

export function parseRoute(hash: string): Route {
  const h = hash.replace(/^#\/?/, '');
  const [path, query] = h.split('?');
  const [tab, ...rest] = path.split('/');
  const tabs: Route['tab'][] = ['hoje', 'nutricao', 'treino', 'evolucao', 'perfil'];
  return { tab: (tabs as string[]).includes(tab) ? (tab as Route['tab']) : 'hoje', sub: rest.join('/'), params: new URLSearchParams(query ?? '') };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const on = () => {
      setRoute(parseRoute(location.hash));
      window.scrollTo(0, 0);
    };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}

export const go = (path: string) => {
  location.hash = `#/${path}`;
};
