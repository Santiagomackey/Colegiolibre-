import { rectify } from "./book-scan-geometry.js";

self.onmessage = ({ data: { source, corners, width, height } }) => {
  const pixels = new Uint8ClampedArray(width * height * 4);
  rectify(source, corners, width, height, pixels);
  self.postMessage(pixels, [pixels.buffer]);
};
