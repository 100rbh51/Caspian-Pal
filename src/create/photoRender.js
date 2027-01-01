// Crop, rotate, zoom and filters drawn the same way for the editor's preview and the saved photo.
export const ASPECTS = ['Original', '1:1', '4:5', '16:9', '9:16'];

const ratioOf = (aspect, image, quarter) => {
  if (aspect === 'Original') return quarter ? image.height / image.width : image.width / image.height;
  const [w, h] = aspect.split(':').map(Number);
  return w / h;
};

/** Sizes the canvas (`width` is the output's long side at most) and draws the photo on it. */
export function renderPhoto(canvas, image, { aspect = 'Original', rotation = 0, flipped = false, zoom = 1, offset = { x: 0, y: 0 }, filter = '', vignette = 0 }, longSide = 1440) {
  const quarter = Math.abs(rotation) % 180 === 90;
  const ratio = ratioOf(aspect, image, quarter);
  const side = Math.min(longSide, Math.max(image.width, image.height, 1080));
  const width = Math.round(ratio >= 1 ? side : side * ratio);
  const height = Math.round(ratio >= 1 ? side / ratio : side);
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This photo could not be edited on this device.');

  // The part of the photo that is kept, in the photo's own orientation.
  const sourceRatio = quarter ? 1 / ratio : ratio;
  let sw = image.width;
  let sh = image.height;
  if (image.width / image.height > sourceRatio) sw = image.height * sourceRatio;
  else sh = image.width / sourceRatio;
  sw /= zoom;
  sh /= zoom;
  const sx = ((image.width - sw) / 2) * (1 + offset.x);
  const sy = ((image.height - sh) / 2) * (1 + offset.y);

  context.save();
  context.translate(width / 2, height / 2);
  context.rotate((rotation * Math.PI) / 180);
  context.scale(flipped ? -1 : 1, 1);
  context.filter = filter || 'none';
  const dw = quarter ? height : width;
  const dh = quarter ? width : height;
  context.drawImage(image, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
  context.restore();

  if (vignette > 0) {
    const gradient = context.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.22, width / 2, height / 2, Math.max(width, height) * 0.72);
    gradient.addColorStop(0, 'rgba(0,0,0,0)');
    gradient.addColorStop(1, `rgba(0,0,0,${vignette / 100})`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
  }
  return context;
}
