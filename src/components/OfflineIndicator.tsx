import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export const OfflineIndicator: React.FC = () => {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 right-4 sm:right-auto z-50 flex items-center gap-2.5 rounded-2xl bg-amber-950/90 border border-amber-400/40 backdrop-blur-md px-4 py-3 text-xs font-medium text-amber-100 shadow-xl"
    >
      <WifiOff className="w-4 h-4 text-amber-300 shrink-0" />
      <span>İnternet bağlantınız kesildi. Bağlantı geri geldiğinde oda otomatik senkronize edilecek.</span>
    </div>
  );
};
