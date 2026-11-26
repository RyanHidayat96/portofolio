"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { ArcadeScreenPlacement } from "../arcade-screen";
import { usePortfolio3dState } from "../state/Portfolio3dState";

const marqueeMessage = "Ryan Hidayat - 087775009393";
const marqueeCanvasWidth = 640;
const marqueeCanvasHeight = 144;
const marqueeDotPitch = 15;
// Advance cleanly at idle (~100ms per dot column) while piggybacking at 60fps on active room/camera frames.
const marqueeIdleIntervalMs = 100;
const marqueeScrollPixelsPerSecond = marqueeDotPitch * 10;
const marqueeGlyphWidth = 5;
const marqueeGlyphHeight = 7;
const marqueeCharacterAdvance = marqueeDotPitch * 6;
const marqueeMessageWidth = marqueeMessage.length * marqueeCharacterAdvance;
const marqueeMessageGap = 90;
const marqueeCycleWidth = marqueeMessageWidth + marqueeMessageGap;
// Keep only a slim black reveal around the LED frame. Horizontal inset values
// are derived from these values to remain physically equal on the marquee.
const marqueeBorderVerticalInset = 10;
const marqueeContentVerticalInset = 15;
const marqueeBorderLedPalette = {
  glow: "255, 43, 35",
  fill: "255, 54, 43",
  highlight: "255, 211, 205"
} as const;
const marqueeTextLedPalette = {
  glow: "255, 43, 35",
  fill: "255, 54, 43",
  highlight: "255, 211, 205"
} as const;

const ledGlyphs: Readonly<Record<string, readonly string[]>> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "5": ["11111", "10000", "10000", "11110", "00001", "00001", "11110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "11100"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"]
};

const marqueeVertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const marqueeFragmentShader = /* glsl */ `
  uniform sampler2D uBackground;
  uniform sampler2D uMessage;
  uniform float uScrollPx;
  uniform vec2 uCanvasSize;
  uniform vec2 uClipMin;
  uniform vec2 uClipMax;
  uniform vec2 uMessageSize;
  uniform float uBaselineY;
  varying vec2 vUv;

  void main() {
    vec4 outColor = texture2D(uBackground, vUv);
    float cx = vUv.x * uCanvasSize.x;
    float cy = (1.0 - vUv.y) * uCanvasSize.y;

    if (cx >= uClipMin.x && cx <= uClipMax.x && cy >= uClipMin.y && cy <= uClipMax.y) {
      float msgY = cy - uBaselineY;
      if (msgY >= 0.0 && msgY < uMessageSize.y) {
        vec2 msgUv = vec2(fract((cx + uScrollPx) / uMessageSize.x), 1.0 - msgY / uMessageSize.y);
        vec4 msg = texture2D(uMessage, msgUv);
        outColor.rgb = msg.rgb + outColor.rgb * (1.0 - msg.a);
      }
    }

    gl_FragColor = vec4(outColor.rgb, 1.0);
  }
`;

export function ArcadeMarqueeDisplay({
  marquee
}: Readonly<{
  marquee: ArcadeScreenPlacement;
}>): React.ReactElement | null {
  const { camera, invalidate, gl } = useThree();
  const { state } = usePortfolio3dState();
  const runtimeRef = useRef<MarqueeRuntime | null>(null);
  const [material, setMaterial] = useState<THREE.ShaderMaterial | null>(null);

  useLayoutEffect(() => {
    const layout = createMarqueeCanvasLayout(marquee);
    const backgroundCanvas = createMarqueeBackground(layout);
    const messageCanvas = createMarqueeMessage();
    const backgroundTexture = createStaticMarqueeTexture(backgroundCanvas, gl, false);
    const messageTexture = createStaticMarqueeTexture(messageCanvas, gl, true);
    const baselineY = Math.round((marqueeCanvasHeight - marqueeGlyphHeight * marqueeDotPitch) / 2);

    const nextMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uBackground: { value: backgroundTexture },
        uMessage: { value: messageTexture },
        uScrollPx: { value: getMarqueeScrollOffsetPx(performance.now()) },
        uCanvasSize: { value: new THREE.Vector2(marqueeCanvasWidth, marqueeCanvasHeight) },
        uClipMin: { value: new THREE.Vector2(layout.contentHorizontalInset, layout.contentVerticalInset) },
        uClipMax: {
          value: new THREE.Vector2(
            marqueeCanvasWidth - layout.contentHorizontalInset,
            marqueeCanvasHeight - layout.contentVerticalInset
          )
        },
        uMessageSize: { value: new THREE.Vector2(marqueeCycleWidth, marqueeGlyphHeight * marqueeDotPitch) },
        uBaselineY: { value: baselineY }
      },
      vertexShader: marqueeVertexShader,
      fragmentShader: marqueeFragmentShader,
      depthTest: true,
      depthWrite: true,
      fog: false,
      toneMapped: false,
      side: THREE.FrontSide
    });

    const runtime: MarqueeRuntime = {
      projection: new THREE.Vector3(),
      backgroundTexture,
      messageTexture,
      material: nextMaterial,
      lastRenderedAt: performance.now()
    };
    runtimeRef.current = runtime;
    setMaterial(nextMaterial);
    invalidate();

    return () => {
      if (runtimeRef.current === runtime) runtimeRef.current = null;
      nextMaterial.dispose();
      backgroundTexture.dispose();
      messageTexture.dispose();
    };
  }, [gl, invalidate, marquee]);

  useFrame((rootState) => {
    const runtime = runtimeRef.current;
    if (!runtime || document.hidden) return;
    if (!isMarqueeVisible(rootState.camera, marquee, runtime.projection)) return;

    const now = performance.now();
    runtime.material.uniforms.uScrollPx.value = getMarqueeScrollOffsetPx(now);
    runtime.lastRenderedAt = now;
  });

  useLayoutEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    const paintIfIdle = (): void => {
      if (document.hidden) return;
      const isOverviewActive =
        state.activeSectionId === "overview" && state.navigationState === "overview";
      const isPipelineActive =
        state.activeSectionId === "pipeline" && state.navigationState === "section-open";
      if (!isOverviewActive && !isPipelineActive) return;

      const now = performance.now();
      if (now - runtime.lastRenderedAt < marqueeIdleIntervalMs - 10) return;
      if (!isMarqueeVisible(camera, marquee, runtime.projection)) return;

      runtime.material.uniforms.uScrollPx.value = getMarqueeScrollOffsetPx(now);
      runtime.lastRenderedAt = now;
      invalidate();
    };

    const intervalId = window.setInterval(paintIfIdle, marqueeIdleIntervalMs);
    const onVisibilityChange = (): void => {
      if (!document.hidden) paintIfIdle();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [camera, invalidate, marquee, material, state.activeSectionId, state.navigationState]);

  if (!material) return null;

  return (
    <mesh
      name="Arcade_Marquee_Display"
      position={marquee.position}
      quaternion={marquee.quaternion}
      material={material}
    >
      <planeGeometry args={[marquee.width, marquee.height]} />
    </mesh>
  );
}

interface MarqueeRuntime {
  readonly projection: THREE.Vector3;
  readonly backgroundTexture: THREE.CanvasTexture;
  readonly messageTexture: THREE.CanvasTexture;
  readonly material: THREE.ShaderMaterial;
  lastRenderedAt: number;
}

interface MarqueeCanvasLayout {
  readonly borderHorizontalInset: number;
  readonly borderVerticalInset: number;
  readonly contentHorizontalInset: number;
  readonly contentVerticalInset: number;
}

interface LedPalette {
  readonly glow: string;
  readonly fill: string;
  readonly highlight: string;
}

function createMarqueeCanvasLayout(marquee: ArcadeScreenPlacement): MarqueeCanvasLayout {
  // Vertical values are the master controls. Deriving the horizontal values
  // from the actual 3D plane gives all four margins the same physical size.
  const toHorizontalInset = (verticalInset: number): number =>
    (marqueeCanvasWidth * marquee.height * verticalInset) /
    (marqueeCanvasHeight * Math.max(marquee.width, Number.EPSILON));

  return {
    borderHorizontalInset: toHorizontalInset(marqueeBorderVerticalInset),
    borderVerticalInset: marqueeBorderVerticalInset,
    contentHorizontalInset: toHorizontalInset(marqueeContentVerticalInset),
    contentVerticalInset: marqueeContentVerticalInset
  };
}

function createMarqueeBackground(layout: MarqueeCanvasLayout): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = marqueeCanvasWidth;
  canvas.height = marqueeCanvasHeight;
  const context = canvas.getContext("2d");
  if (!context) return canvas;

  const background = context.createLinearGradient(0, 0, marqueeCanvasWidth, marqueeCanvasHeight);
  background.addColorStop(0, "#1a0c02");
  background.addColorStop(0.5, "#070502");
  background.addColorStop(1, "#221202");
  context.fillStyle = background;
  context.fillRect(0, 0, marqueeCanvasWidth, marqueeCanvasHeight);

  context.fillStyle = "rgba(255, 176, 0, 0.09)";
  for (let y = 7; y < marqueeCanvasHeight; y += 8) {
    context.fillRect(0, y, marqueeCanvasWidth, 1);
  }

  drawLedBorder(context, layout, 0);
  return canvas;
}

function createMarqueeMessage(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = marqueeCycleWidth;
  canvas.height = marqueeGlyphHeight * marqueeDotPitch;
  const context = canvas.getContext("2d");
  if (context) drawLedMessage(context, marqueeMessage, 0, 0, 0);
  return canvas;
}

function createStaticMarqueeTexture(
  canvas: HTMLCanvasElement,
  gl: THREE.WebGLRenderer,
  repeatingMessage: boolean
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.premultiplyAlpha = repeatingMessage;
  texture.anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy());
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = repeatingMessage ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

function getMarqueeScrollOffsetPx(timestamp: number): number {
  return ((timestamp / 1000) * marqueeScrollPixelsPerSecond) % marqueeCycleWidth;
}

function isMarqueeVisible(
  camera: THREE.Camera,
  marquee: ArcadeScreenPlacement,
  projection: THREE.Vector3
): boolean {
  projection.copy(marquee.position).project(camera);
  return (
    projection.z >= -1 &&
    projection.z <= 1 &&
    projection.x >= -1.08 &&
    projection.x <= 1.08 &&
    projection.y >= -1.08 &&
    projection.y <= 1.22
  );
}

function drawLedBorder(
  context: CanvasRenderingContext2D,
  layout: MarqueeCanvasLayout,
  timestamp: number
): void {
  const left = layout.borderHorizontalInset;
  const right = marqueeCanvasWidth - layout.borderHorizontalInset;
  const top = layout.borderVerticalInset;
  const bottom = marqueeCanvasHeight - layout.borderVerticalInset;
  drawLedLine(context, left, top, right, top, timestamp, marqueeBorderLedPalette);
  drawLedLine(context, right, top, right, bottom, timestamp, marqueeBorderLedPalette);
  drawLedLine(context, right, bottom, left, bottom, timestamp, marqueeBorderLedPalette);
  drawLedLine(context, left, bottom, left, top, timestamp, marqueeBorderLedPalette);
}

function drawLedLine(
  context: CanvasRenderingContext2D,
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  timestamp: number,
  palette: LedPalette
): void {
  const length = Math.hypot(endX - startX, endY - startY);
  const dotCount = Math.max(1, Math.round(length / 10));

  for (let index = 0; index <= dotCount; index++) {
    const progress = index / dotCount;
    drawLedDot(
      context,
      THREE.MathUtils.lerp(startX, endX, progress),
      THREE.MathUtils.lerp(startY, endY, progress),
      timestamp,
      0.86,
      palette
    );
  }
}

function drawLedMessage(
  context: CanvasRenderingContext2D,
  message: string,
  startX: number,
  startY: number,
  timestamp: number
): void {
  message
    .toUpperCase()
    .split("")
    .forEach((character, characterIndex) => {
      const glyph = ledGlyphs[character] ?? ledGlyphs[" "];
      const glyphX = startX + characterIndex * marqueeCharacterAdvance;
      if (glyphX > context.canvas.width || glyphX + marqueeCharacterAdvance < 0) return;

      glyph.forEach((row, rowIndex) => {
        row.split("").forEach((pixel, columnIndex) => {
          if (pixel !== "1") return;
          const phase = characterIndex * 0.73 + rowIndex * 0.37 + columnIndex * 0.19;
          drawLedDot(
            context,
            glyphX + columnIndex * marqueeDotPitch + marqueeDotPitch / 2,
            startY + rowIndex * marqueeDotPitch + marqueeDotPitch / 2,
            timestamp + phase * 900,
            0.94,
            marqueeTextLedPalette
          );
        });
      });
    });
}

function drawLedDot(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  timestamp: number,
  intensity: number,
  palette: LedPalette
): void {
  const flicker = 0.87 + Math.sin(timestamp / 170 + x * 0.03 + y * 0.08) * 0.13;
  const alpha = Math.max(0.25, Math.min(1, intensity * flicker));
  const radius = 3.1;

  context.save();
  context.shadowColor = `rgba(${palette.glow}, ${alpha * 0.9})`;
  context.shadowBlur = 7;
  context.fillStyle = `rgba(${palette.fill}, ${alpha})`;
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
  context.shadowBlur = 0;
  context.fillStyle = `rgba(${palette.highlight}, ${alpha * 0.9})`;
  context.beginPath();
  context.arc(x - 0.65, y - 0.65, 0.95, 0, Math.PI * 2);
  context.fill();
  context.restore();
}
