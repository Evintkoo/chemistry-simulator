export function sign(x: number): number {
  if (x === 0) {
    return 0;
  }
  return x > 0 ? 1 : -1;
}

export function unused(x: number): number {
  return x + 1;
}
