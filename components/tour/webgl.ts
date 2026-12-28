// WebGL uchun kichik yordamchilar: dastur, to'r va tekstura yaratish

export type Program = { program: WebGLProgram; uniforms: Record<string, WebGLUniformLocation | null> };
export type Mesh = { vao: WebGLVertexArrayObject; count: number };

export function createProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
  const program = gl.createProgram();
  const stages = [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const;

  for (const [type, source] of stages) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('WebGL shader yaratilmadi');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) ?? 'WebGL shader xatosi');
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }

  gl.bindAttribLocation(program, 0, 'aPosition');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? 'WebGL dastur xatosi');
  }

  const uniforms: Program['uniforms'] = {};
  for (let i = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
    const info = gl.getActiveUniform(program, i);
    if (info) uniforms[info.name] = gl.getUniformLocation(program, info.name);
  }
  return { program, uniforms };
}

function createVertexArray(gl: WebGL2RenderingContext, data: Float32Array, size: number) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, size, gl.FLOAT, false, 0, 0);
  return vao;
}

export function createGrid(gl: WebGL2RenderingContext, columnsCount: number, rowsCount: number): Mesh {
  const points: number[] = [];
  const triangles: number[] = [];

  for (let y = 0; y <= rowsCount; y++) {
    for (let x = 0; x <= columnsCount; x++) points.push(x / columnsCount, y / rowsCount);
  }
  for (let y = 0; y < rowsCount; y++) {
    for (let x = 0; x < columnsCount; x++) {
      const a = y * (columnsCount + 1) + x;
      const b = a + columnsCount + 1;
      triangles.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }

  const vao = createVertexArray(gl, new Float32Array(points), 2);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(triangles), gl.STATIC_DRAW);
  return { vao, count: triangles.length };
}

export function createSnow(gl: WebGL2RenderingContext, count: number): Mesh {
  return { vao: createVertexArray(gl, Float32Array.from({ length: count }, (_, i) => i + 1), 1), count };
}

async function loadImage(url: string): Promise<ImageBitmap | HTMLImageElement> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const blob = await response.blob();

  try {
    return await createImageBitmap(blob, { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' });
  } catch {
    // Eski Safari bu sozlamalarni bilmaydi
    const image = new Image();
    image.src = URL.createObjectURL(blob);
    await image.decode();
    URL.revokeObjectURL(image.src);
    return image;
  }
}

export async function loadTexture(gl: WebGL2RenderingContext, url: string, kind: 'color' | 'depth') {
  const image = await loadImage(url);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, kind === 'color');
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  if (image instanceof ImageBitmap) image.close();

  const wrap = kind === 'color' ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  if (kind === 'color') {
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
    if (anisotropy) gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  } else {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }
  return texture;
}
