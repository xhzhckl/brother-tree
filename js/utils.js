import * as THREE from 'three';

/** Frame-rate independent damping factor: 1 - e^(-k·dt). */
export function damp(k, dt) {
  return 1 - Math.exp(-k * dt);
}

/** Red/white diagonal stripes for the little candy canes on the tree. */
export function createCaneTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#880000';
  ctx.beginPath();
  for (let i = -128; i < 256; i += 32) {
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 32, 128);
    ctx.lineTo(i + 16, 128);
    ctx.lineTo(i - 16, 0);
  }
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const CARDS = [
  { lines: ['WISH U', 'HAPPY', 'EVERY DAY'], bg: ['#30240e', '#070604'], motif: 'star' },
  { lines: ['MERRY', 'CHRISTMAS'], bg: ['#133428', '#030908'], motif: 'snow' },
  { lines: ['ALL THE BEST', 'FOR YOU'], bg: ['#301318', '#090405'], motif: 'heart' },
  { lines: ['MAY ALL', 'YOUR WISHES', 'COME TRUE'], bg: ['#151a38', '#04050c'], motif: 'star' },
  { lines: ['HELLO', 'WINTER', 'STARRY NIGHT'], bg: ['#122c33', '#030808'], motif: 'snow' },
];

function drawMotif(ctx, kind, cx, cy) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(240, 205, 119, 0.9)';
  ctx.strokeStyle = 'rgba(240, 205, 119, 0.9)';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';

  if (kind === 'heart') {
    ctx.beginPath();
    ctx.moveTo(0, 11);
    ctx.bezierCurveTo(-26, -7, -13, -22, 0, -8);
    ctx.bezierCurveTo(13, -22, 26, -7, 0, 11);
    ctx.fill();
  } else if (kind === 'snow') {
    for (let i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -18);
      ctx.moveTo(0, -11);
      ctx.lineTo(-7, -18);
      ctx.moveTo(0, -11);
      ctx.lineTo(7, -18);
      ctx.stroke();
    }
  } else {
    // four-point star
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 4;
      const r = i % 2 === 0 ? 22 : 5;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function fitFont(ctx, lines, maxWidth) {
  const font = (px) => `500 ${px}px "Cinzel", "Times New Roman", Georgia, serif`;
  let size = lines.length >= 3 ? 58 : 75;
  for (; size > 26; size -= 2) {
    ctx.font = font(size);
    const widest = Math.max(...lines.map((line) => ctx.measureText(line).width));
    if (widest <= maxWidth) break;
  }
  return { font: font(size), size };
}

/**
 * In the video, photos start from gold-framed black cards ("WISH U / HAPPY").
 * These canvas cards stand in for real memories until a photo is uploaded.
 */
export function createPlaceholderTexture(index) {
  const size = 512;
  const card = CARDS[((index % CARDS.length) + CARDS.length) % CARDS.length];
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const bg = ctx.createRadialGradient(size * 0.5, size * 0.43, 20, size * 0.5, size * 0.5, size * 0.72);
  bg.addColorStop(0, card.bg[0]);
  bg.addColorStop(0.62, card.bg[1]);
  bg.addColorStop(1, '#020202');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // A very quiet vignette + grain feel, keeping the original gold-on-black mood.
  const vignette = ctx.createRadialGradient(size / 2, size / 2, size * 0.25, size / 2, size / 2, size * 0.74);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, size, size);

  // Double gold frame, echoing the 3D gold box around this card.
  ctx.strokeStyle = 'rgba(240, 205, 119, 0.95)';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, size - 48, size - 48);
  ctx.strokeStyle = 'rgba(240, 205, 119, 0.25)';
  ctx.lineWidth = 1;
  ctx.strokeRect(36, 36, size - 72, size - 72);

  // Tiny ornament + caps line.
  ctx.save();
  ctx.fillStyle = 'rgba(240, 205, 119, 0.76)';
  ctx.font = '400 13px "Cinzel", "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('A LITTLE MEMORY', size / 2, 82);
  ctx.restore();

  const { font, size: px } = fitFont(ctx, card.lines, size - 112);
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#edca7b';
  ctx.shadowColor = 'rgba(255, 205, 96, 0.28)';
  ctx.shadowBlur = 18;
  const lineHeight = px * 1.2;
  const total = lineHeight * (card.lines.length - 1);
  const startY = size * 0.49 - total / 2;
  card.lines.forEach((line, i) => {
    ctx.fillText(line, size / 2, startY + i * lineHeight);
  });
  ctx.shadowBlur = 0;

  // Thin flourish under the copy.
  const lineY = Math.max(startY + total + px * 0.85, 348);
  ctx.strokeStyle = 'rgba(240, 205, 119, 0.42)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(size / 2 - 44, lineY);
  ctx.lineTo(size / 2 - 14, lineY);
  ctx.moveTo(size / 2 + 14, lineY);
  ctx.lineTo(size / 2 + 44, lineY);
  ctx.stroke();
  drawMotif(ctx, card.motif, size / 2, Math.min(lineY + 46, 444));

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
