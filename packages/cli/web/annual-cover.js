// This drawing is only for the Toybox reader. The chapter player keeps the
// original skin. The day ticks are drawn by Wrapped's existing calendar code.
function drawStudioCover(art, theme, report) {
  if (theme.id !== 'toybox' || !globalThis.WrappedToyboxMascot || !window.RingPlayer) return false;
  const graphic = art.querySelector('.annual-art');
  const desc = graphic.querySelector('desc');
  const days = graphic.querySelector('text[y="357"]');
  const caption = graphic.querySelector('text[y="384"]');
  if (!days || !caption || !desc) return false;
  graphic.classList.add('year-dial');
  graphic.querySelector('.still-rings')?.remove();
  graphic.querySelector('text[y="296"]')?.remove();
  desc.textContent = '从正上方按顺时针看，每条刻度代表一天。红色表示这天有输入，刻度越长，输入越多。';
  days.setAttribute('y', '470');
  days.setAttribute('font-size', '80');
  caption.textContent = '个活跃日';
  caption.setAttribute('y', '513');
  caption.setAttribute('font-size', '23');
  const ink = getComputedStyle(art).getPropertyValue('--ink').trim() || '#24262b';
  const accent = getComputedStyle(art).getPropertyValue('--primary').trim() || '#ba301f';
  const draw = (ctx, width, height, t, chapter, palette, paused, energy) => {
    ctx.clearRect(0, 0, width, height);
    const reduced = document.getElementById('motion-toggle')?.getAttribute('aria-pressed') === 'false';
    const lift = reduced ? 0 : Math.sin(t * 1.7) * 6 + energy * 8;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(450, 288);
      ctx.rotate(side * .32);
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = ink;
      ctx.globalAlpha = .52;
      ctx.beginPath();
      ctx.ellipse(0, 0, 214, 60, 0, 0, 2 * Math.PI);
      ctx.stroke();
      const angle = side * (reduced ? 0 : t * .58) + (side === 1 ? 3.82 : .68);
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(214 * Math.cos(angle), 60 * Math.sin(angle), side === 1 ? 9 : 6, 0, 2 * Math.PI);
      ctx.fillStyle = side === 1 ? accent : ink;
      ctx.fill();
      ctx.restore();
    }
    WrappedToyboxMascot.draw(ctx, 'reading', 450, 258 - lift, 296, {
      accent, t, reduced, shadow:false,
    });
  };
  const paper = { ...theme, draw, ink, line:'#a5a6ac', orchid:accent, aqua:accent, violet:accent };
  window.RingPlayer.mount(art, () => {}, paper, WrappedExhibit.outerBars(report, paper));
  return true;
}
