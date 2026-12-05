import React, { useState, useEffect } from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import { APP_VERSION } from '../config/version';

export const forceAppUpdate = async () => {
  try {
    if (typeof caches !== 'undefined') {
      const names = await caches.keys();
      await Promise.all(names.map((name) => caches.delete(name)));
    }
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((r) => r.unregister()));
    }
    localStorage.setItem('bertuol_forced_update_ts', String(Date.now()));
  } catch (err) {
    console.warn('Erro ao limpar caches:', err);
  }
  window.location.href = `${window.location.pathname}?v=${Date.now()}&clear_cache=1`;
};

export const AppUpdateBanner: React.FC = () => {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.addEventListener('bertuol_pwa_update_available', () => {
        setUpdateAvailable(true);
      });

      (window as any).triggerAppUpdate = () => setUpdateAvailable(true);

      const checkInterval = setInterval(async () => {
        try {
          const res = await fetch(`/index.html?check_ver=${Date.now()}`, { cache: 'no-store' });
          if (res.ok) {
            const html = await res.text();
            if (html && !html.includes(APP_VERSION) && html.includes('Bertuol')) {
              setUpdateAvailable(true);
            }
          }
        } catch {}
      }, 20 * 60 * 1000);

      return () => clearInterval(checkInterval);
    }
  }, []);

  const handleUpdateClick = async () => {
    setIsUpdating(true);
    await forceAppUpdate();
  };

  if (!updateAvailable) return null;

  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-9999 w-[92%] max-w-lg bg-gradient-to-r from-slate-900 via-[#147A80] to-slate-900 text-white p-3.5 rounded-2xl shadow-2xl border border-teal-300/40 flex items-center justify-between gap-3 animate-in slide-in-from-top-4 duration-300">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-10 h-10 rounded-xl bg-white/10 backdrop-blur-md border border-white/20 flex items-center justify-center text-teal-200 shrink-0">
          <Sparkles className="w-5 h-5 animate-pulse" />
        </div>
        <div className="min-w-0">
          <h4 className="text-xs sm:text-sm font-bold tracking-tight text-white truncate">
            Nova Versão Disponível ({APP_VERSION})
          </h4>
          <p className="text-[11px] text-teal-100 truncate">
            Correções recentes prontas para aplicação.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          disabled={isUpdating}
          onClick={handleUpdateClick}
          className="px-3.5 py-2 rounded-xl bg-white hover:bg-teal-50 text-[#147A80] font-bold text-xs transition-colors shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isUpdating ? 'animate-spin' : ''}`} />
          <span>{isUpdating ? 'Atualizando...' : 'Atualizar Agora'}</span>
        </button>

        <button
          type="button"
          onClick={() => setUpdateAvailable(false)}
          className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition-colors cursor-pointer"
          title="Fechar aviso"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
