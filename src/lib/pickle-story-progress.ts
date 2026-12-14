/** Pure scroll mapping, shared by the scene controller and its focused tests. */
export function clampStoryProgress(value: number) {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

export function pickleStoryProgress(sectionTop: number, sectionHeight: number, frameHeight: number, stickyTop: number) {
  const distance = sectionHeight - frameHeight;
  return distance > 0 ? clampStoryProgress((stickyTop - sectionTop) / distance) : 1;
}

export function pickleStoryChapter(progress: number): 0 | 1 | 2 {
  return progress < 0.28 ? 0 : progress < 0.79 ? 1 : 2;
}
