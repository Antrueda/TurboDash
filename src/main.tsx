import { Component, type ErrorInfo, type ReactNode } from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface StartupBoundaryProps {
  children: ReactNode;
}

interface StartupBoundaryState {
  errorMessage: string | null;
}

class StartupBoundary extends Component<StartupBoundaryProps, StartupBoundaryState> {
  state: StartupBoundaryState = { errorMessage: null };

  static getDerivedStateFromError(error: unknown): StartupBoundaryState {
    return {
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[TurboDash] Error while rendering the app:', error, info.componentStack);
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <main className="min-h-full w-full bg-slate-950 p-6 text-white grid place-items-center">
          <section className="w-full max-w-xl rounded-2xl border border-rose-400/50 bg-slate-900 p-6 space-y-3">
            <h1 className="text-xl font-black text-rose-300">Turbo Pista no pudo iniciar</h1>
            <p className="text-sm text-slate-300">
              Se produjo un error al cargar la interfaz. El detalle técnico aparece abajo.
            </p>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-950 p-3 text-xs text-rose-200">
              {this.state.errorMessage}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-orange-500 px-4 py-2 font-bold text-white hover:bg-orange-400"
            >
              Recargar juego
            </button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

const root = document.getElementById('root');
if (!root) throw new Error('No se encontró el contenedor raíz #root');

createRoot(root).render(
  <StartupBoundary>
    <App />
  </StartupBoundary>,
);
