// Renders the travel sounds off the main thread.
import { renderTravel } from './travelsound.js';

self.onmessage = (e) => {
  const { key, kind, duration, sampleRate } = e.data;
  const L = renderTravel(kind, duration, sampleRate, 0);
  const R = renderTravel(kind, duration, sampleRate, 1);
  self.postMessage({ key, L, R }, [L.buffer, R.buffer]);
};
