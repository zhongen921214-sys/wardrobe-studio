import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eraser,
  Layers,
  Loader2,
  Lock,
  Move,
  Pause,
  Pipette,
  Play,
  ScanSearch,
  ShieldCheck,
  Shirt,
  ShoppingBag,
  Shuffle,
  Sparkles,
  Sun,
  Unlock,
  WashingMachine,
  X,
} from 'lucide-react';

export interface OnboardingModalProps {
  isOpen: boolean;
  hasDemoData: boolean;
  userItemCount: number;
  onClose: () => void;
  onStartDemoTour: () => Promise<void> | void;
  onStartAddItem: () => void;
  onStartPhotoImport: () => void;
}

const STEP_LABELS = [
  { id: 0, short: '快速總覽', title: '30 秒認識個人電子衣櫥' },
  { id: 1, short: '建立衣櫃', title: '兩種超快方式把衣服收進來' },
  { id: 2, short: '穿搭實驗室', title: '人台拖曳疊穿 ＆ 智慧抽籤' },
  { id: 3, short: '購物決策', title: '買新衣前先檢查會不會撞衫' },
  { id: 4, short: '立即開始', title: '選一個最輕鬆的方式起手' },
] as const;

const ASSETS = {
  ootdFull: './onboarding/ootd-full.webp',
  flatlayRaw: './onboarding/flatlay-raw.webp',
  flatlayCalibrated: './onboarding/flatlay-calibrated.webp',
  shirt: './onboarding/garment-shirt.webp',
  jacket: './onboarding/garment-jacket.webp',
  jeans: './onboarding/garment-jeans.webp',
  chinos: './onboarding/garment-chinos.webp',
  sneakers: './onboarding/garment-sneakers.webp',
} as const;

interface DemoOutfitPreset {
  id: string;
  label: string;
  hasJacket: boolean;
  bottom: 'jeans' | 'chinos';
  tag: string;
}

const MINI_OUTFIT_PRESETS: readonly DemoOutfitPreset[] = [
  {
    id: 'street',
    label: '橄欖綠風衣 × 藍襯衫 × 原色丹寧',
    hasJacket: true,
    bottom: 'jeans',
    tag: '微涼通勤',
  },
  {
    id: 'smart-casual',
    label: '牛津藍襯衫 × 卡其長褲 × 小白鞋',
    hasJacket: false,
    bottom: 'chinos',
    tag: '清爽日常',
  },
  {
    id: 'earth-layer',
    label: '橄欖綠風衣 × 藍襯衫 × 卡其長褲',
    hasJacket: true,
    bottom: 'chinos',
    tag: '大地色層次',
  },
];

const OOTD_BOXES = [
  {
    id: 'outerwear',
    label: '外套・橄欖綠風衣',
    style: { left: '30%', top: '24%', width: '39%', height: '44%' },
    badgePos: 'top-1 left-1',
    thumb: ASSETS.jacket,
    status: '已自動擷取',
  },
  {
    id: 'top',
    label: '上衣・純白T恤',
    style: { left: '44%', top: '27%', width: '16%', height: '27%' },
    badgePos: 'bottom-1 right-1',
    thumb: ASSETS.shirt,
    status: '已自動擷取',
  },
  {
    id: 'bottom',
    label: '褲裙・深藍丹寧',
    style: { left: '38%', top: '52%', width: '24%', height: '36%' },
    badgePos: 'top-1 left-1',
    thumb: ASSETS.jeans,
    status: '已自動擷取',
  },
  {
    id: 'shoes',
    label: '鞋款・小白鞋',
    style: { left: '36%', top: '86%', width: '27%', height: '9%' },
    badgePos: '-top-6 right-0',
    thumb: ASSETS.sneakers,
    status: '重複已略過',
  },
] as const;

function MiniMannequinSilhouette() {
  return (
    <svg
      viewBox="0 0 240 420"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full text-[#E3DDD2]"
    >
      <circle cx="120" cy="40" r="20" fill="currentColor" />
      <rect x="112" y="58" width="16" height="16" rx="6" fill="currentColor" />
      <path
        d="M74 88 Q120 72 166 88 L184 166 Q186 174 178 176 Q170 178 166 168 L156 122 L150 212 L90 212 L84 122 L74 168 Q70 178 62 176 Q54 174 56 166 Z"
        fill="currentColor"
      />
      <path
        d="M90 210 L150 210 L148 358 Q148 366 138 366 L132 366 Q124 366 124 358 L122 252 L118 252 L116 358 Q116 366 108 366 L102 366 Q92 366 92 358 Z"
        fill="currentColor"
      />
      <ellipse cx="104" cy="378" rx="17" ry="5.5" fill="currentColor" opacity="0.65" />
      <ellipse cx="136" cy="378" rx="17" ry="5.5" fill="currentColor" opacity="0.65" />
    </svg>
  );
}

/**
 * 關閉時不掛載內部狀態，維持零背景計時器開銷。
 */
export function OnboardingModal(props: OnboardingModalProps) {
  if (!props.isOpen) return null;
  return <OnboardingModalContent {...props} />;
}

function OnboardingModalContent({
  hasDemoData,
  userItemCount,
  onClose,
  onStartDemoTour,
  onStartAddItem,
  onStartPhotoImport,
}: OnboardingModalProps) {
  const [step, setStep] = useState<number>(0);

  // Step 1: 循環高亮三大流程
  const [overviewStage, setOverviewStage] = useState<number>(0);

  // Step 2: 單件拍照示範 vs. 全身穿搭照示範
  const [captureTab, setCaptureTab] = useState<'single' | 'ootd'>('single');
  const [singleStage, setSingleStage] = useState<0 | 1 | 2>(0);
  const [singleAutoPlay, setSingleAutoPlay] = useState<boolean>(true);
  const [ootdActiveBox, setOotdActiveBox] = useState<number>(0);

  // Step 3: 迷你人台互動狀態
  const [outfitPresetIdx, setOutfitPresetIdx] = useState<number>(0);
  const [lockJacket, setLockJacket] = useState<boolean>(false);
  const [showDragHint, setShowDragHint] = useState<boolean>(true);

  // Step 4: 買前檢查互動情境
  const [buyScenario, setBuyScenario] = useState<'duplicate' | 'buy'>('duplicate');

  // Step 5: 載入示範中狀態
  const [launchingDemo, setLaunchingDemo] = useState<boolean>(false);

  const totalSteps = STEP_LABELS.length;
  const isFirst = step === 0;
  const isLast = step === totalSteps - 1;

  // 鎖定背景捲動並於關閉時回復焦點
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    const prevFocus = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.();
    };
  }, []);

  // 鍵盤操作：Esc 關閉、←/→ 切換步驟
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (launchingDemo) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight' && step < totalSteps - 1) {
        e.preventDefault();
        setStep((s) => Math.min(totalSteps - 1, s + 1));
      } else if (e.key === 'ArrowLeft' && step > 0) {
        e.preventDefault();
        setStep((s) => Math.max(0, s - 1));
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [launchingDemo, onClose, step, totalSteps]);

  // Step 1 自動輪播三大核心流程
  useEffect(() => {
    if (step !== 0) return;
    const id = window.setInterval(() => {
      setOverviewStage((prev) => (prev + 1) % 3);
    }, 2600);
    return () => window.clearInterval(id);
  }, [step]);

  // Step 2 動態演示計時器（像迷你循環教學影片）
  useEffect(() => {
    if (step !== 1) return;
    if (captureTab === 'single') {
      if (!singleAutoPlay) return;
      const id = window.setInterval(() => {
        setSingleStage((prev) => ((prev + 1) % 3) as 0 | 1 | 2);
      }, 2600);
      return () => window.clearInterval(id);
    }
    const id = window.setInterval(() => {
      setOotdActiveBox((prev) => (prev + 1) % OOTD_BOXES.length);
    }, 1500);
    return () => window.clearInterval(id);
  }, [step, captureTab, singleAutoPlay]);

  const handleMiniShuffle = useCallback(() => {
    setOutfitPresetIdx((prev) => {
      if (lockJacket) {
        // 鎖定外套時只在「有風衣」的兩套之間切換下身
        return prev === 0 ? 2 : 0;
      }
      return (prev + 1) % MINI_OUTFIT_PRESETS.length;
    });
  }, [lockJacket]);

  const handleTriggerDemoTour = useCallback(async () => {
    if (launchingDemo) return;
    setLaunchingDemo(true);
    try {
      await onStartDemoTour();
    } finally {
      setLaunchingDemo(false);
    }
  }, [launchingDemo, onStartDemoTour]);

  const activePreset = MINI_OUTFIT_PRESETS[outfitPresetIdx];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={() => {
        if (!launchingDemo) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-modal-title"
    >
      <div
        className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-[#F8F7F4] text-[#242422] shadow-2xl sm:max-w-3xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header + Progress Pills */}
        <div className="shrink-0 border-b border-[#E5E2DC] bg-white px-4 pt-4 pb-3 sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF3F0] px-2.5 py-0.5 text-[11px] font-medium text-[#2D4A3E]">
                <Compass className="h-3.5 w-3.5" />
                <span>
                  新手快速上手・第 {step + 1} / {totalSteps} 步
                </span>
              </div>
              <h2
                id="onboarding-modal-title"
                className="mt-1.5 text-base font-semibold tracking-tight text-[#242422] sm:text-lg"
              >
                {STEP_LABELS[step].title}
              </h2>
            </div>

            <button
              type="button"
              disabled={launchingDemo}
              onClick={onClose}
              aria-label="略過並關閉新手教學"
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#E5E2DC] bg-[#F8F7F4] px-2.5 py-1.5 text-xs font-medium text-[#6E6D68] transition-colors hover:bg-[#EAE6DF] hover:text-[#242422] disabled:opacity-40"
            >
              <span className="hidden sm:inline">稍後再看</span>
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Clickable Step Progress Bar */}
          <div className="no-scrollbar mt-3 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {STEP_LABELS.map((item, idx) => {
              const active = idx === step;
              const completed = idx < step;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStep(idx)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[#2D4A3E] text-white'
                      : completed
                        ? 'bg-[#EEF3F0] text-[#2D4A3E] hover:bg-[#DDE9E2]'
                        : 'bg-[#EFEDE8] text-[#6E6D68] hover:bg-[#E5E1D8] hover:text-[#242422]'
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-semibold ${
                      active
                        ? 'bg-white/20 text-white'
                        : completed
                          ? 'bg-[#2D4A3E] text-white'
                          : 'bg-white/80 text-[#6E6D68]'
                    }`}
                  >
                    {completed ? <Check className="h-2.5 w-2.5" /> : idx + 1}
                  </span>
                  <span>{item.short}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Step Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {/* STEP 1: Overview */}
          {step === 0 && (
            <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
              {/* Visual Showcase */}
              <div className="rounded-2xl border border-[#E5E2DC] bg-white p-3.5 shadow-2xs sm:p-4">
                <div className="mb-2.5 flex items-center justify-between gap-2 text-[11px] text-[#75726A]">
                  <span className="font-medium text-[#242422]">運作流程預覽</span>
                  <span>點下方卡片可切換預覽</span>
                </div>

                {/* Hero Collage Preview */}
                <div className="relative overflow-hidden rounded-xl border border-[#EAE6DF] bg-[#F8F7F4] p-3">
                  <div className="grid grid-cols-3 gap-2">
                    <div
                      className={`flex flex-col items-center rounded-xl border p-2 text-center transition-all ${
                        overviewStage === 0
                          ? 'border-[#2D4A3E] bg-white shadow-xs ring-1 ring-[#2D4A3E]/20'
                          : 'border-transparent bg-white/60 opacity-75'
                      }`}
                    >
                      <div className="flex h-20 w-full items-center justify-center overflow-hidden rounded-lg bg-[#F4F3EF] p-1">
                        <img
                          src={ASSETS.shirt}
                          alt="示範上衣"
                          className="h-full w-full object-contain"
                        />
                      </div>
                      <span className="mt-1.5 text-[11px] font-semibold text-[#242422]">
                        1. 收進衣櫃
                      </span>
                      <span className="text-[10px] text-[#75726A]">去背＋標待洗</span>
                    </div>

                    <div
                      className={`flex flex-col items-center rounded-xl border p-2 text-center transition-all ${
                        overviewStage === 1
                          ? 'border-[#2D4A3E] bg-white shadow-xs ring-1 ring-[#2D4A3E]/20'
                          : 'border-transparent bg-white/60 opacity-75'
                      }`}
                    >
                      <div className="relative flex h-20 w-full items-center justify-center overflow-hidden rounded-lg bg-[#F4F3EF]">
                        <img
                          src={ASSETS.ootdFull}
                          alt="示範全身穿搭"
                          className="h-full w-full object-cover object-top"
                        />
                      </div>
                      <span className="mt-1.5 text-[11px] font-semibold text-[#242422]">
                        2. 自由試配
                      </span>
                      <span className="text-[10px] text-[#75726A]">人台疊穿抽籤</span>
                    </div>

                    <div
                      className={`flex flex-col items-center rounded-xl border p-2 text-center transition-all ${
                        overviewStage === 2
                          ? 'border-[#2D4A3E] bg-white shadow-xs ring-1 ring-[#2D4A3E]/20'
                          : 'border-transparent bg-white/60 opacity-75'
                      }`}
                    >
                      <div className="flex h-20 w-full flex-col items-center justify-center gap-1 rounded-lg bg-[#EEF3F0] p-1.5">
                        <CheckCircle2 className="h-6 w-6 text-[#2D4A3E]" />
                        <span className="rounded-full bg-[#2D4A3E] px-2 py-0.5 text-[9px] font-medium text-white">
                          可搭 6 套
                        </span>
                      </div>
                      <span className="mt-1.5 text-[11px] font-semibold text-[#242422]">
                        3. 買前健檢
                      </span>
                      <span className="text-[10px] text-[#75726A]">不怕買重複</span>
                    </div>
                  </div>

                  {/* Dynamic Caption Bar */}
                  <div className="mt-2.5 flex items-center gap-2 rounded-lg bg-white px-2.5 py-2 text-xs text-[#242422]">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2D4A3E] text-[10px] font-semibold text-white">
                      {overviewStage + 1}
                    </span>
                    <span className="min-w-0 flex-1 leading-snug">
                      {overviewStage === 0 && '拍單件衣服或直接丟全身穿搭照，系統幫你整理成乾淨圖卡。'}
                      {overviewStage === 1 && '出門前在「穿搭實驗室」拉衣服到人台上疊穿，或一鍵配色抽籤。'}
                      {overviewStage === 2 && '逛街猶豫要不要買新衣？先開「購物決策」5 秒檢查會不會撞衫。'}
                    </span>
                  </div>
                </div>

                {/* Clickable Tabs matching the real 3 App Tabs */}
                <div className="mt-3 grid grid-cols-3 gap-1.5">
                  {[
                    { idx: 0, label: '我的衣櫃', icon: Shirt },
                    { idx: 1, label: '穿搭實驗室', icon: Layers },
                    { idx: 2, label: '購物決策', icon: ShoppingBag },
                  ].map(({ idx, label, icon: Icon }) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => setOverviewStage(idx)}
                      className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                        overviewStage === idx
                          ? 'border-[#2D4A3E] bg-[#EEF3F0] text-[#2D4A3E]'
                          : 'border-[#E5E2DC] bg-[#F8F7F4] text-[#6E6D68] hover:bg-[#EAE6DF]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Plain-Language Intro */}
              <div className="space-y-3">
                <div className="rounded-2xl border border-[#E5E2DC] bg-white p-4">
                  <h3 className="text-sm font-semibold text-[#242422]">
                    打開不知道從哪開始？其實只要 3 件事
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#5F5D57]">
                    這個工具就像把你的真實衣櫃搬進手機與電腦：上方（手機在底部）只有三個主分頁——
                    <strong className="text-[#242422]">我的衣櫃</strong>、
                    <strong className="text-[#242422]">穿搭實驗室</strong>、
                    <strong className="text-[#242422]">購物決策</strong>，依序用就對了。
                  </p>
                </div>

                <div className="rounded-2xl border border-[#C9D7CF] bg-[#EEF4F0] p-3.5 text-xs leading-relaxed text-[#233B31]">
                  <p className="font-semibold">完全不用一次拍完整個衣櫃！</p>
                  <p className="mt-1">
                    建議先用「示範衣櫃」玩 1 分鐘熟悉手感，或從最近最常穿的 3～5 件開始收，慢慢累積就好。
                  </p>
                </div>

                <div className="flex items-start gap-2.5 rounded-2xl border border-[#E5E2DC] bg-white p-3.5 text-xs leading-relaxed text-[#5F5D57]">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#2D4A3E]" />
                  <div>
                    <span className="font-semibold text-[#242422]">100% 隱私存本機：</span>
                    你的所有照片與穿搭紀錄都只存在這台裝置的瀏覽器裡，不會上傳雲端。
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: Two Ways to Add Clothes (Interactive Live Simulation) */}
          {step === 1 && (
            <div className="space-y-3.5">
              {/* Mode Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl border border-[#E5E2DC] bg-white p-1">
                  <button
                    type="button"
                    onClick={() => setCaptureTab('single')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      captureTab === 'single'
                        ? 'bg-[#2D4A3E] text-white'
                        : 'text-[#6E6D68] hover:text-[#242422]'
                    }`}
                  >
                    <Camera className="h-3.5 w-3.5" />
                    <span>方式 A：拍單件衣物</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCaptureTab('ootd')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      captureTab === 'ootd'
                        ? 'bg-[#2D4A3E] text-white'
                        : 'text-[#6E6D68] hover:text-[#242422]'
                    }`}
                  >
                    <ScanSearch className="h-3.5 w-3.5" />
                    <span>方式 B：全身穿搭照自動抓</span>
                  </button>
                </div>

                {captureTab === 'single' && (
                  <button
                    type="button"
                    onClick={() => setSingleAutoPlay((prev) => !prev)}
                    className="inline-flex items-center gap-1 rounded-full border border-[#E5E2DC] bg-white px-2.5 py-1 text-[11px] font-medium text-[#5F5D57] hover:bg-[#EAE6DF]"
                  >
                    {singleAutoPlay ? (
                      <>
                        <Pause className="h-3 w-3" />
                        <span>暫停自動演示</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3" />
                        <span>自動播放演示</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {captureTab === 'single' ? (
                <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
                  {/* Simulated Photo Processing Stage */}
                  <div className="rounded-2xl border border-[#E5E2DC] bg-white p-3.5">
                    <div
                      className={`relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-[#EAE6DF] ${
                        singleStage === 2 ? 'checkerboard-bg' : 'bg-[#F4F3EF]'
                      }`}
                    >
                      {singleStage === 0 && (
                        <>
                          <img
                            src={ASSETS.flatlayRaw}
                            alt="房間黃光下平拍襯衫與白紙參考卡"
                            className="h-full w-full object-cover"
                          />
                          {/* Interactive White Card Hotspot */}
                          <button
                            type="button"
                            onClick={() => {
                              setSingleAutoPlay(false);
                              setSingleStage(1);
                            }}
                            style={{ left: '77%', top: '75%' }}
                            className="animate-onboarding-pulse-dot absolute flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[#2D4A3E] text-white shadow-md"
                            title="點一下白紙校正燈光"
                          >
                            <Pipette className="h-3.5 w-3.5" />
                          </button>
                          <div
                            style={{ left: '77%', top: '57%' }}
                            className="pointer-events-none absolute -translate-x-1/2 whitespace-nowrap rounded-full bg-[#242422]/85 px-2.5 py-1 text-[10px] font-medium text-white shadow-xs"
                          >
                            點一下白紙校正黃光
                          </div>
                        </>
                      )}

                      {singleStage === 1 && (
                        <>
                          <img
                            src={ASSETS.flatlayCalibrated}
                            alt="套用白紙白平衡後的自然色調襯衫"
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-full bg-[#2D4A3E] px-2.5 py-1 text-[11px] font-medium text-white shadow-sm">
                            <Sun className="h-3 w-3" />
                            <span>已還原真實水洗藍！</span>
                          </span>
                        </>
                      )}

                      {singleStage === 2 && (
                        <>
                          <img
                            src={ASSETS.shirt}
                            alt="去背後變成透明貼紙的牛津襯衫"
                            className="h-full w-full object-contain p-4 drop-shadow-sm"
                          />
                          <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-full bg-[#2D4A3E] px-2.5 py-1 text-[11px] font-medium text-white shadow-sm">
                            <Eraser className="h-3 w-3" />
                            <span>透明去背完成，可直接疊穿</span>
                          </span>
                        </>
                      )}

                      {/* Top Stage Pill Overlay */}
                      <span className="absolute top-2.5 left-2.5 rounded-full bg-[#242422]/80 px-2.5 py-1 text-[11px] font-medium text-white">
                        {singleStage === 0
                          ? '① 房間黃光原圖'
                          : singleStage === 1
                            ? '② 白紙校色後'
                            : '③ 一鍵去背完成'}
                      </span>
                    </div>

                    {/* Interactive Stage Selector */}
                    <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                      {[
                        { idx: 0 as const, label: '① 房間原圖' },
                        { idx: 1 as const, label: '② 白紙校色' },
                        { idx: 2 as const, label: '③ 一鍵去背' },
                      ].map((btn) => (
                        <button
                          key={btn.idx}
                          type="button"
                          onClick={() => {
                            setSingleAutoPlay(false);
                            setSingleStage(btn.idx);
                          }}
                          className={`rounded-xl border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                            singleStage === btn.idx
                              ? 'border-[#2D4A3E] bg-[#EEF3F0] text-[#2D4A3E]'
                              : 'border-[#E5E2DC] bg-[#F8F7F4] text-[#6E6D68] hover:bg-[#EAE6DF]'
                          }`}
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Explanation */}
                  <div className="space-y-2.5">
                    <div className="rounded-2xl border border-[#E5E2DC] bg-white p-3.5">
                      <h3 className="text-sm font-semibold text-[#242422]">
                        點右下角「＋ 新增衣物」就能拍
                      </h3>
                      <ul className="mt-2 space-y-2 text-xs leading-relaxed text-[#5F5D57]">
                        <li className="flex items-start gap-2">
                          <Sun className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C27D38]" />
                          <span>
                            <strong className="text-[#242422]">黃光房間也不怕色偏：</strong>
                            拍照時在衣服旁放一張白紙，點一下「點白紙校正燈光」，系統會記住你的房間光線，之後拍照自動還原真色。
                          </span>
                        </li>
                        <li className="flex items-start gap-2">
                          <Eraser className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2D4A3E]" />
                          <span>
                            <strong className="text-[#242422]">一鍵去背變貼紙：</strong>
                            把床單或地板背景去掉，放進「穿搭實驗室」疊穿外套時超自然！
                          </span>
                        </li>
                        <li className="flex items-start gap-2">
                          <WashingMachine className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C27D38]" />
                          <span>
                            <strong className="text-[#242422]">順手管洗衣籃：</strong>
                            穿完點卡片右下角的洗衣機圖示標記「待洗」，搭配時就能一鍵隱藏髒衣服。
                          </span>
                        </li>
                      </ul>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
                  {/* OOTD Auto-Scan Visual Simulation */}
                  <div className="rounded-2xl border border-[#E5E2DC] bg-white p-3.5">
                    <div className="relative mx-auto aspect-[3/4] max-h-[290px] w-full max-w-[230px] overflow-hidden rounded-xl border border-[#EAE6DF] bg-[#F4F3EF]">
                      <img
                        src={ASSETS.ootdFull}
                        alt="全身穿搭照自動辨識示範"
                        className="h-full w-full object-cover"
                      />

                      {/* Animated AI Scan Beam */}
                      <div
                        aria-hidden="true"
                        className="animate-onboarding-scan pointer-events-none absolute inset-x-0 h-0.5 bg-gradient-to-r from-transparent via-[#46D39A] to-transparent shadow-[0_0_12px_3px_rgba(70,211,154,0.65)]"
                      />

                      {/* Highlighted Detection Boxes */}
                      {OOTD_BOXES.map((box, idx) => {
                        const isFocused = idx === ootdActiveBox;
                        return (
                          <button
                            key={box.id}
                            type="button"
                            onClick={() => setOotdActiveBox(idx)}
                            style={box.style}
                            aria-label={box.label}
                            className={`absolute rounded-lg border-2 transition-all ${
                              isFocused
                                ? 'border-[#46D39A] bg-[#46D39A]/15 shadow-[0_0_0_2px_rgba(45,74,62,0.25)]'
                                : 'border-white/70 bg-transparent hover:border-white'
                            }`}
                          >
                            {isFocused && (
                              <span
                                className={`pointer-events-none absolute whitespace-nowrap rounded-md bg-[#2D4A3E] px-1.5 py-0.5 text-[10px] font-medium text-white shadow-sm ${box.badgePos}`}
                              >
                                {box.label}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-2 text-center text-[11px] text-[#75726A]">
                      AI 掃描全身照，自動框出並裁切每件單品（點擊方框可切換）
                    </p>
                  </div>

                  {/* Extracted Results + Explanation */}
                  <div className="space-y-3">
                    <div className="rounded-2xl border border-[#E5E2DC] bg-white p-3.5">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#242422]">
                          模擬自動擷取結果
                        </span>
                        <span className="rounded-full bg-[#EEF3F0] px-2 py-0.5 text-[10px] font-medium text-[#2D4A3E]">
                          1 張照片 → 多件單品
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        {OOTD_BOXES.map((box, idx) => {
                          const isFocused = idx === ootdActiveBox;
                          const isSkipped = box.id === 'shoes';
                          return (
                            <button
                              key={box.id}
                              type="button"
                              onClick={() => setOotdActiveBox(idx)}
                              className={`flex items-center gap-2 rounded-xl border p-2 text-left transition-all ${
                                isFocused
                                  ? 'border-[#2D4A3E] bg-[#EEF3F0]/60'
                                  : 'border-[#E5E2DC] bg-[#F8F7F4]'
                              }`}
                            >
                              <img
                                src={box.thumb}
                                alt={box.label}
                                className="h-10 w-10 shrink-0 rounded-lg bg-white object-contain p-1"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-[11px] font-semibold text-[#242422]">
                                  {box.label.split('・')[1]}
                                </div>
                                <div
                                  className={`mt-0.5 text-[10px] font-medium ${
                                    isSkipped ? 'text-[#C27D38]' : 'text-[#2D4A3E]'
                                  }`}
                                >
                                  {box.status}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="rounded-2xl border border-[#E5E2DC] bg-white p-3.5 text-xs leading-relaxed text-[#5F5D57]">
                      <p className="font-semibold text-[#242422]">
                        懶得一件件平拍？直接丟相簿裡的舊穿搭照！
                      </p>
                      <p className="mt-1">
                        點衣櫃右下角的「<strong className="text-[#2D4A3E]">穿搭照</strong>
                        」按鈕，一次選多張平常拍的全身照，系統會在本機自動辨識上衣、褲子、外套並去背建檔；如果跟衣櫃裡已經有的衣服長很像，還會自動幫你略過不重複建檔。
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 3: Outfit Studio Interactive Mini Mannequin */}
          {step === 2 && (
            <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              {/* Interactive Mini Mannequin Sandbox */}
              <div className="rounded-2xl border border-[#E5E2DC] bg-white p-3.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF3F0] px-2.5 py-0.5 text-[11px] font-medium text-[#2D4A3E]">
                    <Sparkles className="h-3 w-3" />
                    <span>可互動試玩人台</span>
                  </span>
                  <span className="rounded-full bg-[#F8F7F4] px-2 py-0.5 text-[10px] font-medium text-[#6E6D68]">
                    {activePreset.tag}
                  </span>
                </div>

                {/* Live Layered Mannequin */}
                <div className="relative mx-auto aspect-[3/4] max-h-[285px] w-full max-w-[225px] overflow-hidden rounded-xl border border-[#EAE6DF] bg-[#F8F7F4]">
                  <MiniMannequinSilhouette />

                  {/* Shoes Layer */}
                  <img
                    src={ASSETS.sneakers}
                    alt="小白鞋"
                    style={{ left: '50%', top: '87%', width: '38%' }}
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 object-contain drop-shadow-xs transition-all duration-300"
                  />

                  {/* Bottom Layer */}
                  <img
                    src={activePreset.bottom === 'jeans' ? ASSETS.jeans : ASSETS.chinos}
                    alt={activePreset.bottom === 'jeans' ? '原色丹寧褲' : '卡其長褲'}
                    style={{ left: '50%', top: '65%', width: '44%' }}
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 object-contain drop-shadow-xs transition-all duration-300"
                  />

                  {/* Top Layer */}
                  <img
                    src={ASSETS.shirt}
                    alt="水洗牛津布襯衫"
                    style={{ left: '50%', top: '34%', width: '52%' }}
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 object-contain drop-shadow-xs transition-all duration-300"
                  />

                  {/* Outerwear Layer (with optional drag hint animation) */}
                  {activePreset.hasJacket && (
                    <div
                      style={{ left: '50%', top: '37%', width: '64%' }}
                      className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-300"
                    >
                      <div className={showDragHint ? 'animate-onboarding-drag relative' : 'relative'}>
                        <img
                          src={ASSETS.jacket}
                          alt="橄欖綠風衣"
                          className="w-full object-contain drop-shadow-md"
                        />
                        {showDragHint && (
                          <span className="absolute top-1/2 right-1 inline-flex items-center gap-1 rounded-full bg-[#2D4A3E] px-2 py-0.5 text-[10px] font-medium text-white shadow-sm">
                            <Move className="h-2.5 w-2.5" />
                            <span>可拖曳微調</span>
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {lockJacket && activePreset.hasJacket && (
                    <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-[#242422]/80 px-2 py-0.5 text-[10px] font-medium text-white">
                      <Lock className="h-2.5 w-2.5" />
                      <span>已鎖定外套</span>
                    </span>
                  )}
                </div>

                <p className="mt-2 truncate text-center text-[11px] font-medium text-[#242422]">
                  {activePreset.label}
                </p>

                {/* Interactive Mini Controls */}
                <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleMiniShuffle}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D4A3E] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#233B31] active:scale-[0.98]"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    <span>試按隨機抽籤</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const nextLocked = !lockJacket;
                      setLockJacket(nextLocked);
                      if (nextLocked && !activePreset.hasJacket) {
                        setOutfitPresetIdx(0);
                      }
                    }}
                    className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      lockJacket
                        ? 'border-[#2D4A3E] bg-[#EEF3F0] text-[#2D4A3E]'
                        : 'border-[#E5E2DC] bg-[#F8F7F4] text-[#5F5D57] hover:bg-[#EAE6DF]'
                    }`}
                  >
                    {lockJacket ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                    <span>{lockJacket ? '已鎖定外套' : '鎖定外套'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowDragHint((prev) => !prev)}
                    className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      showDragHint
                        ? 'border-[#2D4A3E]/40 bg-[#F8F7F4] text-[#2D4A3E]'
                        : 'border-[#E5E2DC] bg-white text-[#75726A]'
                    }`}
                  >
                    <Move className="h-3 w-3" />
                    <span>拖曳示範</span>
                  </button>
                </div>
              </div>

              {/* Studio Guide */}
              <div className="space-y-2.5">
                <div className="rounded-2xl border border-[#E5E2DC] bg-white p-4">
                  <h3 className="text-sm font-semibold text-[#242422]">
                    在「穿搭實驗室」怎麼配最快？
                  </h3>
                  <ul className="mt-2.5 space-y-2.5 text-xs leading-relaxed text-[#5F5D57]">
                    <li className="flex items-start gap-2">
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#EEF3F0] text-[10px] font-semibold text-[#2D4A3E]">
                        1
                      </span>
                      <span>
                        <strong className="text-[#242422]">想穿哪件就先「鎖定」：</strong>
                        例如今天一定要穿某件風衣，把它鎖定再按「隨機抽籤」（可開「配色抽籤」挑和諧色），系統只幫你換其他部位！
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#EEF3F0] text-[10px] font-semibold text-[#2D4A3E]">
                        2
                      </span>
                      <span>
                        <strong className="text-[#242422]">直接拖曳與縮放疊穿：</strong>
                        覺得外套蓋太低或太大？直接在人台上拖動位置、拉縮放條或調整前後層級；也能切「滑動清單」快速翻牌。
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#EEF3F0] text-[10px] font-semibold text-[#2D4A3E]">
                        3
                      </span>
                      <span>
                        <strong className="text-[#242422]">收藏 ＆ 記錄今日穿搭：</strong>
                        搭到滿意的按「收藏這套」存進右側清單；出門時點「記錄今日穿搭」，這套每件衣服的穿著次數會自動 +1。
                      </span>
                    </li>
                  </ul>
                </div>

                <div className="rounded-2xl border border-[#E5E2DC] bg-[#FAF6ED] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#6E532F]">
                  <strong>小秘訣：</strong>電腦版還支援鍵盤 <code>←</code> / <code>→</code> 快速換單品、
                  <code>Ctrl + Z</code> 復原上一步喔！
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: Shopping Insights Interactive Simulator */}
          {step === 3 && (
            <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
              {/* Interactive Pre-Purchase Mini Simulator */}
              <div className="rounded-2xl border border-[#E5E2DC] bg-white p-4">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#242422]">
                    點下面兩個情境，試試買前檢查：
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBuyScenario('duplicate')}
                    className={`rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                      buyScenario === 'duplicate'
                        ? 'border-[#C27D38] bg-[#FDF5EC] font-semibold text-[#8F5922]'
                        : 'border-[#E5E2DC] bg-[#F8F7F4] text-[#5F5D57] hover:bg-[#EAE6DF]'
                    }`}
                  >
                    <div>情境 A：想買藍色上衣</div>
                    <div className="mt-0.5 text-[10px] opacity-80">看看會不會撞衫</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBuyScenario('buy')}
                    className={`rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                      buyScenario === 'buy'
                        ? 'border-[#2D4A3E] bg-[#EEF3F0] font-semibold text-[#2D4A3E]'
                        : 'border-[#E5E2DC] bg-[#F8F7F4] text-[#5F5D57] hover:bg-[#EAE6DF]'
                    }`}
                  >
                    <div>情境 B：想買卡其長褲</div>
                    <div className="mt-0.5 text-[10px] opacity-80">看看能搭出幾套</div>
                  </button>
                </div>

                {/* Live Result Card */}
                {buyScenario === 'duplicate' ? (
                  <div className="mt-3 rounded-xl border border-[#C27D38]/35 bg-[#FDF5EC] p-3.5">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-[#C27D38]" />
                      <span className="rounded-full bg-[#C27D38] px-2 py-0.5 text-[11px] font-semibold text-white">
                        可考慮，但已有類似款
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#8F5922]">
                      你的衣櫃裡已經有類似的藍色上衣，下手前可以先確認版型或材質有沒有明顯差別！
                    </p>
                    <div className="mt-2.5 flex items-center gap-2.5 rounded-xl bg-white/90 p-2">
                      <img
                        src={ASSETS.shirt}
                        alt="已擁有的藍色襯衫"
                        className="h-12 w-12 shrink-0 rounded-lg bg-[#F8F7F4] object-contain p-1"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-[#242422]">
                          水洗牛津布長袖襯衫
                        </div>
                        <div className="text-[11px] text-[#75726A]">已在衣櫃中・已穿 5 次</div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 rounded-xl border border-[#2D4A3E]/25 bg-[#EEF4F0] p-3.5">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2D4A3E]" />
                      <span className="rounded-full bg-[#2D4A3E] px-2 py-0.5 text-[11px] font-semibold text-white">
                        值得入手！不撞衫
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#233B31]">
                      衣櫃目前沒有同色長褲，買回來馬上能跟現有單品搭出 <strong>6 種新組合</strong>：
                    </p>
                    <div className="mt-2.5 grid grid-cols-3 gap-2">
                      {[
                        { src: ASSETS.jacket, name: '橄欖綠風衣' },
                        { src: ASSETS.shirt, name: '牛津藍襯衫' },
                        { src: ASSETS.sneakers, name: '小白鞋' },
                      ].map((m) => (
                        <div
                          key={m.name}
                          className="flex flex-col items-center rounded-lg bg-white/90 p-1.5 text-center"
                        >
                          <img
                            src={m.src}
                            alt={m.name}
                            className="h-11 w-11 object-contain"
                          />
                          <span className="mt-1 w-full truncate text-[10px] font-medium text-[#242422]">
                            {m.name}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Plain Explanation */}
              <div className="space-y-2.5">
                <div className="rounded-2xl border border-[#E5E2DC] bg-white p-4">
                  <h3 className="text-sm font-semibold text-[#242422]">
                    逛網拍或實體店前，5 秒幫你省荷包
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#5F5D57]">
                    切換到「<strong className="text-[#242422]">購物決策</strong>」分頁，選一下你想買的分類和顏色，系統會立刻幫你做兩件事：
                  </p>
                  <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-[#5F5D57]">
                    <li className="flex items-start gap-2">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2D4A3E]" />
                      <span>
                        <strong className="text-[#242422]">撞衫預警：</strong>
                        直接秀出衣櫃裡已經有的同色同類單品，避免回家才發現買了一模一樣的。
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2D4A3E]" />
                      <span>
                        <strong className="text-[#242422]">衣櫃健檢：</strong>
                        自動統計最常穿的愛將、買了卻 0 次穿著的冷凍單品，以及各季節是不是缺上衣或下身。
                      </span>
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {/* STEP 5: Pick Your Starting Path */}
          {step === 4 && (
            <div className="mx-auto max-w-2xl space-y-3">
              <p className="text-xs leading-relaxed text-[#5F5D57]">
                你已經完全了解整個工具怎麼用了！現在選一種最順手的方式開始吧（示範衣物之後隨時能在「設定」一鍵清掉，完全不影響你自己拍的衣服）：
              </p>

              <div className="grid grid-cols-1 gap-2.5">
                {/* Option 1: Demo + Guided Walkthrough (Recommended) */}
                <button
                  type="button"
                  disabled={launchingDemo}
                  onClick={() => void handleTriggerDemoTour()}
                  className="group flex items-start gap-3.5 rounded-2xl border-2 border-[#2D4A3E] bg-[#EEF4F0] p-4 text-left transition-all hover:bg-[#E4EFE8] disabled:opacity-60"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2D4A3E] text-white">
                    {launchingDemo ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <Sparkles className="h-5 w-5" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#242422]">
                        {hasDemoData ? '開啟「4 步實戰導覽」逛一圈' : '載入示範衣櫃並帶我逛一圈'}
                      </span>
                      <span className="rounded-full bg-[#2D4A3E] px-2 py-0.5 text-[10px] font-semibold text-white">
                        新手最推薦
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#42544C]">
                      自動放入 10 件示範衣物與 2 套穿搭，並在畫面頂端顯示 4 個小任務，一步一步帶你親手點過衣櫃、人台疊穿與購物決策。
                    </p>
                  </div>
                  <ArrowRight className="mt-2 h-4 w-4 shrink-0 text-[#2D4A3E] transition-transform group-hover:translate-x-0.5" />
                </button>

                {/* Option 2: Add First Real Item */}
                <button
                  type="button"
                  disabled={launchingDemo}
                  onClick={onStartAddItem}
                  className="group flex items-start gap-3.5 rounded-2xl border border-[#E5E2DC] bg-white p-4 text-left transition-colors hover:border-[#2D4A3E]/50 hover:bg-[#FAF9F6] disabled:opacity-60"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAE6DF] text-[#2D4A3E]">
                    <Camera className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-[#242422]">
                      {userItemCount > 0 ? '新增一件新衣物' : '直接拍／上傳我的第一件衣物'}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#6E6D68]">
                      馬上打開新增衣物視窗，體驗白紙校色與一鍵透明去背。
                    </p>
                  </div>
                  <ArrowRight className="mt-2 h-4 w-4 shrink-0 text-[#75726A] transition-transform group-hover:translate-x-0.5" />
                </button>

                {/* Option 3: Upload Full OOTD Photo */}
                <button
                  type="button"
                  disabled={launchingDemo}
                  onClick={onStartPhotoImport}
                  className="group flex items-start gap-3.5 rounded-2xl border border-[#E5E2DC] bg-white p-4 text-left transition-colors hover:border-[#2D4A3E]/50 hover:bg-[#FAF9F6] disabled:opacity-60"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAE6DF] text-[#2D4A3E]">
                    <ScanSearch className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-[#242422]">
                      上傳全身穿搭照，自動抓出衣服
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#6E6D68]">
                      直接從相簿挑幾張平常拍的穿搭照，交給系統一次擷取多件單品。
                    </p>
                  </div>
                  <ArrowRight className="mt-2 h-4 w-4 shrink-0 text-[#75726A] transition-transform group-hover:translate-x-0.5" />
                </button>
              </div>

              <p className="pt-1 text-center text-[11px] text-[#75726A]">
                隨時都能點右上角的「教學」按鈕重看本指南；換手機前可到「設定」匯出 JSON 備份。
              </p>
            </div>
          )}
        </div>

        {/* Sticky Footer Controls */}
        <div className="pb-safe flex shrink-0 items-center justify-between gap-2 border-t border-[#E5E2DC] bg-white px-4 py-3 sm:px-6">
          <button
            type="button"
            disabled={isFirst || launchingDemo}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="inline-flex items-center gap-1 rounded-xl border border-[#E5E2DC] bg-[#F8F7F4] px-3.5 py-2 text-xs font-medium text-[#242422] transition-colors hover:bg-[#EAE6DF] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" />
            <span>上一步</span>
          </button>

          <div className="flex items-center gap-1.5" aria-hidden="true">
            {STEP_LABELS.map((item, idx) => (
              <span
                key={item.id}
                className={`h-1.5 rounded-full transition-all ${
                  idx === step ? 'w-5 bg-[#2D4A3E]' : 'w-1.5 bg-[#D8D3C9]'
                }`}
              />
            ))}
          </div>

          {!isLast ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(totalSteps - 1, s + 1))}
              className="inline-flex items-center gap-1 rounded-xl bg-[#2D4A3E] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#233B31]"
            >
              <span>下一步</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={launchingDemo}
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-xl border border-[#E5E2DC] bg-white px-3.5 py-2 text-xs font-medium text-[#5F5D57] transition-colors hover:bg-[#EAE6DF] hover:text-[#242422]"
            >
              <span>先自己逛逛</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
