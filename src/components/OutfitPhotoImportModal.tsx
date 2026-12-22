import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  ImagePlus,
  Loader2,
  ScanSearch,
  ShieldCheck,
  X,
} from 'lucide-react';
import { CATEGORY_LABEL_MAP, COLOR_LABEL_MAP } from '../constants/wardrobe';
import type { NewClothingItemInput } from '../hooks/useWardrobe';
import {
  DUPLICATE_THRESHOLD,
  categoryGroup,
  featureSimilarity,
  getItemFeatures,
  type GarmentFeatures,
} from '../lib/garmentFeatures';
import {
  detectGarmentsFromFile,
  loadOutfitModels,
  type DetectedGarment,
} from '../lib/outfitDetection';
import type { ClothingColor, ClothingCategory, ClothingItem } from '../types/wardrobe';

export interface OutfitPhotoImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: ClothingItem[];
  onAddItem: (input: NewClothingItemInput) => Promise<ClothingItem>;
}

interface SkippedGarment {
  key: string;
  garment: DetectedGarment;
  match: ClothingItem;
  score: number;
  forceAdded?: boolean;
}

interface PhotoResult {
  key: string;
  fileName: string;
  previewUrl: string;
  status: 'pending' | 'processing' | 'done' | 'error';
  added: ClothingItem[];
  skipped: SkippedGarment[];
  notes: string[];
  error?: string;
}

type Phase = 'idle' | 'loading-model' | 'processing' | 'done';

interface PoolEntry {
  item: ClothingItem;
  features: GarmentFeatures;
}

function buildName(color: ClothingColor, category: ClothingCategory): string {
  const cat = CATEGORY_LABEL_MAP[category];
  return color === 'other' ? cat : `${COLOR_LABEL_MAP[color]}色${cat}`;
}

function buildInput(garment: DetectedGarment): NewClothingItemInput {
  const today = new Date();
  const dateStr = `${today.getFullYear()}/${today.getMonth() + 1}/${today.getDate()}`;
  return {
    name: buildName(garment.color, garment.category),
    category: garment.category,
    color: garment.color,
    seasons: garment.seasons,
    imageDataUrl: garment.imageDataUrl,
    note: `從穿搭照自動擷取（${dateStr}）`,
  };
}

export function OutfitPhotoImportModal({
  isOpen,
  onClose,
  items,
  onAddItem,
}: OutfitPhotoImportModalProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [results, setResults] = useState<PhotoResult[]>([]);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewUrlsRef = useRef<string[]>([]);

  const busy = phase === 'loading-model' || phase === 'processing';

  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) handleClose();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  useEffect(() => {
    return () => {
      for (const url of previewUrlsRef.current) URL.revokeObjectURL(url);
    };
  }, []);

  function resetState() {
    for (const url of previewUrlsRef.current) URL.revokeObjectURL(url);
    previewUrlsRef.current = [];
    setResults([]);
    setPhase('idle');
    setGlobalError(null);
  }

  function handleClose() {
    if (busy) return;
    resetState();
    onClose();
  }

  function patchResult(key: string, patch: Partial<PhotoResult>) {
    setResults((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0 || busy) return;
    const files = Array.from(fileList);
    setGlobalError(null);

    const initial: PhotoResult[] = files.map((file, idx) => {
      const previewUrl = URL.createObjectURL(file);
      previewUrlsRef.current.push(previewUrl);
      return {
        key: `${Date.now()}-${idx}`,
        fileName: file.name,
        previewUrl,
        status: 'pending',
        added: [],
        skipped: [],
        notes: [],
      };
    });
    setResults((prev) => [...initial, ...prev]);

    try {
      setPhase('loading-model');
      await loadOutfitModels();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : '辨識模型載入失敗。');
      setResults((prev) =>
        prev.map((r) =>
          initial.some((i) => i.key === r.key)
            ? { ...r, status: 'error', error: '模型未載入，未分析' }
            : r
        )
      );
      setPhase('done');
      return;
    }

    setPhase('processing');

    // 比對池：衣櫃中「非示範」的單品（示範衣物是插圖，不適合拿來比對真實照片）
    const pool: PoolEntry[] = [];
    for (const item of items) {
      if (item.isDemo) continue;
      const features = await getItemFeatures(item);
      if (features) pool.push({ item, features });
    }

    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      const { key } = initial[i];
      patchResult(key, { status: 'processing' });

      try {
        const detection = await detectGarmentsFromFile(file);
        const added: ClothingItem[] = [];
        const skipped: SkippedGarment[] = [];

        for (const [gIdx, garment] of detection.garments.entries()) {
          let best: PoolEntry | null = null;
          let bestScore = 0;
          const group = categoryGroup(garment.category);
          for (const entry of pool) {
            if (categoryGroup(entry.item.category) !== group) continue;
            const score = featureSimilarity(garment.features, entry.features);
            if (score > bestScore) {
              bestScore = score;
              best = entry;
            }
          }

          if (best && bestScore >= DUPLICATE_THRESHOLD) {
            skipped.push({ key: `${key}-${gIdx}`, garment, match: best.item, score: bestScore });
            continue;
          }

          const newItem = await onAddItem(buildInput(garment));
          added.push(newItem);
          pool.push({ item: newItem, features: garment.features });
        }

        const notes = [...detection.notes];
        if (detection.garments.length === 0) {
          notes.unshift('沒有抓到可辨識的衣物');
        }
        patchResult(key, { status: 'done', added, skipped, notes });
      } catch (err) {
        patchResult(key, {
          status: 'error',
          error: err instanceof Error ? err.message : '分析失敗，請換一張照片試試。',
        });
      }
    }

    setPhase('done');
  }

  async function handleForceAdd(photoKey: string, skippedKey: string) {
    const photo = results.find((r) => r.key === photoKey);
    const target = photo?.skipped.find((s) => s.key === skippedKey);
    if (!photo || !target || target.forceAdded) return;
    try {
      const newItem = await onAddItem(buildInput(target.garment));
      setResults((prev) =>
        prev.map((r) =>
          r.key === photoKey
            ? {
                ...r,
                added: [...r.added, newItem],
                skipped: r.skipped.map((s) =>
                  s.key === skippedKey ? { ...s, forceAdded: true } : s
                ),
              }
            : r
        )
      );
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : '加入衣櫃失敗。');
    }
  }

  if (!isOpen) return null;

  const totalAdded = results.reduce((s, r) => s + r.added.length, 0);
  const totalSkipped = results.reduce(
    (s, r) => s + r.skipped.filter((k) => !k.forceAdded).length,
    0
  );
  const processingIndex = results.filter((r) => r.status === 'done' || r.status === 'error').length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="outfit-import-title"
    >
      <div
        className="pb-safe max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-[#F8F7F4] text-[#242422] shadow-xl sm:max-w-lg sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#E8E5DE] bg-[#F8F7F4]/95 px-5 py-3.5 backdrop-blur-sm">
          <h2 id="outfit-import-title" className="flex items-center gap-2 text-base font-semibold">
            <ScanSearch className="h-5 w-5 text-[#2D4A3E]" />
            從穿搭照抓衣服
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={handleClose}
            aria-label="關閉"
            className="rounded-lg p-1.5 text-[#75726A] transition-colors hover:bg-[#EAE6DF] hover:text-[#242422] disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {globalError && (
            <div className="whitespace-pre-line rounded-xl border border-[#E6C5C1] bg-[#F9ECEA] px-3.5 py-2.5 text-xs text-[#A6443E]">
              {globalError}
            </div>
          )}

          {results.length === 0 && (
            <div className="space-y-3 rounded-2xl border border-[#E8E5DE] bg-white p-4 text-xs leading-relaxed text-[#57544E]">
              <p>
                上傳對鏡自拍或全身照，會自動切出
                <strong className="text-[#242422]">上衣、褲裙、鞋子</strong>
                並去背加入衣櫃；衣櫃裡已經有的相似單品會自動略過。
              </p>
              <ul className="list-disc space-y-1 pl-4 text-[#75726A]">
                <li>站姿、肩膀到腳都入鏡效果最好（半身照只會抓上衣）</li>
                <li>光線充足、背景單純、手機不要擋住衣服</li>
                <li>上衣與外套目前無法分開，疊穿時會當成一件上衣</li>
                <li>可一次選多張照片</li>
              </ul>
              <p className="flex items-start gap-1.5 text-[#2D4A3E]">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                照片只在這支手機上分析，不會上傳。首次使用需下載約 10MB 辨識模型。
              </p>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleFiles(e.target.files);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#2D4A3E] px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-[#243C32] disabled:opacity-60"
          >
            {busy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {phase === 'loading-model'
                  ? '正在載入辨識模型…'
                  : `分析中（${Math.min(processingIndex + 1, results.length)}/${results.length}）…`}
              </>
            ) : (
              <>
                <ImagePlus className="h-4 w-4" />
                {results.length === 0 ? '選擇穿搭照' : '再上傳其他照片'}
              </>
            )}
          </button>

          {phase === 'done' && results.length > 0 && (
            <div className="rounded-xl border border-[#D7E3DC] bg-[#EEF4F0] px-3.5 py-2.5 text-xs text-[#2D4A3E]">
              已加入 <strong>{totalAdded}</strong> 件新衣物
              {totalSkipped > 0 && <>，略過 <strong>{totalSkipped}</strong> 件衣櫃裡已有的</>}
              。自動判斷的名稱、顏色、季節可以在衣物詳情中修改。
            </div>
          )}

          {results.map((r) => (
            <section key={r.key} className="rounded-2xl border border-[#E8E5DE] bg-white p-3">
              <div className="flex gap-3">
                <img
                  src={r.previewUrl}
                  alt={r.fileName}
                  className="h-24 w-16 shrink-0 rounded-lg bg-[#F8F7F4] object-cover"
                />
                <div className="min-w-0 flex-1 space-y-1.5 text-xs">
                  <p className="truncate text-[#75726A]">{r.fileName}</p>
                  {r.status === 'pending' && <p className="text-[#75726A]">等待分析…</p>}
                  {r.status === 'processing' && (
                    <p className="flex items-center gap-1.5 text-[#2D4A3E]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> 分析中…
                    </p>
                  )}
                  {r.status === 'error' && (
                    <p className="flex items-start gap-1.5 text-[#A6443E]">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {r.error}
                    </p>
                  )}
                  {r.status === 'done' && (
                    <>
                      {r.added.length > 0 && (
                        <p className="flex items-center gap-1.5 text-[#2D4A3E]">
                          <CheckCircle2 className="h-3.5 w-3.5" /> 新增 {r.added.length} 件
                        </p>
                      )}
                      {r.skipped.length > 0 && (
                        <p className="flex items-center gap-1.5 text-[#75726A]">
                          <Copy className="h-3.5 w-3.5" /> 衣櫃已有 {r.skipped.length} 件，已略過
                        </p>
                      )}
                      {r.notes.length > 0 && (
                        <p className="text-[11px] text-[#9A968D]">{r.notes.join('・')}</p>
                      )}
                    </>
                  )}
                </div>
              </div>

              {r.added.length > 0 && (
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {r.added.map((item) => (
                    <div key={item.id} className="overflow-hidden rounded-xl border border-[#E8E5DE]">
                      <img
                        src={item.imageDataUrl}
                        alt={item.name}
                        className="aspect-[4/5] w-full bg-[#F8F7F4] object-contain"
                      />
                      <p className="truncate px-1.5 py-1 text-[11px]">{item.name}</p>
                    </div>
                  ))}
                </div>
              )}

              {r.skipped.length > 0 && (
                <div className="mt-3 space-y-2">
                  {r.skipped.map((s) => (
                    <div
                      key={s.key}
                      className="flex items-center gap-2 rounded-xl border border-dashed border-[#E0DCD3] bg-[#FBFAF8] p-2"
                    >
                      <img
                        src={s.garment.imageDataUrl}
                        alt="偵測到的衣物"
                        className="h-14 w-11 shrink-0 rounded-md bg-[#F8F7F4] object-contain"
                      />
                      <span className="text-[11px] text-[#9A968D]">≈</span>
                      <img
                        src={s.match.imageDataUrl}
                        alt={s.match.name}
                        className="h-14 w-11 shrink-0 rounded-md bg-[#F8F7F4] object-contain"
                      />
                      <div className="min-w-0 flex-1 text-[11px] leading-snug">
                        <p className="truncate text-[#242422]">同「{s.match.name}」</p>
                        <p className="text-[#9A968D]">相似度 {Math.round(s.score * 100)}%</p>
                      </div>
                      <button
                        type="button"
                        disabled={s.forceAdded || busy}
                        onClick={() => void handleForceAdd(r.key, s.key)}
                        className="shrink-0 rounded-lg border border-[#E8E5DE] bg-white px-2 py-1 text-[11px] font-medium text-[#57544E] hover:bg-[#EAE6DF] disabled:opacity-50"
                      >
                        {s.forceAdded ? '已加入' : '不是，仍要加入'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
