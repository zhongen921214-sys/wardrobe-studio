import { Component, useCallback, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import {
  AlertTriangle,
  CircleHelp,
  Layers,
  RotateCcw,
  Settings,
  Shirt,
  ShoppingBag,
  X,
} from 'lucide-react';
import { ClosetView } from './components/ClosetView';
import { GuidedWalkthroughBar } from './components/GuidedWalkthroughBar';
import { InAppBrowserBanner } from './components/InAppBrowserBanner';
import { InsightsView } from './components/InsightsView';
import { OnboardingModal } from './components/OnboardingModal';
import { OutfitStudioView } from './components/OutfitStudioView';
import { SettingsModal } from './components/SettingsModal';
import { useWardrobe } from './hooks/useWardrobe';
import {
  hasCompletedOnboarding,
  markOnboardingCompleted,
} from './lib/onboardingStorage';
import type { AppTab, ClosetExternalFilter, ClothingItem } from './types/wardrobe';

const TAB_ITEMS: { id: AppTab; label: string; icon: typeof Shirt }[] = [
  { id: 'closet', label: '我的衣櫃', icon: Shirt },
  { id: 'studio', label: '穿搭實驗室', icon: Layers },
  { id: 'insights', label: '購物決策', icon: ShoppingBag },
];

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || '畫面發生未預期的錯誤。',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('電子衣櫥發生錯誤：', error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F7F4] p-6 text-[#242422]">
        <div className="w-full max-w-md rounded-2xl border border-[#E6C5C1] bg-white p-6 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F9ECEA] text-[#A6443E]">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-base font-semibold text-[#242422]">頁面暫時發生錯誤</h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[#75726A]">
            {this.state.message}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E2DC] bg-[#F8F7F4] px-4 py-2 text-xs font-medium text-[#242422] hover:bg-[#EAE6DF]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              嘗試還原畫面
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D4A3E] px-4 py-2 text-xs font-medium text-white hover:bg-[#233B31]"
            >
              重新整理
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export default function App() {
  const wardrobe = useWardrobe();
  const [activeTab, setActiveTab] = useState<AppTab>('closet');
  // 懶載入後保留已造訪分頁的掛載狀態，切換時不重設捲動、篩選與草稿，也不重複解碼圖片
  const [visitedTabs, setVisitedTabs] = useState<Record<AppTab, boolean>>({
    closet: true,
    studio: false,
    insights: false,
  });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);
  const [walkthroughStep, setWalkthroughStep] = useState<number | null>(null);
  const [pendingClosetAction, setPendingClosetAction] = useState<
    'add' | 'photo-import' | null
  >(null);
  const hasCheckedOnboardingRef = useRef(false);

  const [pendingItemToEquip, setPendingItemToEquip] = useState<ClothingItem | null>(null);
  const [closetExternalFilter, setClosetExternalFilter] = useState<ClosetExternalFilter | null>(
    null
  );

  // 首次開啟時（待本機衣櫃初始化完成後）自動彈出完整新手教學
  useEffect(() => {
    if (wardrobe.isLoading || hasCheckedOnboardingRef.current) return;
    hasCheckedOnboardingRef.current = true;
    if (!hasCompletedOnboarding()) {
      setIsOnboardingOpen(true);
    }
  }, [wardrobe.isLoading]);

  const handleSelectTab = useCallback((tab: AppTab) => {
    setActiveTab(tab);
    setVisitedTabs((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
  }, []);

  const handleGoToCloset = useCallback(() => {
    handleSelectTab('closet');
  }, [handleSelectTab]);

  const handleOpenSettings = useCallback(() => {
    setIsSettingsOpen(true);
  }, []);

  const handleCloseSettings = useCallback(() => {
    setIsSettingsOpen(false);
  }, []);

  const handleOpenOnboarding = useCallback(() => {
    setIsSettingsOpen(false);
    setIsOnboardingOpen(true);
  }, []);

  const handleCloseOnboarding = useCallback(() => {
    markOnboardingCompleted();
    setIsOnboardingOpen(false);
  }, []);

  const handleStartDemoTour = useCallback(async () => {
    markOnboardingCompleted();
    if (!wardrobe.hasDemoData) {
      await wardrobe.loadDemoData();
    }
    setIsOnboardingOpen(false);
    handleSelectTab('closet');
    setWalkthroughStep(0);
  }, [handleSelectTab, wardrobe]);

  const handleStartAddItemFromOnboarding = useCallback(() => {
    markOnboardingCompleted();
    setIsOnboardingOpen(false);
    handleSelectTab('closet');
    setPendingClosetAction('add');
  }, [handleSelectTab]);

  const handleStartPhotoImportFromOnboarding = useCallback(() => {
    markOnboardingCompleted();
    setIsOnboardingOpen(false);
    handleSelectTab('closet');
    setPendingClosetAction('photo-import');
  }, [handleSelectTab]);

  const handleConsumeClosetAction = useCallback(() => {
    setPendingClosetAction(null);
  }, []);

  const handleFinishWalkthrough = useCallback(() => {
    setWalkthroughStep(null);
  }, []);

  const handleWearInStudio = useCallback(
    (item: ClothingItem) => {
      setPendingItemToEquip(item);
      handleSelectTab('studio');
    },
    [handleSelectTab]
  );

  const handleConsumePendingItem = useCallback(() => {
    setPendingItemToEquip(null);
  }, []);

  const handleFilterCloset = useCallback(
    (filter: ClosetExternalFilter) => {
      setClosetExternalFilter(filter);
      handleSelectTab('closet');
    },
    [handleSelectTab]
  );

  const handleConsumeExternalFilter = useCallback(() => {
    setClosetExternalFilter(null);
  }, []);

  const needsBackupReminder = !wardrobe.storagePersisted && wardrobe.userItemCount > 0;
  const showSettingsIndicator = wardrobe.hasDemoData || needsBackupReminder;
  const indicatorLabel = needsBackupReminder
    ? '（建議備份本機資料）'
    : wardrobe.hasDemoData
      ? '（目前含示範資料）'
      : '';

  return (
    <AppErrorBoundary>
      <div className="min-h-screen bg-[#F8F7F4] text-[#242422]">
        <InAppBrowserBanner />

        <div className="flex min-h-screen flex-col">
          {/* Responsive Sticky Header */}
          <header className="pt-safe sticky top-0 z-30 border-b border-[#E5E2DC] bg-[#F8F7F4]/98">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
              <div className="min-w-0 shrink">
                <div className="flex items-center gap-2">
                  <h1 className="truncate text-base font-semibold tracking-tight text-[#242422] sm:text-lg">
                    個人電子衣櫥
                  </h1>
                  <span className="hidden text-[11px] font-normal tracking-wide text-[#75726A] lg:inline">
                    Wardrobe Studio
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-[#75726A]">
                  {wardrobe.isLoading
                    ? '正在讀取本機衣櫃...'
                    : `共 ${wardrobe.items.length} 件單品・${wardrobe.outfits.length} 套穿搭`}
                </p>
              </div>

              {/* Desktop / Half-Screen Segmented Navigation (md+) */}
              <nav
                aria-label="主功能導覽"
                className="hidden items-center gap-1 rounded-full border border-[#E5E2DC] bg-[#EFEDE8] p-1 md:flex"
              >
                {TAB_ITEMS.map(({ id, label, icon: Icon }) => {
                  const isActive = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleSelectTab(id)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors lg:px-4 ${
                        isActive
                          ? 'bg-white text-[#2D4A3E] shadow-xs'
                          : 'text-[#6E6D68] hover:text-[#242422]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" strokeWidth={isActive ? 2.2 : 1.9} />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </nav>

              <div className="flex shrink-0 items-center gap-2">
                {wardrobe.hasDemoData && !wardrobe.isLoading && (
                  <button
                    type="button"
                    onClick={handleOpenSettings}
                    className="hidden rounded-full border border-[#E5E2DC] bg-[#EAE6DF] px-2.5 py-1 text-[11px] font-medium text-[#57544E] transition-colors hover:bg-[#E0DBD2] xl:inline-flex"
                  >
                    含示範資料
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleOpenOnboarding}
                  aria-label="開啟新手教學指南"
                  title="新手教學指南"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E2DC] bg-white px-2.5 py-1.5 text-xs font-medium text-[#242422] transition-colors hover:bg-[#EAE6DF]/60 sm:px-3"
                >
                  <CircleHelp className="h-4 w-4 text-[#2D4A3E]" />
                  <span className="hidden sm:inline">教學</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenSettings}
                  aria-label={`開啟衣櫃設定與備份${indicatorLabel}`}
                  title={indicatorLabel ? `設定與備份 ${indicatorLabel}` : '設定與備份'}
                  className="relative inline-flex items-center gap-1.5 rounded-xl border border-[#E5E2DC] bg-white px-3 py-1.5 text-xs font-medium text-[#242422] transition-colors hover:bg-[#EAE6DF]/60"
                >
                  <Settings className="h-4 w-4 text-[#2D4A3E]" />
                  <span>設定</span>
                  {showSettingsIndicator && (
                    <>
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 rounded-full ${
                          needsBackupReminder ? 'bg-[#C27D38]' : 'bg-[#2D4A3E]'
                        }`}
                      />
                      <span className="sr-only">{indicatorLabel}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </header>

          {/* Global Dismissible Error Banner */}
          {wardrobe.error && (
            <div className="mx-auto w-full max-w-7xl px-4 pt-3 sm:px-6">
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-[#E6C5C1] bg-[#F9ECEA] px-3.5 py-3 text-xs leading-relaxed text-[#A6443E]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 flex-1">{wardrobe.error}</span>
                <button
                  type="button"
                  onClick={wardrobe.clearError}
                  aria-label="關閉錯誤訊息"
                  className="shrink-0 rounded-md p-0.5 text-[#A6443E]/80 transition-colors hover:bg-[#A6443E]/10 hover:text-[#A6443E]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Keep-Alive Tab Content */}
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-4 pb-24 sm:px-6 md:pb-10">
            {walkthroughStep !== null && (
              <GuidedWalkthroughBar
                step={walkthroughStep}
                activeTab={activeTab}
                onSelectTab={handleSelectTab}
                onStepChange={setWalkthroughStep}
                onOpenSettings={handleOpenSettings}
                onFinish={handleFinishWalkthrough}
              />
            )}

            <section
              aria-label="我的衣櫃"
              hidden={activeTab !== 'closet'}
              className={activeTab === 'closet' ? 'block' : 'hidden'}
            >
              <ClosetView
                items={wardrobe.items}
                itemById={wardrobe.itemById}
                needsWashCount={wardrobe.needsWashCount}
                isLoading={wardrobe.isLoading}
                hasDemoData={wardrobe.hasDemoData}
                onAddItem={wardrobe.addItem}
                onUpdateItem={wardrobe.updateItem}
                onDeleteItem={wardrobe.deleteItem}
                onToggleWash={wardrobe.toggleWash}
                onDuplicateItem={wardrobe.duplicateItem}
                onWearInStudio={handleWearInStudio}
                getItemFullImage={wardrobe.getItemFullImage}
                externalFilter={closetExternalFilter}
                onConsumeExternalFilter={handleConsumeExternalFilter}
                onLoadDemo={wardrobe.loadDemoData}
                pendingAction={pendingClosetAction}
                onConsumePendingAction={handleConsumeClosetAction}
                onOpenOnboarding={handleOpenOnboarding}
              />
            </section>

            {visitedTabs.studio && (
              <section
                aria-label="穿搭實驗室"
                hidden={activeTab !== 'studio'}
                className={activeTab === 'studio' ? 'block' : 'hidden'}
              >
                <OutfitStudioView
                  items={wardrobe.items}
                  outfits={wardrobe.outfits}
                  itemById={wardrobe.itemById}
                  onSaveOutfit={wardrobe.saveOutfit}
                  onUpdateOutfit={wardrobe.updateOutfit}
                  onDeleteOutfit={wardrobe.deleteOutfit}
                  onLogOutfitWear={wardrobe.logOutfitWorn}
                  getItemFullImage={wardrobe.getItemFullImage}
                  pendingItemToEquip={pendingItemToEquip}
                  onConsumePendingItem={handleConsumePendingItem}
                  isActive={activeTab === 'studio'}
                  onGoToCloset={handleGoToCloset}
                  onLoadDemo={wardrobe.loadDemoData}
                />
              </section>
            )}

            {visitedTabs.insights && (
              <section
                aria-label="購物決策"
                hidden={activeTab !== 'insights'}
                className={activeTab === 'insights' ? 'block' : 'hidden'}
              >
                <InsightsView
                  items={wardrobe.items}
                  outfits={wardrobe.outfits}
                  itemById={wardrobe.itemById}
                  onGoToCloset={handleGoToCloset}
                  onLoadDemo={wardrobe.loadDemoData}
                  onFilterCloset={handleFilterCloset}
                  onSelectItemInStudio={handleWearInStudio}
                />
              </section>
            )}
          </main>
        </div>

        {/* Mobile Bottom 3-Tab Navigation Bar (<768px) */}
        <nav
          aria-label="行動版主功能導覽"
          className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-[#E5E2DC] bg-[#F8F7F4]/98 md:hidden"
        >
          <div className="mx-auto grid max-w-lg grid-cols-3">
            {TAB_ITEMS.map(({ id, label, icon: Icon }) => {
              const isActive = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelectTab(id)}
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
          onClose={handleCloseSettings}
          items={wardrobe.items}
          outfits={wardrobe.outfits}
          userItemCount={wardrobe.userItemCount}
          demoItemCount={wardrobe.demoItemCount}
          hasDemoData={wardrobe.hasDemoData}
          storagePersisted={wardrobe.storagePersisted}
          storageEstimate={wardrobe.storageEstimate}
          onLoadDemoData={wardrobe.loadDemoData}
          onClearDemoData={wardrobe.clearDemoData}
          onExportJson={wardrobe.exportJsonAsync}
          onImportJson={wardrobe.importJson}
          onPreviewBackup={wardrobe.previewBackup}
          onOpenOnboarding={handleOpenOnboarding}
        />

        {/* First-Time & On-Demand Interactive Onboarding Guide */}
        <OnboardingModal
          isOpen={isOnboardingOpen}
          hasDemoData={wardrobe.hasDemoData}
          userItemCount={wardrobe.userItemCount}
          onClose={handleCloseOnboarding}
          onStartDemoTour={handleStartDemoTour}
          onStartAddItem={handleStartAddItemFromOnboarding}
          onStartPhotoImport={handleStartPhotoImportFromOnboarding}
        />
      </div>
    </AppErrorBoundary>
  );
}
