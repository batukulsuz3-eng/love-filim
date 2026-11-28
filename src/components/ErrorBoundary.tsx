import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { reportGuardianIncident } from '../services/guardianClient';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let friendly = 'Beklenmeyen bir ekran hatası oluştu.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && typeof parsed.error === 'string') {
        if (parsed.error.includes('Missing or insufficient permissions')) {
          friendly = 'Bu odaya veya veriye erişim yetkiniz doğrulanamadı. Lütfen oturumunuzu yenileyin.';
        } else if (parsed.error.includes('Quota exceeded')) {
          friendly = 'Günlük veritabanı kullanım limiti doldu. Kota yarın sıfırlanacaktır.';
        } else {
          friendly = 'Bağlantı sırasında bir sorun oluştu. Sayfayı yenileyerek tekrar deneyin.';
        }
      }
    } catch {
      if (error.message) {
        friendly = error.message;
      }
    }
    return { hasError: true, message: friendly };
  }

  componentDidCatch(error: Error) {
    console.error('LOVE SYNC ErrorBoundary caught:', error);
    reportGuardianIncident('react-boundary', error, {
      severity: 'critical',
      title: 'React Arayüz Render Hatası',
    }).catch(() => {});
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh flex items-center justify-center p-6 bg-[#03091a] text-slate-100">
          <div className="glass-panel max-w-md w-full rounded-3xl p-8 text-center space-y-5">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <div className="space-y-2">
              <h1 className="font-display text-2xl font-bold text-white">Bağlantı Kesintisi</h1>
              <p className="text-sm text-slate-300 leading-relaxed">{this.state.message}</p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Yeniden Yükle
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
