// 轻量界面动效：toast 提示在退场动画结束后移除节点。
const still = matchMedia('(prefers-reduced-motion: reduce)');

const settled = (el) =>
  new Promise((done) => {
    if (still.matches || !el.getAnimations({ subtree: true }).length) return done();
    Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished)).then(() => done());
  });

export function toast(text, ms = 2000) {
  const el = document.createElement('div');
  el.className = 'ef-toast';
  el.setAttribute('role', 'status');
  el.textContent = text;
  (document.querySelector('.ef') ?? document.body).append(el);
  setTimeout(async () => {
    el.classList.add('is-closing');
    await settled(el);
    el.remove();
  }, ms);
  return el;
}
