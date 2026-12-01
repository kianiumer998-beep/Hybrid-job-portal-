const MAX_IMAGE_DIMENSION = 1600;
const COMPRESSION_THRESHOLD_CHARS = 320_000;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read image file as data URL.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read receipt image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode receipt image.'));
    img.src = src;
  });
}

export async function readAndCompressReceiptImage(
  file: File,
  maxBytes: number = 5 * 1024 * 1024
): Promise<string> {
  if (file.size > maxBytes) {
    throw new Error(`Receipt image must be under ${Math.round(maxBytes / (1024 * 1024))}MB.`);
  }

  const originalDataUrl = await readFileAsDataUrl(file);
  if (originalDataUrl.length <= COMPRESSION_THRESHOLD_CHARS) {
    return originalDataUrl;
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return originalDataUrl;
  }

  try {
    const img = await loadImageElement(originalDataUrl);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) return originalDataUrl;

    const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(width, height));
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return originalDataUrl;

    // Fill white background so transparent PNGs convert cleanly to JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    let compressed = canvas.toDataURL('image/jpeg', 0.82);
    if (compressed.length > 750_000) {
      compressed = canvas.toDataURL('image/jpeg', 0.72);
    }

    if (
      compressed.startsWith('data:image/jpeg;base64,') &&
      compressed.length < originalDataUrl.length
    ) {
      return compressed;
    }
    return originalDataUrl;
  } catch {
    return originalDataUrl;
  }
}
