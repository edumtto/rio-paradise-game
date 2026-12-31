import * as THREE from "three";

/** Wraps generated RGBA pixels (see proceduralTextures.ts) in a mipmapped sRGB texture. */
export function createProceduralTexture(
  createPixels: (options: { size: number }) => Uint8Array,
  size = 256
): THREE.DataTexture {
  const texture = new THREE.DataTexture(createPixels({ size }), size, size);
  // DataTexture defaults to nearest filtering without mipmaps, which shimmers at a distance.
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
