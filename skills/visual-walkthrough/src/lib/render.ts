import { bounds, type Mark } from "../../shared/walkthrough";

const MAX_SIDE = 2400;
const RED = "#d7312e";

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load a screenshot to draw the marks on"));
    image.src = src;
  });
}

/**
 * Draws the user's marks, numbered as in the feedback list, onto a copy of the screenshot.
 * @param items every comment on this screen, in order; ones without a mark keep their number but draw nothing
 * @param label the text on each mark's chip
 * @returns a PNG data URL
 */
export async function renderAnnotated(
  src: string,
  items: { mark?: Mark }[],
  label = (index: number) => String(index + 1),
): Promise<string> {
  const image = await load(src);
  const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const w = Math.round(image.naturalWidth * scale);
  const h = Math.round(image.naturalHeight * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not draw the marks on a screenshot");
  ctx.drawImage(image, 0, 0, w, h);

  const r = Math.max(11, Math.round(Math.max(w, h) / 90));
  ctx.lineWidth = Math.max(2, r / 4.5);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = RED;

  items.forEach(({ mark }, index) => {
    if (!mark) return;
    const box = bounds(mark);
    if (mark.kind === "box") {
      ctx.fillStyle = "rgb(215 49 46 / 0.1)";
      ctx.fillRect(box.x * w, box.y * h, box.w * w, box.h * h);
      ctx.strokeRect(box.x * w, box.y * h, box.w * w, box.h * h);
    } else if (mark.kind === "draw") {
      ctx.beginPath();
      mark.points.forEach(([x, y], i) => (i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h)));
      ctx.stroke();
    }
    const [cx, cy] = mark.kind === "draw" ? (mark.points[0] ?? [box.x, box.y]) : [box.x, box.y];
    ctx.beginPath();
    ctx.arc(cx * w, cy * h, r, 0, Math.PI * 2);
    ctx.fillStyle = RED;
    ctx.fill();
    ctx.save();
    ctx.strokeStyle = "#fff";
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = "#fff";
    ctx.font = `600 ${Math.round(r * 1.15)}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label(index), cx * w, cy * h + r * 0.06);
  });
  return canvas.toDataURL("image/png");
}
