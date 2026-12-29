// Deflate ochuvchi (RFC 1951). Faqat DecompressionStream bo'lmagan eski brauzerlarda yuklanadi (assets.ts)

const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258,
];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145,
  8193, 12289, 16385, 24577,
];
const DISTANCE_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
];
const CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

type Tree = { counts: Uint16Array; symbols: Uint16Array };

function createTree(lengths: Uint8Array): Tree {
  const counts = new Uint16Array(16);
  const starts = new Uint16Array(16);
  const symbols = new Uint16Array(lengths.length);
  lengths.forEach((length) => counts[length]++);
  counts[0] = 0;
  for (let i = 1; i < 16; i++) starts[i] = starts[i - 1] + counts[i - 1];
  lengths.forEach((length, symbol) => {
    if (length) symbols[starts[length]++] = symbol;
  });
  return { counts, symbols };
}

export function inflate(source: Uint8Array): ArrayBuffer {
  let position = 0;
  let bitCount = 0;
  let bitBuffer = 0;
  let out = new Uint8Array(1 << 22);
  let size = 0;

  const readBits = (count: number) => {
    while (bitCount < count) {
      bitBuffer |= source[position++] << bitCount;
      bitCount += 8;
    }
    const value = bitBuffer & ((1 << count) - 1);
    bitBuffer >>>= count;
    bitCount -= count;
    return value;
  };
  const reserve = (count: number) => {
    if (size + count <= out.length) return;
    const larger = new Uint8Array(out.length * 2);
    larger.set(out);
    out = larger;
  };
  const readSymbol = ({ counts, symbols }: Tree) => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let length = 1; length < 16; length++) {
      code |= readBits(1);
      const count = counts[length];
      if (code - first < count) return symbols[index + code - first];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Error('inflate: buzilgan fayl');
  };

  const readTrees = (): [Tree, Tree] => {
    const literalCount = readBits(5) + 257;
    const distanceCount = readBits(5) + 1;
    const codeCount = readBits(4) + 4;
    const codeLengths = new Uint8Array(19);
    for (let i = 0; i < codeCount; i++) codeLengths[CODE_ORDER[i]] = readBits(3);
    const codes = createTree(codeLengths);
    const lengths = new Uint8Array(literalCount + distanceCount);
    for (let i = 0; i < lengths.length; ) {
      const symbol = readSymbol(codes);
      if (symbol < 16) {
        lengths[i++] = symbol;
        continue;
      }
      const value = symbol === 16 ? lengths[i - 1] : 0;
      let repeat = symbol === 16 ? 3 + readBits(2) : symbol === 17 ? 3 + readBits(3) : 11 + readBits(7);
      while (repeat--) lengths[i++] = value;
    }
    return [createTree(lengths.subarray(0, literalCount)), createTree(lengths.subarray(literalCount))];
  };
  const fixedTrees = (): [Tree, Tree] => {
    const lengths = new Uint8Array(288).fill(8);
    lengths.fill(9, 144, 256);
    lengths.fill(7, 256, 280);
    return [createTree(lengths), createTree(new Uint8Array(30).fill(5))];
  };

  for (let isLast = false; !isLast; ) {
    isLast = readBits(1) === 1;
    const type = readBits(2);
    if (type === 0) {
      bitCount = bitBuffer = 0;
      const length = source[position] | (source[position + 1] << 8);
      position += 4;
      reserve(length);
      out.set(source.subarray(position, position + length), size);
      size += length;
      position += length;
      continue;
    }
    const [literals, distances] = type === 1 ? fixedTrees() : readTrees();
    for (;;) {
      const symbol = readSymbol(literals);
      if (symbol === 256) break;
      if (symbol < 256) {
        reserve(1);
        out[size++] = symbol;
        continue;
      }
      const length = LENGTH_BASE[symbol - 257] + readBits(LENGTH_EXTRA[symbol - 257]);
      const code = readSymbol(distances);
      const distance = DISTANCE_BASE[code] + readBits(DISTANCE_EXTRA[code]);
      reserve(length);
      for (let i = 0; i < length; i++, size++) out[size] = out[size - distance];
    }
  }
  return out.slice(0, size).buffer;
}
