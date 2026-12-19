import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { fileURLToPath } from 'node:url';

const font = fileURLToPath(import.meta.resolve('@fontsource/inter/files/inter-latin-700-normal.woff'));
if (!GlobalFonts.registerFromPath(font, 'Signal')) throw new Error('Cannot load the share card font');

// Rasterise the actual masthead mark once per build.
export async function shareRenderer(mark) {
  const logo = await loadImage(Buffer.from(mark.replaceAll('currentColor', '#60A5FA')
    .replace('width="28" height="28"', 'width="68" height="68"')));
  return (title, stat) => {
    const canvas = createCanvas(1200, 630);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, 1200, 630);
    ctx.drawImage(logo, 66, 54, 68, 68);
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 40px Signal';
    ctx.fillText('Signal Tech', 148, 103);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '700 24px Signal';
    ctx.textAlign = 'right';
    ctx.fillText('signaltechnews.com', 1124, 97);
    ctx.textAlign = 'left';

    // Fit long editorial titles without losing the last words or hitting the pill.
    const words = title.trim().split(/\s+/);
    let lines, size;
    for (size = 76; size >= 32; size -= 2) {
      ctx.font = `700 ${size}px Signal`;
      lines = [''];
      for (const word of words) {
        const next = (lines.at(-1) + ' ' + word).trim();
        if (lines.at(-1) && ctx.measureText(next).width > 1048) lines.push(word);
        else lines[lines.length - 1] = next;
      }
      if (lines.length * size * 1.15 <= 308) break;
    }
    if (size < 32) throw new Error('Share title too long: ' + title);
    ctx.fillStyle = '#F8FAFC';
    ctx.textBaseline = 'middle';
    lines.forEach((line, i) => ctx.fillText(line, 76, 312 + (i - (lines.length - 1) / 2) * size * 1.15, 1048));

    ctx.font = '700 29px Signal';
    const width = Math.min(1048, ctx.measureText(stat).width + 46);
    ctx.fillStyle = '#172F55';
    ctx.beginPath();
    ctx.roundRect(76, 498, width, 66, 16);
    ctx.fill();
    ctx.fillStyle = '#93C5FD';
    ctx.fillText(stat, 99, 531, width - 46);
    return canvas.toBuffer('image/png');
  };
}
