import type { ClothingItem, SavedOutfit } from '../types/wardrobe';

function svgToDataUrl(svg: string): string {
  const minified = svg
    .trim()
    .replace(/>\s+</g, '><')
    .replace(/\s{2,}/g, ' ');
  return `data:image/svg+xml;utf8,${encodeURIComponent(minified)}`;
}

function makeTopSvg(fill: string, stroke: string, collarType: 'crew' | 'collar' | 'knit'): string {
  const detail =
    collarType === 'collar'
      ? `<path d="M98 58 L120 82 L142 58" fill="none" stroke="${stroke}" stroke-width="4" stroke-linejoin="round"/><line x1="120" y1="82" x2="120" y2="178" stroke="${stroke}" stroke-width="3" opacity="0.45"/>`
      : collarType === 'knit'
        ? `<path d="M95 58 Q120 76 145 58" fill="none" stroke="${stroke}" stroke-width="5" stroke-linecap="round"/><line x1="72" y1="184" x2="168" y2="184" stroke="${stroke}" stroke-width="3" stroke-dasharray="5 4" opacity="0.5"/>`
        : `<path d="M94 58 Q120 74 146 58" fill="none" stroke="${stroke}" stroke-width="4" stroke-linecap="round"/>`;

  return svgToDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><path d="M88 54 L52 72 L36 112 L64 124 L74 96 L74 192 L166 192 L166 96 L176 124 L204 112 L188 72 L152 54 Q120 68 88 54 Z" fill="${fill}" stroke="${stroke}" stroke-width="4.5" stroke-linejoin="round"/>${detail}</svg>`
  );
}

function makeBottomSvg(fill: string, stroke: string, style: 'chinos' | 'denim' | 'skirt'): string {
  if (style === 'skirt') {
    return svgToDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><path d="M78 50 L162 50 L186 188 L54 188 Z" fill="${fill}" stroke="${stroke}" stroke-width="4.5" stroke-linejoin="round"/><rect x="78" y="44" width="84" height="14" rx="3" fill="${fill}" stroke="${stroke}" stroke-width="4"/><line x1="104" y1="62" x2="96" y2="182" stroke="${stroke}" stroke-width="2.5" opacity="0.3"/><line x1="136" y1="62" x2="144" y2="182" stroke="${stroke}" stroke-width="2.5" opacity="0.3"/></svg>`
    );
  }

  const stitch =
    style === 'denim'
      ? `<line x1="120" y1="56" x2="120" y2="108" stroke="${stroke}" stroke-width="3" stroke-dasharray="4 3" opacity="0.6"/>`
      : `<line x1="94" y1="88" x2="88" y2="188" stroke="${stroke}" stroke-width="2.5" opacity="0.25"/><line x1="146" y1="88" x2="152" y2="188" stroke="${stroke}" stroke-width="2.5" opacity="0.25"/>`;

  return svgToDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><path d="M74 44 L166 44 L176 194 L134 194 L120 108 L106 194 L64 194 Z" fill="${fill}" stroke="${stroke}" stroke-width="4.5" stroke-linejoin="round"/><line x1="74" y1="58" x2="166" y2="58" stroke="${stroke}" stroke-width="3.5"/>${stitch}</svg>`
  );
}

function makeOuterwearSvg(fill: string, stroke: string, style: 'trench' | 'cardigan'): string {
  const detail =
    style === 'trench'
      ? `<path d="M98 50 L116 90 L102 98" fill="none" stroke="${stroke}" stroke-width="3.5" stroke-linejoin="round"/><path d="M142 50 L124 90 L138 98" fill="none" stroke="${stroke}" stroke-width="3.5" stroke-linejoin="round"/><line x1="72" y1="126" x2="168" y2="126" stroke="${stroke}" stroke-width="4"/><circle cx="110" cy="110" r="3" fill="${stroke}"/><circle cx="130" cy="110" r="3" fill="${stroke}"/>`
      : `<path d="M96 50 L120 98 L144 50" fill="none" stroke="${stroke}" stroke-width="4" stroke-linejoin="round"/><line x1="120" y1="98" x2="120" y2="194" stroke="${stroke}" stroke-width="3.5"/><circle cx="120" cy="118" r="3" fill="${stroke}"/><circle cx="120" cy="144" r="3" fill="${stroke}"/><circle cx="120" cy="170" r="3" fill="${stroke}"/>`;

  return svgToDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><path d="M90 48 L48 66 L34 156 L58 162 L72 94 L72 196 L168 196 L168 94 L182 162 L206 156 L192 66 L150 48 Z" fill="${fill}" stroke="${stroke}" stroke-width="4.5" stroke-linejoin="round"/>${detail}</svg>`
  );
}

function makeShoesSvg(fill: string, stroke: string): string {
  return svgToDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><path d="M52 146 L58 100 L92 104 L118 128 L178 136 C192 138 198 150 194 162 L48 162 Z" fill="${fill}" stroke="${stroke}" stroke-width="4.5" stroke-linejoin="round"/><rect x="46" y="158" width="150" height="14" rx="5" fill="#EFECE6" stroke="${stroke}" stroke-width="4"/><line x1="108" y1="122" x2="126" y2="114" stroke="${stroke}" stroke-width="3.5" stroke-linecap="round"/><line x1="120" y1="130" x2="138" y2="122" stroke="${stroke}" stroke-width="3.5" stroke-linecap="round"/></svg>`
  );
}

function makeAccessorySvg(fill: string, stroke: string): string {
  return svgToDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><path d="M90 92 C90 56 150 56 150 92" fill="none" stroke="${stroke}" stroke-width="5" stroke-linecap="round"/><path d="M64 92 L176 92 L184 188 L56 188 Z" fill="${fill}" stroke="${stroke}" stroke-width="4.5" stroke-linejoin="round"/><line x1="88" y1="118" x2="152" y2="118" stroke="${stroke}" stroke-width="3" opacity="0.45"/></svg>`
  );
}

let cachedDemoItems: readonly ClothingItem[] | null = null;
let cachedDemoOutfits: readonly SavedOutfit[] | null = null;

function buildDemoItemsTemplate(): readonly ClothingItem[] {
  const baseTime = 1730000000000;
  const makeItem = (
    item: Omit<ClothingItem, 'thumbnailDataUrl' | 'hasFullImage'>
  ): ClothingItem => ({
    ...item,
    thumbnailDataUrl: item.imageDataUrl,
    hasFullImage: true,
  });

  return [
    makeItem({
      id: 'demo-top-1',
      name: '純棉寬版白T恤',
      category: 'top',
      color: 'white',
      seasons: ['spring', 'summer', 'autumn'],
      imageDataUrl: makeTopSvg('#FFFFFF', '#3A3A36', 'crew'),
      needsWash: false,
      wearCount: 8,
      note: '重磅純棉材質，單穿或內搭都很舒服。',
      isDemo: true,
      createdAt: baseTime + 1000,
      updatedAt: baseTime + 1000,
    }),
    makeItem({
      id: 'demo-top-2',
      name: '水洗牛津布長袖襯衫',
      category: 'top',
      color: 'blue',
      seasons: ['spring', 'autumn', 'winter'],
      imageDataUrl: makeTopSvg('#7FA1C3', '#2F4863', 'collar'),
      needsWash: false,
      wearCount: 5,
      note: '微寬鬆版型，適合通勤或外搭針織衫。',
      isDemo: true,
      createdAt: baseTime + 2000,
      updatedAt: baseTime + 2000,
    }),
    makeItem({
      id: 'demo-top-3',
      name: '美麗諾圓領針織衫',
      category: 'top',
      color: 'gray',
      seasons: ['autumn', 'winter'],
      imageDataUrl: makeTopSvg('#9B9B96', '#3A3A36', 'knit'),
      needsWash: true,
      wearCount: 6,
      note: '穿滿三次記得平放手洗。',
      isDemo: true,
      createdAt: baseTime + 3000,
      updatedAt: baseTime + 3000,
    }),
    makeItem({
      id: 'demo-bottom-1',
      name: '直筒原色丹寧褲',
      category: 'bottom',
      color: 'navy',
      seasons: ['spring', 'autumn', 'winter'],
      imageDataUrl: makeBottomSvg('#2B3F5C', '#1D293B', 'denim'),
      needsWash: false,
      wearCount: 11,
      note: '百搭主力牛仔褲，褲腳可反摺。',
      isDemo: true,
      createdAt: baseTime + 4000,
      updatedAt: baseTime + 4000,
    }),
    makeItem({
      id: 'demo-bottom-2',
      name: '卡其斜紋休閒長褲',
      category: 'bottom',
      color: 'beige',
      seasons: ['spring', 'summer', 'autumn'],
      imageDataUrl: makeBottomSvg('#DDD2BA', '#5F5644', 'chinos'),
      needsWash: false,
      wearCount: 7,
      note: '清爽大地色，配白T或深藍襯衫都適合。',
      isDemo: true,
      createdAt: baseTime + 5000,
      updatedAt: baseTime + 5000,
    }),
    makeItem({
      id: 'demo-bottom-3',
      name: '炭黑垂墜感長裙',
      category: 'bottom',
      color: 'black',
      seasons: ['spring', 'summer', 'autumn', 'winter'],
      imageDataUrl: makeBottomSvg('#2C2C2A', '#151514', 'skirt'),
      needsWash: false,
      wearCount: 4,
      note: '鬆緊腰頭設計，四季皆可搭配。',
      isDemo: true,
      createdAt: baseTime + 6000,
      updatedAt: baseTime + 6000,
    }),
    makeItem({
      id: 'demo-outerwear-1',
      name: '防潑水連帽風衣',
      category: 'outerwear',
      color: 'olive',
      seasons: ['spring', 'autumn'],
      imageDataUrl: makeOuterwearSvg('#68704B', '#333824', 'trench'),
      needsWash: false,
      wearCount: 6,
      note: '騎車或微涼天氣必備防風外套。',
      isDemo: true,
      createdAt: baseTime + 7000,
      updatedAt: baseTime + 7000,
    }),
    makeItem({
      id: 'demo-outerwear-2',
      name: '亞麻混紡開襟外套',
      category: 'outerwear',
      color: 'brown',
      seasons: ['spring', 'autumn'],
      imageDataUrl: makeOuterwearSvg('#9C7250', '#4A3422', 'cardigan'),
      needsWash: false,
      wearCount: 3,
      note: '冷氣房外罩剛剛好。',
      isDemo: true,
      createdAt: baseTime + 8000,
      updatedAt: baseTime + 8000,
    }),
    makeItem({
      id: 'demo-shoes-1',
      name: '防潑水小白鞋',
      category: 'shoes',
      color: 'white',
      seasons: ['spring', 'summer', 'autumn', 'winter'],
      imageDataUrl: makeShoesSvg('#FFFFFF', '#3A3A36'),
      needsWash: false,
      wearCount: 15,
      note: '有足弓支撐鞋墊，久走不累。',
      isDemo: true,
      createdAt: baseTime + 9000,
      updatedAt: baseTime + 9000,
    }),
    makeItem({
      id: 'demo-accessory-1',
      name: '厚磅帆布托特包',
      category: 'accessory',
      color: 'beige',
      seasons: ['spring', 'summer', 'autumn', 'winter'],
      imageDataUrl: makeAccessorySvg('#EAE2CE', '#5B5342'),
      needsWash: false,
      wearCount: 12,
      note: '可放 A4 資料夾與 14 吋筆電。',
      isDemo: true,
      createdAt: baseTime + 10000,
      updatedAt: baseTime + 10000,
    }),
  ];
}

function buildDemoOutfitsTemplate(): readonly SavedOutfit[] {
  const baseTime = 1730000000000;
  return [
    {
      id: 'demo-outfit-1',
      name: '週末清爽日常',
      slots: {
        outerwearId: 'demo-outerwear-1',
        topId: 'demo-top-1',
        bottomId: 'demo-bottom-1',
        shoesId: 'demo-shoes-1',
        accessoryId: 'demo-accessory-1',
      },
      isDemo: true,
      createdAt: baseTime + 20000,
      updatedAt: baseTime + 20000,
    },
    {
      id: 'demo-outfit-2',
      name: '咖啡廳微正式通勤',
      slots: {
        outerwearId: 'demo-outerwear-2',
        topId: 'demo-top-2',
        bottomId: 'demo-bottom-2',
        shoesId: 'demo-shoes-1',
        accessoryId: 'demo-accessory-1',
      },
      isDemo: true,
      createdAt: baseTime + 21000,
      updatedAt: baseTime + 21000,
    },
  ];
}

export function createDemoItems(): ClothingItem[] {
  if (!cachedDemoItems) {
    cachedDemoItems = buildDemoItemsTemplate();
  }
  return cachedDemoItems.map((item) => ({
    ...item,
    seasons: [...item.seasons],
  }));
}

export function createDemoOutfits(): SavedOutfit[] {
  if (!cachedDemoOutfits) {
    cachedDemoOutfits = buildDemoOutfitsTemplate();
  }
  return cachedDemoOutfits.map((outfit) => ({
    ...outfit,
    slots: { ...outfit.slots },
    ...(outfit.layout ? { layout: { ...outfit.layout } } : {}),
  }));
}
