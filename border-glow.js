(function (root) {
  function getCenter(el) {
    const { width, height } = el.getBoundingClientRect();
    return [width / 2, height / 2];
  }

  function getEdgeProximity(el, x, y) {
    const [cx, cy] = getCenter(el);
    const dx = x - cx;
    const dy = y - cy;
    let kx = Infinity;
    let ky = Infinity;
    if (dx !== 0) kx = cx / Math.abs(dx);
    if (dy !== 0) ky = cy / Math.abs(dy);
    return Math.min(Math.max(1 / Math.min(kx, ky), 0), 1);
  }

  function getCursorAngle(el, x, y) {
    const [cx, cy] = getCenter(el);
    const dx = x - cx;
    const dy = y - cy;
    if (dx === 0 && dy === 0) return 0;
    let degrees = Math.atan2(dy, dx) * (180 / Math.PI) + 90;
    if (degrees < 0) degrees += 360;
    return degrees;
  }

  function reducedMotion() {
    return root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function coarsePointer() {
    return root.matchMedia && root.matchMedia("(hover: none)").matches;
  }

  function onPointerMove(event) {
    if (reducedMotion() || coarsePointer()) return;
    const card = event.target.closest && event.target.closest(".border-glow-card");
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const edge = getEdgeProximity(card, x, y);
    const angle = getCursorAngle(card, x, y);
    card.style.setProperty("--edge-proximity", (edge * 100).toFixed(3));
    card.style.setProperty("--cursor-angle", `${angle.toFixed(3)}deg`);
  }

  function onPointerLeave(event) {
    const card = event.target.closest && event.target.closest(".border-glow-card");
    if (!card) return;
    if (!event.relatedTarget || !card.contains(event.relatedTarget)) {
      card.style.removeProperty("--edge-proximity");
      card.style.removeProperty("--cursor-angle");
    }
  }

  function bind(rootEl) {
    if (!rootEl || rootEl.dataset.borderGlowBound === "1") return;
    rootEl.dataset.borderGlowBound = "1";
    rootEl.addEventListener("pointermove", onPointerMove);
    rootEl.addEventListener("pointerout", onPointerLeave);
  }

  function easeOutCubic(x) {
    return 1 - Math.pow(1 - x, 3);
  }

  function easeInCubic(x) {
    return x * x * x;
  }

  function animateValue(opts) {
    const start = opts.start || 0;
    const end = opts.end == null ? 100 : opts.end;
    const duration = opts.duration || 1000;
    const delay = opts.delay || 0;
    const ease = opts.ease || easeOutCubic;
    const onUpdate = opts.onUpdate;
    const onEnd = opts.onEnd;
    const t0 = performance.now() + delay;
    let frame = 0;
    function tick() {
      const elapsed = performance.now() - t0;
      const t = Math.min(elapsed / duration, 1);
      onUpdate(start + (end - start) * ease(t));
      if (t < 1) frame = requestAnimationFrame(tick);
      else if (onEnd) onEnd();
    }
    const timer = setTimeout(() => {
      frame = requestAnimationFrame(tick);
    }, delay);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }

  let cancelSweep = null;

  function sweep(card) {
    if (!card || reducedMotion() || coarsePointer()) return;
    if (cancelSweep) cancelSweep();
    const angleStart = 110;
    const angleEnd = 465;
    card.classList.add("sweep-active");
    card.style.setProperty("--cursor-angle", `${angleStart}deg`);
    const animations = [
      animateValue({ duration: 500, onUpdate: (v) => card.style.setProperty("--edge-proximity", v) }),
      animateValue({
        ease: easeInCubic,
        duration: 1500,
        end: 50,
        onUpdate: (v) => {
          card.style.setProperty("--cursor-angle", `${(angleEnd - angleStart) * (v / 100) + angleStart}deg`);
        }
      }),
      animateValue({
        ease: easeOutCubic,
        delay: 1500,
        duration: 2250,
        start: 50,
        end: 100,
        onUpdate: (v) => {
          card.style.setProperty("--cursor-angle", `${(angleEnd - angleStart) * (v / 100) + angleStart}deg`);
        }
      }),
      animateValue({
        ease: easeInCubic,
        delay: 2500,
        duration: 1500,
        start: 100,
        end: 0,
        onUpdate: (v) => card.style.setProperty("--edge-proximity", v),
        onEnd: () => card.classList.remove("sweep-active")
      })
    ];
    cancelSweep = () => {
      animations.forEach((cancel) => cancel());
      card.classList.remove("sweep-active");
      cancelSweep = null;
    };
  }

  root.BorderGlow = { bind, sweep };
})(typeof window !== "undefined" ? window : globalThis);
