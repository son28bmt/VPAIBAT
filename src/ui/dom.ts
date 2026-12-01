export function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element: ${id}`);
  return node as T;
}
let timer: ReturnType<typeof setTimeout>;
export function toast(message: string): void {
  const node = el('toast');
  node.textContent = message;
  node.style.opacity = '1';
  clearTimeout(timer);
  timer = setTimeout(() => {
    node.style.opacity = '0';
  }, 3500);
}
