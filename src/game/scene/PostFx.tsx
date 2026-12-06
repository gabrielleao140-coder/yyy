import { Bloom, EffectComposer, ToneMapping, Vignette } from "@react-three/postprocessing";
import { Effect, EffectAttribute, ToneMappingMode } from "postprocessing";
import { useMemo } from "react";
import type { GraphicsProfile } from "../progress";
import { GRAPHICS_SPECS } from "./runtime";

/**
 * Scrubs NaN/Inf and clamps HDR before bloom. On some GPUs (notably Apple) a
 * specular glint overflows the half-float buffer to Infinity, and bloom's blur
 * spreads it into a black frame. Marked CONVOLUTION so it gets its own pass
 * and bloom reads the cleaned buffer.
 */
class SanitizeEffect extends Effect {
  constructor() {
    super(
      "SanitizeEffect",
      /* glsl */ `
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec3 c = min(inputColor.rgb, vec3(24.0));
        // NaN fails every comparison, so this zeroes NaN (and negatives) without isnan().
        if (!(c.r >= 0.0 && c.g >= 0.0 && c.b >= 0.0)) c = vec3(0.0);
        outputColor = vec4(c, inputColor.a);
      }`,
      { attributes: EffectAttribute.CONVOLUTION },
    );
  }
}

/** Look constants: bloom only catches emissives above 1.0 (lamps, beacon, LEDs, dock pulse). */
export const BLOOM_THRESHOLD = 1;
export const BLOOM_INTENSITY = 0.7;
export const VIGNETTE_DARKNESS = 0.5;

export type PostFxQuality = GraphicsProfile;

export function PostFx({
  quality,
  lowPerf = false,
}: {
  quality?: PostFxQuality;
  lowPerf?: boolean;
}) {
  const sanitize = useMemo(() => new SanitizeEffect(), []);
  const mode: PostFxQuality = quality ?? (lowPerf ? "baixa" : "alta");
  const bloomScale = GRAPHICS_SPECS[mode].bloomScale;
  if (mode === "baixa" || bloomScale <= 0) return null;
  return (
    <EffectComposer multisampling={0}>
      <primitive object={sanitize} />
      <Bloom
        luminanceThreshold={BLOOM_THRESHOLD}
        luminanceSmoothing={0.15}
        intensity={BLOOM_INTENSITY}
        levels={2}
        resolutionScale={bloomScale}
        mipmapBlur
      />
      <Vignette offset={0.32} darkness={VIGNETTE_DARKNESS} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}
