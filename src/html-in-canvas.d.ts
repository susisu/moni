// Declarations of the HTML in Canvas API (https://github.com/WICG/html-in-canvas) that are missing
// from TypeScript's DOM lib and @webgpu/types.

// oxlint-disable-next-line typescript/consistent-type-definitions
interface CanvasPaintEvent extends Event {
  readonly changedElements: readonly Element[];
}

// oxlint-disable-next-line typescript/consistent-type-definitions
interface HTMLCanvasElement {
  addEventListener(
    type: "paint",
    listener: (this: HTMLCanvasElement, event: CanvasPaintEvent) => unknown,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener(
    type: "paint",
    listener: (this: HTMLCanvasElement, event: CanvasPaintEvent) => unknown,
    options?: boolean | EventListenerOptions,
  ): void;
}

// oxlint-disable-next-line typescript/consistent-type-definitions
interface GPUDrawElementImageSource {
  source: Element;
}

// oxlint-disable-next-line typescript/consistent-type-definitions
interface GPUDrawElementImageDestination extends GPUCopyExternalImageDestInfo {
  size?: GPUExtent3D;
}

// oxlint-disable-next-line typescript/consistent-type-definitions
interface GPUQueue {
  drawElementImageToTexture(
    source: GPUDrawElementImageSource,
    destination: GPUDrawElementImageDestination,
  ): void;
}
