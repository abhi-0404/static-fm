/** Friendly full-screen messages instead of a blank canvas when something goes badly wrong. */

let overlay: HTMLElement | null = null;

/** Show a blocking message; `canReload` adds a reload button. */
export function showFatal(title: string, detail: string, canReload = true): void {
  hideFatal();
  const el = document.createElement('div');
  el.className = 'overlay fatal';
  el.setAttribute('role', 'alert');
  const card = document.createElement('div');
  card.className = 'panel fatal-card';
  const h = document.createElement('h2');
  h.textContent = title;
  const p = document.createElement('p');
  p.textContent = detail;
  card.append(h, p);
  if (canReload) {
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = 'RELOAD';
    b.addEventListener('click', () => window.location.reload());
    card.append(b);
  }
  el.append(card);
  document.body.append(el);
  overlay = el;
}

/** Remove the message (used when a lost WebGL context comes back). */
export function hideFatal(): void {
  overlay?.remove();
  overlay = null;
}
