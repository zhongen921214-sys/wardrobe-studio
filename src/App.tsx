import { useState } from 'react';
import {
  AlertTriangle,
  Layers,
  Settings,
  Shirt,
  ShoppingBag,
} from 'lucide-react';
import { ClosetView } from './components/ClosetView';
import { InAppBrowserBanner } from './components/InAppBrowserBanner';
import { InsightsView } from './components/InsightsView';
import { OutfitStudioView } from './components/OutfitStudioView';
import { SettingsModal } from './components/SettingsModal';
import { useWardrobe } from './hooks/useWardrobe';
import type { AppTab } from './types/wardrobe';

const TAB_ITEMS: { id: AppTab; label: string; icon: typeof Shirt }[] = [
  { id: 'closet', label: '我的衣櫃', icon: Shirt },
  { id: 'studio', label: '穿搭實驗室', icon: Layers },
  { id: 'insights', label: '購物決策', icon: ShoppingBag },
];

export default function App() {
  const wardrobe = useWardrobe();
  const [activeTab, setActiveTab] = useState<AppTab>('closet');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const needsBackupReminder = !wardrobe.storagePersisted && wardrobe.userItemCount > 0;
  const showSettingsIndicator = wardrobe.hasDemoData || needsBackupReminder;

  return (
    <div className="min-h-screen bg-[#F8F7F4] text-[#242422]">
      <InAppBrowserBanner />

      <div className="mx-auto flex min-h-screen max-w-[480px] flex-col bg-[#F8F7F4]">
        {/* Minimal Sticky Header */}
        <header className="pt-safe sticky top-0 z-30 border-b border-[#E8E5DE] bg-[#F8F7F4]/95 px-4 py-3 backdrop-blur-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-base font-semibold tracking-tight text-[#242422]">
                  個人電子衣櫥
                </h1>
                <span className="hidden text-[11px] font-normal tracking-wide text-[#75726A] sm:inline">
                  Wardrobe Studio
                </span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-[#75726A]">
                {wardrobe.isLoading
                  ? '正在讀取本機衣櫃...'
                  : `共 ${wardrobe.items.length} 件單品・${wardrobe.outfits.length} 套穿搭`}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {wardrobe.hasDemoData && !wardrobe.isLoading && (
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(true)}
                  className="rounded-full border border-[#E5E2DC] bg-[#EAE6DF] px-2.5 py-1 text-[11px] font-medium text-[#57544E] transition-colors hover:bg-[#E0DBD2]"
                >
                  含示範資料
                </button>
              )}

              <button
                type="button"
                onClick={() => setIsSettingsOpen(true)}
                aria-label="開啟衣櫃設定與備份"
                className="relative inline-flex items-center gap-1.5 rounded-xl border border-[#E8E5DE] bg-white px-3 py-1.5 text-xs font-medium text-[#242422] transition-colors hover:bg-[#EAE6DF]/60"
              >
                <Settings className="h-4 w-4 text-[#2D4A3E]" />
                <span>設定</span>
                {showSettingsIndicator && (
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 rounded-full ${
                      needsBackupReminder ? 'bg-[#C27D38]' : 'bg-[#2D4A3E]'
                    }`}
                  />
                )}
              </button>
            </div>
          </div>
        </header>

        {/* Global Error Banner */}
        {wardrobe.error && (
          <div className="px-4 pt-3">
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-[#E6C5C1] bg-[#F9ECEA] px-3.5 py-3 text-xs leading-relaxed text-[#A6443E]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{wardrobe.error}</span>
            </div>
          </div>
        )}

        {/* Active Tab Content */}
        <main className="flex-1 px-4 pt-4 pb-24">
          {activeTab === 'closet' && (
            <ClosetView
              items={wardrobe.items}
              isLoading={wardrobe.isLoading}
              hasDemoData={wardrobe.hasDemoData}
              onAddItem={wardrobe.addItem}
              onUpdateItem={wardrobe.updateItem}
              onDeleteItem={wardrobe.deleteItem}
              onToggleWash={wardrobe.toggleWash}
              onLoadDemo={wardrobe.loadDemoData}
            />
          )}

          {activeTab === 'studio' && (
            <OutfitStudioView
              items={wardrobe.items}
              outfits={wardrobe.outfits}
              onSaveOutfit={wardrobe.saveOutfit}
              onDeleteOutfit={wardrobe.deleteOutfit}
              onGoToCloset={() => setActiveTab('closet')}
              onLoadDemo={wardrobe.loadDemoData}
            />
          )}

          {activeTab === 'insights' && (
            <InsightsView
              items={wardrobe.items}
              onGoToCloset={() => setActiveTab('closet')}
              onLoadDemo={wardrobe.loadDemoData}
            />
          )}
        </main>
      </div>

      {/* Bottom 3-Tab Navigation Bar */}
      <nav
        aria-label="主功能導覽"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-[#E8E5DE] bg-[#F8F7F4]/95 backdrop-blur-md"
      >
        <div className="mx-auto grid max-w-[480px] grid-cols-3">
          {TAB_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition-colors ${
                  isActive ? 'text-[#2D4A3E]' : 'text-[#75726A] hover:text-[#242422]'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 h-0.5 w-10 rounded-full bg-[#2D4A3E]"
                  />
                )}
                <Icon
                  className={`h-5 w-5 transition-transform ${
                    isActive ? 'scale-105 text-[#2D4A3E]' : 'text-[#75726A]'
                  }`}
                  strokeWidth={isActive ? 2.2 : 1.8}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Settings & Backup Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        items={wardrobe.items}
        outfits={wardrobe.outfits}
        userItemCount={wardrobe.userItemCount}
        demoItemCount={wardrobe.demoItemCount}
        hasDemoData={wardrobe.hasDemoData}
        storagePersisted={wardrobe.storagePersisted}
        onLoadDemoData={wardrobe.loadDemoData}
        onClearDemoData={wardrobe.clearDemoData}
        onExportJson={wardrobe.exportJson}
        onImportJson={wardrobe.importJson}
      />
    </div>
  );
}
