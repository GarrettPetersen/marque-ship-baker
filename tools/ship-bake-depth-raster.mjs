// The production pixel-center and depth test used by both authoring tools.
// A sampler can skip a cutout before its fragment claims depth.
export function rasterizeDepthTriangle(points, viewport, depth, sample) {
  const [a, b, c] = points;
  const minX = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
  const minY = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
  const maxX = Math.min(viewport.width - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
  const maxY = Math.min(viewport.height - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
  const area = edge(a, b, c.x, c.y);

  if (Math.abs(area) < 0.00001) return;

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const w0 = edge(b, c, px, py) / area;
      const w1 = edge(c, a, px, py) / area;
      const w2 = edge(a, b, px, py) / area;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;

      const z = w0 * a.z + w1 * b.z + w2 * c.z;
      const index = x + y * viewport.width;
      if (z <= depth[index]) continue;

      if (sample(index, w0, w1, w2) !== false) depth[index] = z;
    }
  }
}

export function edge(a, b, x, y) {
  return (x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x);
}
