const MAX_IMAGE_DIMENSION = 1080;
// WebP (JPEG where WebP isn't supported) at ~75% looks the same on a phone screen at a fraction of the size.
const IMAGE_QUALITY = 0.75;
const MAX_COMPRESSED_IMAGE_BYTES = 300 * 1024;
const MAX_SOURCE_IMAGE_BYTES = 25 * 1024 * 1024;
export const MAX_VIDEO_UPLOAD_BYTES = 25 * 1024 * 1024;

const canvasBlob = (canvas, type, quality) => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => {
    if (blob) resolve(blob);
    else reject(new Error('Could not compress this image. Please try another photo.'));
  }, type, quality);
});

const loadBitmap = async (file) => {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // Use the image element fallback in browsers that expose but cannot decode this format.
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read this image. Please try another photo.'));
    };
    image.src = url;
  });
};

export const compressImageFile = async (file) => {
  if (!file?.type?.startsWith('image/')) return file;
  if (file.size > MAX_SOURCE_IMAGE_BYTES) {
    throw new Error('Images must be 25 MB or smaller before compression.');
  }

  const image = await loadBitmap(file);
  try {
    const sourceWidth = image.width || image.naturalWidth;
    const sourceHeight = image.height || image.naturalHeight;
    if (!sourceWidth || !sourceHeight) throw new Error('This image has invalid dimensions.');
    if (file.type === 'image/gif') {
      if (file.size > MAX_COMPRESSED_IMAGE_BYTES
        || Math.max(sourceWidth, sourceHeight) > MAX_IMAGE_DIMENSION) {
        throw new Error('Animated GIFs must be 300 KB or smaller and 1080 px or smaller to preserve animation.');
      }
      return file;
    }
    if (['image/webp', 'image/jpeg'].includes(file.type)
      && file.size <= MAX_COMPRESSED_IMAGE_BYTES
      && Math.max(sourceWidth, sourceHeight) <= MAX_IMAGE_DIMENSION) return file;

    let dimension = Math.min(MAX_IMAGE_DIMENSION, Math.max(sourceWidth, sourceHeight));
    let quality = IMAGE_QUALITY;
    let blob = null;
    let attempts = 0;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image compression is unavailable in this browser.');

    // Always try once: an image smaller than 256 px still needs converting.
    while (attempts < 24 && (attempts === 0 || dimension >= 256)) {
      attempts += 1;
      const scale = Math.min(1, dimension / Math.max(sourceWidth, sourceHeight));
      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(sourceHeight * scale));
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);

      blob = await canvasBlob(canvas, 'image/webp', quality);
      if (blob.type !== 'image/webp') blob = await canvasBlob(canvas, 'image/jpeg', quality);
      if (blob.size <= MAX_COMPRESSED_IMAGE_BYTES) break;

      if (quality > 0.58) {
        quality = Math.max(0.55, quality - 0.07);
      } else {
        dimension = Math.max(256, Math.floor(dimension * 0.82));
        quality = IMAGE_QUALITY;
      }
    }

    if (!blob || blob.size > MAX_COMPRESSED_IMAGE_BYTES) {
      throw new Error('This image could not be compressed below 300 KB. Choose a smaller image.');
    }
    const extension = blob.type === 'image/webp' ? 'webp' : 'jpg';
    const basename = file.name?.replace(/\.[^.]+$/, '') || 'image';
    return new File([blob], `${basename}.${extension}`, {
      type: blob.type,
      lastModified: Date.now()
    });
  } finally {
    image.close?.();
  }
};

export const prepareMediaForUpload = async (file) => {
  if (!file) throw new Error('Choose a file to upload.');
  if (file.type.startsWith('video/') && file.size > MAX_VIDEO_UPLOAD_BYTES) {
    throw new Error('Please choose a video under 25 MB');
  }
  return file.type.startsWith('image/') ? compressImageFile(file) : file;
};
