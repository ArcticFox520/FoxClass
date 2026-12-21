// 在页面绘制前应用主题变体：读取地址栏参数或 <html> 上已有的 data-ef-* 属性，
// 再写入对应的 data-ef-* 属性。预设与可调维度见 endfield.css 末尾的 variants 一节。
// 必须以普通脚本形式在 <head> 中于样式表之前加载。
(() => {
  const presets = {
    standard: {},
    coldstore: { accent: 'ice', paper: 'cool', cut: 'tight', ground: 'grid', motion: 'calm' },
    site: { accent: 'amber', paper: 'warm', cut: 'wide', ground: 'hatch' },
    nightshift: { accent: 'lime', ground: 'plain', density: 'compact', motion: 'calm', theme: 'dark' },
  };
  const axes = ['accent', 'paper', 'cut', 'ground', 'density', 'motion'];
  const html = document.documentElement;
  let q;
  try {
    q = new URLSearchParams(location.search);
  } catch {
    q = new URLSearchParams();
  }
  const name = q.get('variant') || html.dataset.efVariant;
  const preset = presets[name] || {};
  if (name in presets) html.dataset.efVariant = name;
  for (const a of axes) {
    const v = q.get(a) || html.getAttribute(`data-ef-${a}`) || preset[a];
    if (v) html.setAttribute(`data-ef-${a}`, v);
  }
  // A preset may prefer a theme; a saved or explicit choice still wins.
  if (preset.theme && !html.dataset.theme && !q.get('theme')) {
    let saved = null;
    try {
      saved = localStorage.getItem('theme');
    } catch {}
    if (!saved) html.dataset.theme = preset.theme;
  }
})();
