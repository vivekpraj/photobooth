export type LensMode = "standard" | "fisheye_flash";

interface WebGLFisheyeRenderer {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  texture: WebGLTexture;
  mirrorLoc: WebGLUniformLocation | null;
}

let sharedRenderer: WebGLFisheyeRenderer | null = null;
let webglUnavailable = false;

const VERT_SHADER = `
  attribute vec2 a_pos;
  varying vec2 v_uv;
  void main() {
    v_uv = a_pos * 0.5 + 0.5;
    v_uv.y = 1.0 - v_uv.y;
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }
`;

const FRAG_SHADER = `
  precision mediump float;
  uniform sampler2D u_tex;
  uniform float u_mirror;
  varying vec2 v_uv;

  vec2 barrel(vec2 uv, float strength) {
    vec2 centered = uv * 2.0 - 1.0;
    float r2 = dot(centered, centered);
    // 0.5x wide-angle barrel curve
    vec2 warped = centered * (0.76 + strength * r2);
    return warped * 0.5 + 0.5;
  }

  void main() {
    vec2 baseUv = v_uv;
    if (u_mirror > 0.5) {
      baseUv.x = 1.0 - baseUv.x;
    }

    vec2 centered = baseUv * 2.0 - 1.0;
    float r = length(centered);
    float r2 = r * r;

    // Subtle RGB chromatic aberration toward lens edges
    vec2 uvR = barrel(baseUv, 0.44 + 0.025 * r2);
    vec2 uvG = barrel(baseUv, 0.44);
    vec2 uvB = barrel(baseUv, 0.44 - 0.025 * r2);

    vec3 col;
    col.r = (uvR.x >= 0.0 && uvR.x <= 1.0 && uvR.y >= 0.0 && uvR.y <= 1.0)
      ? texture2D(u_tex, uvR).r : 0.02;
    col.g = (uvG.x >= 0.0 && uvG.x <= 1.0 && uvG.y >= 0.0 && uvG.y <= 1.0)
      ? texture2D(u_tex, uvG).g : 0.02;
    col.b = (uvB.x >= 0.0 && uvB.x <= 1.0 && uvB.y >= 0.0 && uvB.y <= 1.0)
      ? texture2D(u_tex, uvB).b : 0.02;

    // Harsh direct flash: punchy center hotspot + dramatic corner falloff
    float flashBoost = 1.16 - 0.48 * smoothstep(0.18, 1.18, r);
    col = col * flashBoost + vec3(0.035) * max(0.0, 1.0 - r * 1.35);

    // Slight cool-silver flash contrast curve
    col = clamp((col - 0.5) * 1.12 + 0.5, 0.0, 1.0);

    gl_FragColor = vec4(col, 1.0);
  }
`;

function getSharedRenderer(): WebGLFisheyeRenderer | null {
  if (webglUnavailable || typeof document === "undefined") return null;
  if (sharedRenderer) return sharedRenderer;

  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl", {
      preserveDrawingBuffer: true,
      antialias: true,
    });
    if (!gl) {
      webglUnavailable = true;
      return null;
    }

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        gl.deleteShader(s);
        return null;
      }
      return s;
    };

    const vs = compile(gl.VERTEX_SHADER, VERT_SHADER);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SHADER);
    if (!vs || !fs) {
      webglUnavailable = true;
      return null;
    }

    const program = gl.createProgram();
    if (!program) {
      webglUnavailable = true;
      return null;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      webglUnavailable = true;
      return null;
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    const posLoc = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const texture = gl.createTexture();
    if (!texture) {
      webglUnavailable = true;
      return null;
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const mirrorLoc = gl.getUniformLocation(program, "u_mirror");
    sharedRenderer = { canvas, gl, program, texture, mirrorLoc };
    return sharedRenderer;
  } catch {
    webglUnavailable = true;
    return null;
  }
}

export function renderFisheyeFlash(
  source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement,
  targetCanvas: HTMLCanvasElement,
  options?: { mirror?: boolean }
): boolean {
  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth || source.width
        : source.width;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight || source.height
        : source.height;

  if (!srcW || !srcH) return false;

  const width = targetCanvas.width || srcW;
  const height = targetCanvas.height || srcH;
  if (targetCanvas.width !== width) targetCanvas.width = width;
  if (targetCanvas.height !== height) targetCanvas.height = height;

  const renderer = getSharedRenderer();
  if (renderer) {
    const { canvas, gl, program, texture, mirrorLoc } = renderer;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    if (mirrorLoc) {
      gl.uniform1f(mirrorLoc, options?.mirror ? 1.0 : 0.0);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    const ctx = targetCanvas.getContext("2d");
    if (!ctx) return false;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(canvas, 0, 0, width, height);
    return true;
  }

  // Fallback 2D harsh flash vignette when WebGL is unavailable
  const ctx = targetCanvas.getContext("2d");
  if (!ctx) return false;
  ctx.save();
  if (options?.mirror) {
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, 0, 0, width, height);
  ctx.restore();

  const grad = ctx.createRadialGradient(
    width / 2,
    height / 2,
    Math.min(width, height) * 0.15,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.72
  );
  grad.addColorStop(0, "rgba(255,255,255,0.16)");
  grad.addColorStop(0.55, "rgba(0,0,0,0)");
  grad.addColorStop(1, "rgba(0,0,0,0.58)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
  return true;
}
