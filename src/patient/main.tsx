import React from 'react';
import ReactDOM from 'react-dom/client';
import { PatientApp } from './PatientApp';
import { HeadsUpNotification } from '../components/HeadsUpNotification';
import '../index.css';

import { registerSW } from 'virtual:pwa-register';
import { APP_VERSION } from '../config/version';
import { installAuthFetchInterceptor } from '../services/authSession';

installAuthFetchInterceptor();

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  try {
    registerSW({
      immediate: true,
      onNeedRefresh() {
        console.info('[PWA Paciente] Nova versão disponível em segundo plano; será ativada no próximo recarregamento.');
      },
      onRegisterError(error) {
        console.warn('Falha no registro do Service Worker do Paciente:', error);
      },
    });

    const storedVersion = localStorage.getItem('bertuol_patient_pwa_version');
    if (storedVersion && storedVersion !== APP_VERSION) {
      if ('caches' in window) {
        caches.keys().then((names) => {
          names.forEach((name) => caches.delete(name));
        });
      }
    }
    localStorage.setItem('bertuol_patient_pwa_version', APP_VERSION);
  } catch (err) {
    console.warn('Fallback SW registration:', err);
    navigator.serviceWorker.register('/sw.js').catch((e) => console.warn(e));
  }
}

if (typeof window !== 'undefined') {
  const currentWindow = window as Window;
  currentWindow.addEventListener('unhandledrejection', (event) => {
    if (
      event.reason &&
      (event.reason.name === 'ChunkLoadError' ||
        String(event.reason).includes('Failed to fetch dynamically imported module') ||
        String(event.reason).includes('Loading chunk'))
    ) {
      console.warn('ChunkLoadError no portal do paciente. Limpando caches e recarregando...');
      if (typeof caches !== 'undefined') {
        caches
          .keys()
          .then((names) => Promise.all(names.map((name) => caches.delete(name))))
          .then(() => currentWindow.location.reload());
      } else {
        currentWindow.location.reload();
      }
    }
  });
}

const rootElement = document.getElementById('patient-root');

if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <PatientApp />
      <HeadsUpNotification />
    </React.StrictMode>
  );
}
