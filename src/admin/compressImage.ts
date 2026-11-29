/**
 * Shrinks a picture in the browser before it is uploaded.
 *
 * Why this exists: the CMS used to store whatever file was chosen, and a
 * phone or a render tool hands you a PNG. PNG is lossless — it is for
 * logos and flat graphics — so photographs came out at two and a half
 * megabytes each. Nineteen of them made 26MB of images on the home page,
 * and the slowest took almost nine seconds to arrive.
 *
 * Supabase can resize on request, but only on a paid plan, and that one
 * is not enabled here. So the file has to be the right size before it
 * leaves the editor's browser.
 *
 * Nothing is thrown away blindly: the re-encoded file is only used when
 * it is actually smaller, so a logo or an already-optimised image is
 * uploaded untouched rather than being made worse.
 */

/** Longest edge of a stored image. Twice the widest slot it can land in. */
const MAX_EDGE = 2200;
/** High enough that a photograph shows no artefacts at full width. */
const QUALITY = 0.82;
/** Below this, re-encoding is not worth the loss. */
const SKIP_UNDER_BYTES = 180 * 1024;

export type CompressionResult = {
  file: File;
  /** What changed, for the editor to see rather than guess at. */
  note: string;
};

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read that image."));
    };
    img.src = url;
  });
}

function toBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

const kb = (bytes: number) => `${Math.round(bytes / 1024)}KB`;

export async function compressImage(file: File): Promise<CompressionResult> {
  /* SVGs are text and already small; GIFs may be animated and canvas
     would flatten them to one frame. Neither belongs in this path. */
  if (!file.type.startsWith("image/") || /svg|gif/i.test(file.type)) {
    return { file, note: "" };
  }

  if (file.size < SKIP_UNDER_BYTES) {
    return { file, note: `${kb(file.size)}, left as it is` };
  }

  let img: HTMLImageElement;
  try {
    img = await loadImage(file);
  } catch {
    // Unreadable here does not mean unusable: let the server have it.
    return { file, note: "" };
  }

  const scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height));
  const width = Math.round(img.width * scale);
  const height = Math.round(img.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { file, note: "" };
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, width, height);

  /* WebP keeps transparency and is far smaller than JPEG at the same
     quality; JPEG is the fallback for a browser that cannot write it. */
  let blob = await toBlob(canvas, "image/webp", QUALITY);
  let extension = "webp";
  if (!blob || blob.type !== "image/webp") {
    blob = await toBlob(canvas, "image/jpeg", QUALITY);
    extension = "jpg";
  }

  if (!blob || blob.size >= file.size) {
    return {
      file,
      note: `${kb(file.size)}, already as small as it gets`,
    };
  }

  const base = file.name.replace(/\.[^.]+$/, "");
  const next = new File([blob], `${base}.${extension}`, { type: blob.type });
  const saved = Math.round((1 - next.size / file.size) * 100);

  return {
    file: next,
    note:
      `${kb(file.size)} → ${kb(next.size)} (${saved}% smaller` +
      (scale < 1 ? `, resized to ${width}px wide)` : ")"),
  };
}
