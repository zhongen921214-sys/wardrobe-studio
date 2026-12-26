import {
  ArrowRight,
  CheckCircle2,
  Compass,
  Layers,
  Settings,
  Shirt,
  ShoppingBag,
  X,
} from 'lucide-react';
import type { AppTab } from '../types/wardrobe';

export interface GuidedWalkthroughBarProps {
  step: number;
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onStepChange: (nextStep: number) => void;
  onOpenSettings: () => void;
  onFinish: () => void;
}

interface WalkthroughMission {
  tab: AppTab | null;
  tabLabel: string;
  title: string;
  tip: string;
  actionLabel: string;
  icon: typeof Shirt;
}

const MISSIONS: readonly WalkthroughMission[] = [
  {
    tab: 'closet',
    tabLabel: '我的衣櫃',
    title: '點開一件衣物看看，或試著標記「待洗」',
    tip: '點任一張單品卡片就能看詳情或直接「拿去穿搭」；點卡片右下角的小洗衣機圖示，就能快速標記成待洗。',
    actionLabel: '下一步：去穿搭實驗室',
    icon: Shirt,
  },
  {
    tab: 'studio',
    tabLabel: '穿搭實驗室',
    title: '按「隨機抽籤」配一套，或在人台上拖曳衣服',
    tip: '可以直接在人台上拉動衣服位置與大小、點鎖頭固定喜歡的單品，搭好按「收藏這套」就能存起來。',
    actionLabel: '下一步：去購物決策',
    icon: Layers,
  },
  {
    tab: 'insights',
    tabLabel: '購物決策',
    title: '選一個想買的分類與色系，試算會不會撞衫',
    tip: '逛街前只要點兩下，就能看到衣櫃裡是不是已有類似款，以及這件新衣服能跟現有單品搭出幾種組合。',
    actionLabel: '最後一步：設定與備份',
    icon: ShoppingBag,
  },
  {
    tab: null,
    tabLabel: '設定與備份',
    title: '試玩完想清空示範衣物，或備份照片都在「設定」',
    tip: '點右上角「設定」可一鍵清空示範資料（會保留你自己的衣服），換手機前也能匯出 JSON 備份檔。',
    actionLabel: '打開設定看看',
    icon: Settings,
  },
];

export function GuidedWalkthroughBar({
  step,
  activeTab,
  onSelectTab,
  onStepChange,
  onOpenSettings,
  onFinish,
}: GuidedWalkthroughBarProps) {
  const safeIdx = Math.max(0, Math.min(MISSIONS.length - 1, step));
  const mission = MISSIONS[safeIdx];
  const Icon = mission.icon;
  const isLast = safeIdx === MISSIONS.length - 1;
  const needsSwitchTab = mission.tab !== null && activeTab !== mission.tab;

  function handlePrimaryAction() {
    if (needsSwitchTab && mission.tab) {
      onSelectTab(mission.tab);
      return;
    }

    if (isLast) {
      onOpenSettings();
      onFinish();
      return;
    }

    const nextIdx = safeIdx + 1;
    const nextMission = MISSIONS[nextIdx];
    onStepChange(nextIdx);
    if (nextMission.tab) {
      onSelectTab(nextMission.tab);
    }
  }

  return (
    <aside
      aria-label="新手實戰導覽任務"
      className="mb-4 rounded-2xl border border-[#C9D7CF] bg-[#EEF4F0] p-3.5 text-[#233B31] shadow-2xs sm:px-4 sm:py-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#2D4A3E] text-white">
            <Icon className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-[#2D4A3E]">
              <Compass className="h-3.5 w-3.5 shrink-0" />
              <span>
                新手實戰導覽（{safeIdx + 1} / {MISSIONS.length}）・{mission.tabLabel}
              </span>
            </div>
            <p className="mt-0.5 text-xs font-semibold text-[#242422] sm:text-sm">
              {mission.title}
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-[#42544C]">{mission.tip}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onFinish}
          aria-label="結束實戰導覽"
          title="結束實戰導覽"
          className="shrink-0 rounded-lg p-1 text-[#42544C] transition-colors hover:bg-[#2D4A3E]/10 hover:text-[#242422]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Step dots + responsive action buttons */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#C9D7CF]/80 pt-2.5">
        <div className="flex items-center gap-1.5">
          {MISSIONS.map((m, idx) => (
            <button
              key={m.tabLabel}
              type="button"
              onClick={() => {
                onStepChange(idx);
                if (m.tab) onSelectTab(m.tab);
              }}
              aria-label={`跳至第 ${idx + 1} 步：${m.tabLabel}`}
              className={`h-2 rounded-full transition-all ${
                idx === safeIdx
                  ? 'w-6 bg-[#2D4A3E]'
                  : idx < safeIdx
                    ? 'w-2 bg-[#2D4A3E]/55'
                    : 'w-2 bg-[#B8C9BF]'
              }`}
            />
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isLast && (
            <button
              type="button"
              onClick={onFinish}
              className="inline-flex items-center gap-1 rounded-xl border border-[#B8C9BF] bg-white px-3 py-1.5 text-xs font-medium text-[#2D4A3E] transition-colors hover:bg-[#F8F7F4]"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>我學會了，結束導覽</span>
            </button>
          )}

          <button
            type="button"
            onClick={handlePrimaryAction}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D4A3E] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#233B31]"
          >
            <span>
              {needsSwitchTab ? `切到「${mission.tabLabel}」繼續` : mission.actionLabel}
            </span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
}
