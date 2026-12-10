// 37°NAV — 壁纸亮度自适应与 Dock 底部染色采样
const BRIGHT_THRESHOLD = 165;
const SAMPLE_DIM = 40;
let pendingTimer = 0;

function setDockTint(rgb) {
  const root = document.documentElement;
  if (!rgb) {
    root.style.removeProperty('--rb-dock-tint');
    return;
  }
  root.style.setProperty('--rb-dock-tint', `${rgb[0]}, ${rgb[1]}, ${rgb[2]}`);
}

function sampleImageColors(imageUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = SAMPLE_DIM;
        canvas.height = SAMPLE_DIM;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) { resolve(null); return; }
        ctx.drawImage(img, 0, 0, SAMPLE_DIM, SAMPLE_DIM);
        const { data } = ctx.getImageData(0, 0, SAMPLE_DIM, SAMPLE_DIM);
        const total = SAMPLE_DIM * SAMPLE_DIM;
        let lumSum = 0;
        let rBot = 0; let gBot = 0; let bBot = 0; let botCount = 0;
        const bottomStart = Math.floor(SAMPLE_DIM * 0.72);
        for (let y = 0; y < SAMPLE_DIM; y++) {
          for (let x = 0; x < SAMPLE_DIM; x++) {
            const idx = (y * SAMPLE_DIM + x) * 4;
            const r = data[idx]; const g = data[idx + 1]; const b = data[idx + 2];
            lumSum += 0.299 * r + 0.587 * g + 0.114 * b;
            if (y >= bottomStart) {
              rBot += r; gBot += g; bBot += b; botCount += 1;
            }
          }
        }
        const tint = botCount > 0
          ? [Math.round(rBot / botCount), Math.round(gBot / botCount), Math.round(bBot / botCount)]
          : null;
        resolve({ luminance: lumSum / total, tint });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
}

export function detectAndApplyBrightness(imageUrl, darken = 0.3) {
  clearTimeout(pendingTimer);
  if (!imageUrl) {
    clearBrightnessAdaptation();
    return;
  }
  pendingTimer = window.setTimeout(async () => {
    const result = await sampleImageColors(imageUrl);
    if (!result) {
      document.body?.classList.remove('bg-bright');
      setDockTint(null);
      return;
    }
    const effectiveLum = result.luminance * (1 - Math.min(0.9, Math.max(0, Number(darken) || 0)));
    document.body?.classList.toggle('bg-bright', effectiveLum > BRIGHT_THRESHOLD);
    setDockTint(result.tint);
  }, 160);
}

export function clearBrightnessAdaptation() {
  clearTimeout(pendingTimer);
  document.body?.classList.remove('bg-bright');
  setDockTint(null);
}
