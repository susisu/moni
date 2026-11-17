/**
 * Requests a WebGPU device.
 */
export async function requestDevice(): Promise<GPUDevice> {
  const adapter = await navigator.gpu.requestAdapter();
  if (adapter === null) {
    throw new Error("WebGPU adapter is not available");
  }
  const device = await adapter.requestDevice();
  device.addEventListener("uncapturederror", (event) => {
    // oxlint-disable-next-line no-console
    console.error(`WebGPU error: ${event.error.message}`);
  });
  return device;
}

/**
 * WGSL vertex shader `vs` that draws a triangle covering the whole render target with `draw(3)`.
 */
export const FULLSCREEN_VERTEX_WGSL = /* wgsl */ `
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
`;
