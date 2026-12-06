const allowed = /^(image\/(jpeg|png|webp|heic|heif))$/i;

export async function resizeMealPhoto(file, scan = false) {
  if (!file?.size || file.size > 24_000_000 || (file.type && !allowed.test(file.type))) {
    throw new Error('24MB以下のJPEG・PNG・WebP・HEIC画像を選んでください。');
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try { await image.decode(); }
    catch { throw new Error('写真を開けませんでした。JPEGで選び直してください。'); }
    const canvas = document.createElement('canvas');
    const draw = canvas.getContext('2d', { alpha: false });
    let blob;
    for (const cap of (scan ? [2200, 1800, 1400] : [1200, 960, 768])) {
      const scale = Math.min(1, cap / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      draw.fillStyle = '#fff';
      draw.fillRect(0, 0, canvas.width, canvas.height);
      draw.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.8, 0.72]) {
        blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (blob?.size <= (scan ? 1_600_000 : 170_000)) return blob;
      }
    }
    if (!blob || blob.size > 2_000_000) throw new Error('写真を小さくできませんでした。');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function mealSearchLinks(name) {
  const keyword = encodeURIComponent(name);
  return {
    cookpad: 'https://cookpad.com/jp/search/' + keyword,
    kurashiru: 'https://www.kurashiru.com/search?query=' + keyword,
  };
}
