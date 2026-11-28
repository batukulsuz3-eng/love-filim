import React, { useState } from 'react';
import { Camera, Check, Heart, History, Save, Star, User as UserIcon, X } from 'lucide-react';
import type { SavedMediaEntry, UserPrivateProfile, UserPublicProfile } from '../types/lovesync';
import { uploadUserAvatar } from '../services/roomService';

interface ProfileModalProps {
  profile: UserPublicProfile;
  privateProfile: UserPrivateProfile | null;
  isDemoMode: boolean;
  onSaveProfile: (patch: {
    displayName: string;
    shortMessage: string;
    photoURL: string;
  }) => Promise<void>;
  onSelectSavedMedia?: (item: SavedMediaEntry) => void;
  onClose: () => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  profile,
  privateProfile,
  isDemoMode,
  onSaveProfile,
  onSelectSavedMedia,
  onClose,
}) => {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [shortMessage, setShortMessage] = useState(profile.shortMessage || '');
  const [photoURL, setPhotoURL] = useState(profile.photoURL || '');
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [tab, setTab] = useState<'profile' | 'favorites' | 'history'>('profile');

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (isDemoMode) {
      const localUrl = URL.createObjectURL(file);
      setPhotoURL(localUrl);
      return;
    }
    setUploadingPhoto(true);
    try {
      const url = await uploadUserAvatar(profile.uid, file);
      setPhotoURL(url);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveProfile({
        displayName: displayName.trim() || 'Kullanıcı',
        shortMessage: shortMessage.trim(),
        photoURL: photoURL.trim(),
      });
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2200);
    } finally {
      setSaving(false);
    }
  };

  const favorites = privateProfile?.favorites ?? [];
  const watchHistory = privateProfile?.watchHistory ?? [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Profil ve Geçmiş"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
    >
      <div className="glass-panel max-w-lg w-full rounded-3xl p-6 space-y-5 max-h-[88dvh] flex flex-col">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <UserIcon className="w-5 h-5 text-sky-300" />
            <h2 className="font-display text-lg font-bold text-white">Profilim & Anılar</h2>
          </div>
          <button
            type="button"
            aria-label="Kapat"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-white/10 text-slate-300 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Bar */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#030b20]/80 border border-sky-400/20">
          <button
            type="button"
            onClick={() => setTab('profile')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'profile' ? 'bg-sky-400 text-slate-950' : 'text-sky-100 hover:bg-white/5'
            }`}
          >
            Profil
          </button>
          <button
            type="button"
            onClick={() => setTab('favorites')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'favorites' ? 'bg-sky-400 text-slate-950' : 'text-sky-100 hover:bg-white/5'
            }`}
          >
            Favoriler ({favorites.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'history' ? 'bg-sky-400 text-slate-950' : 'text-sky-100 hover:bg-white/5'
            }`}
          >
            İzlenenler ({watchHistory.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar pr-1">
          {tab === 'profile' && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex items-center gap-4">
                <div className="relative">
                  {photoURL ? (
                    <img
                      src={photoURL}
                      alt={displayName}
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 rounded-2xl object-cover border-2 border-sky-400/45"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-2xl bg-sky-500/20 border-2 border-sky-400/40 flex items-center justify-center text-xl font-bold text-sky-200">
                      {displayName.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <label
                    aria-label="Profil fotoğrafı yükle"
                    className="absolute -bottom-1.5 -right-1.5 w-8 h-8 rounded-full bg-sky-400 hover:bg-sky-300 text-slate-950 flex items-center justify-center cursor-pointer shadow-lg"
                  >
                    <Camera className="w-4 h-4" />
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handlePhotoUpload}
                    />
                  </label>
                </div>

                <div className="text-xs text-slate-300 space-y-1">
                  <p className="font-semibold text-white">Profil Fotoğrafı</p>
                  <p>{uploadingPhoto ? 'Fotoğraf yükleniyor...' : 'Cihazından seç veya aşağıya bağlantı ekle'}</p>
                </div>
              </div>

              <div>
                <label htmlFor="prof-name" className="block text-xs font-medium text-sky-200 mb-1.5">
                  Kullanıcı Adı
                </label>
                <input
                  id="prof-name"
                  type="text"
                  maxLength={64}
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#030b20]/90 border border-sky-400/25 focus:border-sky-300 focus:outline-none text-sm text-white"
                />
              </div>

              <div>
                <label htmlFor="prof-msg" className="block text-xs font-medium text-sky-200 mb-1.5">
                  Kısa Durum Mesajı
                </label>
                <input
                  id="prof-msg"
                  type="text"
                  maxLength={140}
                  value={shortMessage}
                  onChange={(e) => setShortMessage(e.target.value)}
                  placeholder="Örn: Bu gece seninle film izlemek harika 💙"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#030b20]/90 border border-sky-400/25 focus:border-sky-300 focus:outline-none text-sm text-white"
                />
              </div>

              <div>
                <label htmlFor="prof-photo-url" className="block text-xs font-medium text-sky-200 mb-1.5">
                  Fotoğraf URL (İsteğe Bağlı)
                </label>
                <input
                  id="prof-photo-url"
                  type="url"
                  value={photoURL}
                  onChange={(e) => setPhotoURL(e.target.value)}
                  placeholder="https://..."
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#030b20]/90 border border-sky-400/25 focus:border-sky-300 focus:outline-none text-sm text-white"
                />
              </div>

              <button
                type="submit"
                disabled={saving || uploadingPhoto}
                className="w-full min-h-[46px] rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {savedToast ? (
                  <>
                    <Check className="w-4 h-4" />
                    Kaydedildi
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    {saving ? 'Kaydediliyor...' : 'Profili Güncelle'}
                  </>
                )}
              </button>
            </form>
          )}

          {tab === 'favorites' && (
            <div className="space-y-2">
              {favorites.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-400 space-y-2">
                  <Star className="w-7 h-7 mx-auto text-sky-400/50" />
                  <p>Henüz favori film eklenmedi.</p>
                </div>
              ) : (
                favorites.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-sky-950/45 border border-sky-400/20"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{item.title}</p>
                      <p className="text-xs text-slate-400 uppercase">{item.mediaType}</p>
                    </div>
                    {onSelectSavedMedia && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectSavedMedia(item);
                          onClose();
                        }}
                        className="min-h-[38px] px-3 rounded-xl bg-sky-400 text-slate-950 text-xs font-bold cursor-pointer shrink-0"
                      >
                        Aç
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'history' && (
            <div className="space-y-2">
              {watchHistory.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-400 space-y-2">
                  <History className="w-7 h-7 mx-auto text-sky-400/50" />
                  <p>İzleme geçmişiniz henüz boş.</p>
                </div>
              ) : (
                watchHistory.map((item) => (
                  <div
                    key={`${item.id}-${item.addedAt}`}
                    className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-sky-950/45 border border-sky-400/20"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{item.title}</p>
                      <p className="text-xs text-slate-400 flex items-center gap-1.5">
                        <Heart className="w-3 h-3 text-sky-300" />
                        <span>{new Date(item.addedAt).toLocaleDateString('tr-TR')}</span>
                      </p>
                    </div>
                    {onSelectSavedMedia && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectSavedMedia(item);
                          onClose();
                        }}
                        className="min-h-[38px] px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 text-sky-100 text-xs font-semibold cursor-pointer shrink-0"
                      >
                        Tekrar İzle
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
