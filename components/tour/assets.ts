// Manzara fayllarini yuklash: suratlar va siqilgan 3D shakl (public/tour/v3/scene)

type MeshHeader = {
  /** Koordinatalar shu songa bo'linsa metr chiqadi */
  scale: number;
  uvShift: number;
  near: { texture: 'building' | 'grounds'; water: boolean; vertices: number; indices: number; step: number }[];
  ground: { x: number; y: number; step: number; columns: number; rows: number };
  hills: { rings: number; spokes: number; textured: number; x: number; y: number; indices: number };
  /** Osmon suratining chegaralari, gradus: azimut boshi va oxiri, balandlik boshi va oxiri */
  sky: [number, number, number, number];
  /** Quyidagi ketma-ketlikda siqilgan baytlar (deflate, base64) */
  data: string;
};

export type NearPart = {
  texture: 'building' | 'grounds';
  water: boolean;
  /** Har uch 16 bayt: joyi 3 x int16, material 1 bayt, normal 3 x int8, uv 2 x uint16 */
  vertices: ArrayBuffer;
  indices: Uint32Array;
};

export type Mesh = {
  scale: number;
  sky: [number, number, number, number];
  near: NearPart[];
  /** Uzoq tepaliklar. Har uch 16 bayt: joyi 3 x float32, uv 2 x uint16 */
  hills: { vertices: ArrayBuffer; indices: Uint32Array };
  /** Yer balandligi, metr: kamera yer ostiga kirib ketmasligi uchun */
  ground: MeshHeader['ground'] & { heights: Float32Array };
};

export async function loadImage(url: string, signal: AbortSignal): Promise<ImageBitmap | HTMLImageElement> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const blob = await response.blob();
  try {
    return await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  } catch {
    // Eski Safari sozlamalarni tushunmaydi
    const image = new Image();
    image.src = URL.createObjectURL(blob);
    await image.decode();
    URL.revokeObjectURL(image.src);
    return image;
  }
}

export async function loadMesh(url: string, signal: AbortSignal): Promise<Mesh> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const header: MeshHeader = await response.json();
  const packed = Uint8Array.from(atob(header.data), (char) => char.charCodeAt(0));
  return unpackMesh(header, await decompress(packed));
}

async function decompress(packed: Uint8Array): Promise<ArrayBuffer> {
  try {
    const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return await new Response(stream).arrayBuffer();
  } catch {
    // iOS 16.4 dan eski telefonlarda brauzerning o'zi ocholmaydi
    const { inflate } = await import('./inflate');
    return inflate(packed);
  }
}

/**
 * Sonlar ustun-ustun yozilgan: avval hammasining kichik bayti, keyin katta bayti. Ko'pi oldingi
 * sondan farqi bilan saqlangan, manfiy farq toq songa aylantirilgan (zigzag).
 */
function unpackMesh(header: MeshHeader, raw: ArrayBuffer): Mesh {
  const bytes = new Uint8Array(raw);
  let offset = 0;
  const signed = (value: number) => (value >>> 1) ^ -(value & 1);
  const toInt16 = (value: number) => (value << 16) >> 16;

  const readIntegers = (count: number, size: number) => {
    const out = new Uint32Array(count);
    for (let plane = 0; plane < size; plane++, offset += count) {
      for (let i = 0; i < count; i++) out[i] |= bytes[offset + i] << (8 * plane);
    }
    return out;
  };
  const readFloats = (count: number) => {
    const out = new Float32Array(raw.slice(offset, offset + count * 4));
    offset += count * 4;
    return out;
  };
  const eachDelta = (count: number, visit: (i: number, value: number) => void) => {
    const deltas = readIntegers(count, 2);
    for (let i = 0, value = 0; i < count; i++) {
      value = (value + signed(deltas[i])) & 0xffff;
      visit(i, value);
    }
  };

  const near = header.near.map(({ texture, water, vertices: count, indices: indexCount, step }) => {
    const vertices = new ArrayBuffer(count * 16);
    const shorts = new Int16Array(vertices);
    const words = new Uint16Array(vertices);
    const small = new Int8Array(vertices);
    for (let axis = 0; axis < 3; axis++) {
      eachDelta(count, (i, value) => (shorts[i * 8 + axis] = toInt16(value) * step));
    }
    for (let i = 0; i < count; i++) small[i * 16 + 6] = bytes[offset + i];
    offset += count;
    for (let axis = 8; axis < 11; axis++, offset += count) {
      for (let i = 0; i < count; i++) small[i * 16 + axis] = ((bytes[offset + i] << 24) >> 24) * 8;
    }
    for (let axis = 6; axis < 8; axis++) {
      eachDelta(count, (i, value) => (words[i * 8 + axis] = value << header.uvShift));
    }
    const indices = readIntegers(indexCount, 3);
    for (let i = 0, value = 0; i < indexCount; i++) {
      value += signed(indices[i]);
      indices[i] = value;
    }
    return { texture, water, vertices, indices };
  });

  const heights = new Float32Array(header.ground.columns * header.ground.rows);
  eachDelta(heights.length, (i, value) => (heights[i] = toInt16(value) / 10));

  // Tepaliklar doira bo'ylab to'r: har nuqtaning faqat balandligi yozilgan, u ham qo'shnilaridan farqi bilan
  const { rings, spokes, textured, x, y } = header.hills;
  const residuals = readIntegers(rings * spokes, 2);
  const cells = bytes.subarray(offset, (offset += Math.ceil(((rings - 1) * (spokes - 1)) / 8)));
  const radii = readFloats(rings);
  const angles = readFloats(spokes);
  const textureRows = readIntegers(rings, 2);
  const hillHeights = new Float64Array(rings * spokes);
  const vertices = new ArrayBuffer(rings * spokes * 16);
  const floats = new Float32Array(vertices);
  const words = new Uint16Array(vertices);
  for (let ring = 0, i = 0; ring < rings; ring++) {
    const step = Math.max(1 / 16, radii[ring] * 2e-4);
    for (let spoke = 0; spoke < spokes; spoke++, i++) {
      const left = spoke ? hillHeights[i - 1] : 0;
      const below = ring ? hillHeights[i - spokes] : 0;
      const corner = spoke && ring ? hillHeights[i - spokes - 1] : 0;
      hillHeights[i] = left + below - corner + signed(residuals[i]) * step;
      floats[i * 4] = x + radii[ring] * Math.cos(angles[spoke]);
      floats[i * 4 + 1] = y + radii[ring] * Math.sin(angles[spoke]);
      floats[i * 4 + 2] = hillHeights[i];
      const across = spoke < textured ? spoke / (textured - 1) : 1 - (spoke - textured + 1) / (spokes - textured);
      words[i * 8 + 6] = Math.round(across * 65535);
      words[i * 8 + 7] = textureRows[ring];
    }
  }
  const indices = new Uint32Array(header.hills.indices);
  for (let ring = 0, cell = 0, n = 0; ring < rings - 1; ring++) {
    for (let spoke = 0; spoke < spokes - 1; spoke++, cell++) {
      if (!((cells[cell >> 3] >> (7 - (cell & 7))) & 1)) continue;
      const corner = ring * spokes + spoke;
      for (const index of [0, 1, spokes + 1, 0, spokes + 1, spokes]) indices[n++] = corner + index;
    }
  }

  return {
    scale: header.scale,
    sky: header.sky,
    near,
    hills: { vertices, indices },
    ground: { ...header.ground, heights },
  };
}
