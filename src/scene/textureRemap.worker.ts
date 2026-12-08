/// <reference lib="webworker" />
import { remapContrastCurtainPixels, remapPinkObjectPixels } from './textureRemap';

export interface TextureRemapWorkerRequest {
  id: number;
  kind: 'pink' | 'curtain';
  buffer: ArrayBuffer;
  width: number;
  height: number;
  materialName: string;
}

export interface TextureRemapWorkerResponse {
  id: number;
  buffer: ArrayBuffer;
}

const workerScope = self as DedicatedWorkerGlobalScope;

workerScope.onmessage = (event: MessageEvent<TextureRemapWorkerRequest>) => {
  const { id, kind, buffer, width, height, materialName } = event.data;
  const pixels = new Uint8ClampedArray(buffer);

  if (kind === 'curtain') {
    remapContrastCurtainPixels(pixels, width, height);
  } else {
    remapPinkObjectPixels(pixels, width, height, materialName);
  }

  const response: TextureRemapWorkerResponse = { id, buffer };
  workerScope.postMessage(response, [buffer]);
};
