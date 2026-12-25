/* ------------------------------------------------------------------
   体験版は、サイトの直下ではなく BASE（build-juku.mjs が渡す配信先のパス）の下に置いてある。
   本番の画面にある素のリンク（<a href="/admin/mendan"> や window.open('/teacher?…')）は
   サイトの直下を指すので、そのままだと体験版の外へ出て 404 になる
   （next/link と router で移る所は、Next が BASE を付けてくれるので当たらない）。

   本番のコードは直さず、押された時に行き先へ BASE を足す。
   ・押すまで href は変えない。hide-links.css が、中身を入れていない画面への入口を
     元の href で見分けて隠しているため
   ・location.assign('/…') の形はブラウザの決まりで横取りできない。体験版で押せる所には、今は無い
   ------------------------------------------------------------------ */
const BASE = process.env.NEXT_PUBLIC_DEMO_BASE || '';

/** '/admin/booking?tab=prep' → BASE + '/admin/booking/?tab=prep'。足さなくてよい行き先は null */
function inDemo(href: string | null): string | null {
  if (!BASE || !href || !/^\/(?!\/)/.test(href)) return null;
  const at = href.search(/[?#]/);
  const path = at < 0 ? href : href.slice(0, at);
  if (path === BASE || path.startsWith(BASE + '/')) return null;
  // ページは /admin/mendan/index.html の形で書き出してある。ファイル（◯◯.pdf など）には / を足さない
  const slash = /\/$|\.[a-z0-9]+$/i.test(path) ? '' : '/';
  return BASE + path + slash + (at < 0 ? '' : href.slice(at));
}

export function installLinkShim() {
  if (typeof window === 'undefined' || (window as any).__demoLinksInstalled) return;
  (window as any).__demoLinksInstalled = true;

  const fix = (e: Event) => {
    const a = e.target instanceof Element ? e.target.closest('a[href^="/"]') : null;
    const to = a && inDemo(a.getAttribute('href'));
    if (a && to) a.setAttribute('href', to);
  };
  // pointerdown も見るのは、長押しや右クリックから「新しいタブで開く」時のため
  ['pointerdown', 'click', 'auxclick', 'contextmenu'].forEach((k) => document.addEventListener(k, fix, true));

  const open = window.open.bind(window);
  window.open = (url?: string | URL, ...rest: any[]) =>
    open(typeof url === 'string' ? inDemo(url) || url : url, ...rest);
}
