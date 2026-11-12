/** Original visual lens approximation. Coordinates and strengths are CSS pixels.
 * Not a full Snell/3D ray tracer. The interior remains neutral and text is never filtered.
 */
export function finite(value, fallback, min, max) {
  const n = Number(value);
  return Math.min(max, Math.max(min, Number.isFinite(n) ? n : fallback));
}

export function roundedRectDistance(x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  const qx = Math.abs(x - width / 2) - (width / 2 - r);
  const qy = Math.abs(y - height / 2) - (height / 2 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function normal(x, y, w, h, r) {
  const px = x - w / 2, py = y - h / 2;
  const qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r);
  if (qx > 0 && qy > 0) {
    const len = Math.hypot(qx, qy);
    return [Math.sign(px) * qx / len, Math.sign(py) * qy / len];
  }
  return qx > qy ? [Math.sign(px), 0] : [0, Math.sign(py)];
}

/** Encode [-1,1] in [1,255]. The transfer maps byte 128 to 0.5 algebraically;
 * an engine may still quantize intermediate filter surfaces.
 * channel' = channel * (255/254) - 1/254.
 * feDisplacementMap then uses displacement = scale * (channel' - 0.5).
 */
export function createDisplacementField(options = {}) {
  const width = finite(options.width, 1, 1, 8192);
  const height = finite(options.height, 1, 1, 8192);
  const radius = finite(options.radius, 24, 0, Math.min(width, height) / 2);
  const edge = finite(options.edge, 18, 1, Math.min(width, height) / 2);
  const maxPixels = finite(options.maxPixels, 196608, 1024, 524288);
  const maxSide = finite(options.maxSide, 768, 32, 1024);
  const ratio = Math.min(1, maxSide / width, maxSide / height, Math.sqrt(maxPixels / (width * height)));
  const mapWidth = Math.max(1, Math.floor(width * ratio));
  const mapHeight = Math.max(1, Math.floor(height * ratio));
  const data = new Uint8ClampedArray(mapWidth * mapHeight * 4);
  for (let y = 0; y < mapHeight; y++) {
    for (let x = 0; x < mapWidth; x++) {
      const px = (x + 0.5) * width / mapWidth, py = (y + 0.5) * height / mapHeight;
      const d = roundedRectDistance(px, py, width, height, radius);
      const t = Math.min(1, Math.max(0, -d / edge));
      const bend = d <= 0 ? Math.sin(Math.PI * t) ** 2 : 0;
      const [nx, ny] = normal(px, py, width, height, radius);
      const i = (y * mapWidth + x) * 4;
      data[i] = Math.round(128 + 127 * nx * bend);
      data[i + 1] = Math.round(128 + 127 * ny * bend);
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }
  return { width: mapWidth, height: mapHeight, data };
}
