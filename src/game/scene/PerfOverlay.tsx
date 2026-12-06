import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { getNetworkPerf } from "../network";

export interface PerfSnapshot {
  fps: number;
  ms: number;
  calls: number;
  triangles: number;
}

const stats: PerfSnapshot = {
  fps: 0,
  ms: 0,
  calls: 0,
  triangles: 0,
};

export function PerfProbe() {
  const { gl } = useThree();
  const lastTime = useRef(0);
  const accumMs = useRef(0);
  const frames = useRef(0);

  useEffect(() => {
    const prevAutoReset = gl.info.autoReset;
    gl.info.autoReset = false;
    gl.info.reset();
    return () => {
      gl.info.autoReset = prevAutoReset;
    };
  }, [gl]);

  useFrame(() => {
    const now = performance.now();
    stats.calls = gl.info.render.calls;
    stats.triangles = gl.info.render.triangles;
    gl.info.reset();

    if (lastTime.current > 0) {
      accumMs.current += now - lastTime.current;
      frames.current += 1;
      if (accumMs.current >= 250) {
        const avgMs = accumMs.current / frames.current;
        stats.ms = avgMs;
        stats.fps = avgMs > 0 ? 1000 / avgMs : 0;
        accumMs.current = 0;
        frames.current = 0;
      }
    }
    lastTime.current = now;
  }, -10);

  return null;
}

function formatRate(bytesPerSec: number): string {
  if (bytesPerSec >= 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  return `${bytesPerSec} B/s`;
}

export function PerfOverlay() {
  const fpsRef = useRef<HTMLSpanElement>(null);
  const msRef = useRef<HTMLSpanElement>(null);
  const callsRef = useRef<HTMLSpanElement>(null);
  const trisRef = useRef<HTMLSpanElement>(null);
  const netRowRef = useRef<HTMLDivElement>(null);
  const netRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const update = () => {
      if (fpsRef.current) fpsRef.current.textContent = stats.fps.toFixed(0);
      if (msRef.current) msRef.current.textContent = `${stats.ms.toFixed(1)} ms`;
      if (callsRef.current) callsRef.current.textContent = String(stats.calls);
      if (trisRef.current) trisRef.current.textContent = stats.triangles.toLocaleString("pt-BR");
      const net = getNetworkPerf();
      if (netRowRef.current) netRowRef.current.style.display = net.active ? "flex" : "none";
      if (net.active && netRef.current) {
        const ping = net.rttMs !== null ? ` · Ping: ${net.rttMs} ms` : "";
        netRef.current.textContent = `${formatRate(net.txBps + net.rxBps)} (↑${formatRate(net.txBps)} ↓${formatRate(net.rxBps)})${ping}`;
      }
    };
    update();
    const id = window.setInterval(update, 250);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="pointer-events-none fixed left-1/2 top-2 z-40 -translate-x-1/2 rounded-md border border-border/80 bg-background/90 px-3 py-1.5 font-mono text-[11px] leading-tight text-foreground shadow-lg">
      <div className="flex items-center gap-3">
        <span>
          FPS: <strong ref={fpsRef}>0</strong>
        </span>
        <span>
          Quadro: <strong ref={msRef}>0.0 ms</strong>
        </span>
        <span>
          Draw calls: <strong ref={callsRef}>0</strong>
        </span>
        <span>
          Triângulos: <strong ref={trisRef}>0</strong>
        </span>
      </div>
      <div ref={netRowRef} className="mt-0.5 hidden items-center justify-center gap-2 text-primary">
        <span>
          Rede: <strong ref={netRef}>0 B/s</strong>
        </span>
      </div>
    </div>
  );
}
