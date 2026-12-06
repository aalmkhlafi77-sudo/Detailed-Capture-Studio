// Procedural multi-resolution synthetic museum tapestry/artifact dataset generator.
// Renders a high-resolution master artwork canvas first, then produces:
// 1. Overview photograph (downsampled cleanly to 960x640)
// 2. Three genuinely higher-resolution overlapping close-ups (~2.4x detail) with subtle perspective/exposure shifts
// 3. One intentional out-of-focus blurry test shot to prove honest automatic rejection

function drawMasterScene(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Rich textured linen/parchment background
  ctx.fillStyle = '#e8dfd1';
  ctx.fillRect(0, 0, w, h);

  // Subtle weave grid & organic fibers scaled to master resolution
  const step = Math.max(4, Math.round(w / 320));
  ctx.lineWidth = Math.max(1, w / 1800);
  for (let y = 0; y < h; y += step) {
    ctx.strokeStyle = y % (step * 2) === 0 ? 'rgba(95, 76, 52, 0.14)' : 'rgba(130, 108, 78, 0.08)';
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  for (let x = 0; x < w; x += step) {
    ctx.strokeStyle = x % (step * 2) === 0 ? 'rgba(84, 65, 42, 0.12)' : 'rgba(120, 98, 70, 0.07)';
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // Ornate border frame
  const m = w * 0.06;
  ctx.strokeStyle = '#7c2d12';
  ctx.lineWidth = w * 0.012;
  ctx.strokeRect(m, m, w - 2 * m, h - 2 * m);
  ctx.strokeStyle = '#1e3a5f';
  ctx.lineWidth = w * 0.005;
  ctx.strokeRect(m * 1.45, m * 1.45, w - 2.9 * m, h - 2.9 * m);

  // Unique asymmetric geometric medallions + Arabic/Latin specimen markers for non-ambiguous ORB landmarks
  const medallions = [
    { cx: w * 0.24, cy: h * 0.34, r: h * 0.17, hue: '#991b1b', code: 'M-01 · 1842', star: 12 },
    { cx: w * 0.50, cy: h * 0.50, r: h * 0.22, hue: '#0f4c5c', code: 'CENTRAL SEAL · 240 KNOTS', star: 16 },
    { cx: w * 0.77, cy: h * 0.36, r: h * 0.16, hue: '#92400e', code: 'M-03 · INDIGO', star: 10 },
    { cx: w * 0.30, cy: h * 0.74, r: h * 0.13, hue: '#3f6212', code: 'WARP-44', star: 8 },
  ];

  medallions.forEach((med, idx) => {
    ctx.save();
    ctx.translate(med.cx, med.cy);
    ctx.fillStyle = med.hue;
    ctx.beginPath();
    ctx.arc(0, 0, med.r, 0, Math.PI * 2);
    ctx.fill();

    // Inner filigree spokes & stitches visible sharply only at close-up resolution
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = Math.max(1.2, w / 900);
    for (let k = 0; k < med.star * 2; k++) {
      const ang = (k * Math.PI) / med.star;
      const rIn = k % 2 === 0 ? med.r * 0.25 : med.r * 0.52;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * rIn, Math.sin(ang) * rIn);
      ctx.lineTo(Math.cos(ang) * med.r * 0.92, Math.sin(ang) * med.r * 0.92);
      ctx.stroke();
    }

    // Concentric dashed rings & micro-dots
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = Math.max(1, w / 1000);
    ctx.beginPath();
    ctx.arc(0, 0, med.r * 0.74, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#fffbeb';
    ctx.beginPath();
    ctx.arc(0, 0, med.r * 0.34, 0, Math.PI * 2);
    ctx.fill();

    // Fine readable archival micro-inscription inside medallion
    ctx.fillStyle = '#1e293b';
    ctx.font = `700 ${Math.round(med.r * 0.14)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(med.code, 0, -med.r * 0.06);
    ctx.font = `500 ${Math.round(med.r * 0.11)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(`SPEC-${idx + 101}A`, 0, med.r * 0.11);

    // Corner micro-beads around medallion for rich distinctive keypoints
    for (let b = 0; b < 24; b++) {
      const a = (b * Math.PI * 2) / 24;
      const bx = Math.cos(a) * med.r * 1.12;
      const by = Math.sin(a) * med.r * 1.12;
      ctx.fillStyle = b % 2 === 0 ? '#1e3a5f' : '#b45309';
      ctx.fillRect(bx - w * 0.004, by - w * 0.004, w * 0.008, w * 0.008);
    }
    ctx.restore();
  });

  // Woven motif bands connecting medallions (unique angles/lengths so no translational ambiguity)
  const ribbons = [
    [0.12, 0.18, 0.42, 0.24],
    [0.56, 0.22, 0.88, 0.16],
    [0.14, 0.56, 0.36, 0.62],
    [0.64, 0.68, 0.86, 0.84],
  ];
  ribbons.forEach(([x1, y1, x2, y2], rIdx) => {
    const px1 = x1 * w, py1 = y1 * h, px2 = x2 * w, py2 = y2 * h;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = Math.max(1.5, w / 700);
    ctx.beginPath();
    ctx.moveTo(px1, py1);
    ctx.lineTo(px2, py2);
    ctx.stroke();
    const steps = 18;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = px1 + (px2 - px1) * t;
      const y = py1 + (py2 - py1) * t;
      ctx.fillStyle = (s + rIdx) % 3 === 0 ? '#dc2626' : '#0f766e';
      ctx.beginPath();
      ctx.arc(x, y, w * 0.0045, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // Printed ruler scale bar at top-left (10 cm reference)
  const rx = w * 0.09;
  const ry = h * 0.11;
  const rw = w * 0.18;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(rx, ry, rw, h * 0.012);
  ctx.font = `600 ${Math.round(w * 0.013)}px "JetBrains Mono", monospace`;
  ctx.fillText('10 cm REF', rx, ry - h * 0.012);

  return c;
}

async function canvasToFile(canvas: HTMLCanvasElement, filename: string, mime = 'image/png', quality = 0.94): Promise<File> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode sample frame'))), mime, quality);
  });
  return new File([blob], filename, { type: mime });
}

export interface GeneratedSampleSet {
  overview: File;
  closeups: File[];
}

export async function generateSampleDataset(includeBlurryTest = true): Promise<GeneratedSampleSet> {
  // Master scene at 2400x1600 -> overview 960x640 (2.5x true optical resolution ratio!)
  const master = drawMasterScene(2400, 1600);

  const ovCanvas = document.createElement('canvas');
  ovCanvas.width = 960;
  ovCanvas.height = 640;
  const ovCtx = ovCanvas.getContext('2d')!;
  ovCtx.imageSmoothingEnabled = true;
  ovCtx.imageSmoothingQuality = 'high';
  ovCtx.drawImage(master, 0, 0, 960, 640);
  const overview = await canvasToFile(ovCanvas, 'sample_tapestry_overview.png', 'image/png');
  ovCanvas.width = 0;
  ovCanvas.height = 0;

  // 3 sharp overlapping close-up crops from master (leaves bottom-right ~20% as an intentional uncovered gap!)
  const regions = [
    { name: 'closeup_01_left_medallion.png', sx: 140, sy: 140, sw: 980, sh: 720, outW: 980, outH: 720, rot: 0.025, gain: 1.04 },
    { name: 'closeup_02_center_seal.png', sx: 680, sy: 340, sw: 1020, sh: 740, outW: 1020, outH: 740, rot: -0.02, gain: 0.96 },
    { name: 'closeup_03_right_indigo.png', sx: 1240, sy: 180, sw: 980, sh: 720, outW: 980, outH: 720, rot: 0.018, gain: 1.02 },
  ];

  const closeups: File[] = [];
  for (const r of regions) {
    const cc = document.createElement('canvas');
    cc.width = r.outW;
    cc.height = r.outH;
    const ctx = cc.getContext('2d')!;
    ctx.save();
    ctx.fillStyle = '#e8dfd1';
    ctx.fillRect(0, 0, r.outW, r.outH);
    ctx.translate(r.outW / 2, r.outH / 2);
    ctx.rotate(r.rot);
    ctx.filter = `brightness(${r.gain})`;
    const cropCx = r.sx + r.sw / 2;
    const cropCy = r.sy + r.sh / 2;
    ctx.drawImage(master, -cropCx, -cropCy, master.width, master.height);
    ctx.restore();
    closeups.push(await canvasToFile(cc, r.name, 'image/png'));
    cc.width = 0;
    cc.height = 0;
  }

  if (includeBlurryTest) {
    // Deliberately severe optical defocus test frame over bottom-left region -> tests automatic quality gate rejection
    const bc = document.createElement('canvas');
    bc.width = 840;
    bc.height = 600;
    const bCtx = bc.getContext('2d')!;
    bCtx.filter = 'blur(8px)';
    bCtx.drawImage(master, 280, 820, 840, 600, 0, 0, 840, 600);
    closeups.push(await canvasToFile(bc, 'closeup_04_blurry_test.png', 'image/png'));
    bc.width = 0;
    bc.height = 0;
  }

  master.width = 0;
  master.height = 0;
  return { overview, closeups };
}
