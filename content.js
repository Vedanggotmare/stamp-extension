// Stamp — content script
// Handles: region drag-select, cropping the captured pixels, rendering the
// stamp on a canvas, and the live preview/save UI. All UI lives in a shadow
// DOM so the host page's styles can't touch it (and ours can't leak out).

(() => {
  if (window.__stampLoaded) {
    // Re-injection just re-starts the flow.
    if (window.__stampStart) window.__stampStart();
    return;
  }
  window.__stampLoaded = true;

  // ---------- small utilities ----------

  // Seeded RNG (mulberry32) so a given "seed" always renders the same stamp,
  // and "shuffle" just bumps the seed for a fresh-but-stable variant.
  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rand = (rng, lo, hi) => lo + rng() * (hi - lo);
  const pick = (rng, arr) => arr[Math.floor(rng() * arr.length) % arr.length];

  const MONTHS = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];

  // Two curated palettes. Each stamp randomly draws one PAPER (the stamp body)
  // and one INK (the postmark, text, vines, borders). 4 × 4 = lots of pairings,
  // all chosen to sit well together in a vintage-postal aesthetic.
  const PAPERS = [
    { name: "cream", a: "#f8f1dd", b: "#f1e6c9", c: "#e8d9b6", wash: [120, 86, 40], vig: [70, 48, 22] },
    { name: "rose",  a: "#f9e9e2", b: "#f2d8cd", c: "#e8c4b6", wash: [150, 82, 70], vig: [96, 50, 44] },
    { name: "sage",  a: "#ecf1de", b: "#dde6c7", c: "#cdd9af", wash: [78, 104, 54], vig: [48, 64, 32] },
    { name: "mist",  a: "#e4eeef", b: "#d3e2e4", c: "#c0d5d8", wash: [44, 96, 104], vig: [30, 58, 64] }
  ];
  const INKS = [
    { name: "sepia",   hex: "#4a3526", rgb: [74, 53, 38] },
    { name: "navy",    hex: "#27314e", rgb: [39, 49, 78] },
    { name: "oxblood", hex: "#5c2433", rgb: [92, 36, 51] },
    { name: "forest",  hex: "#274a35", rgb: [39, 74, 53] }
  ];
  const rgba = (rgb, a) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;

  // A sinuous vine with leaves and little flowers, drawn between x0..x1 at y.
  function drawVine(c, x0, x1, y, h, ink, rng, light) {
    const span = x1 - x0;
    const amp = h * 0.34;
    const stemA = light ? 0.7 : 0.92;
    const fillA = light ? 0.62 : 0.88;
    const stemY = (t) => y + Math.sin(t * Math.PI * 2) * amp;
    c.save();
    c.lineCap = "round";
    c.lineJoin = "round";

    // main stem (one full wave across the span)
    c.strokeStyle = rgba(ink.rgb, stemA);
    c.lineWidth = Math.max(1.6, h * 0.11);
    c.beginPath();
    for (let t = 0; t <= 1.0001; t += 0.02) {
      const x = x0 + span * t, yy = stemY(t);
      if (t === 0) c.moveTo(x, yy); else c.lineTo(x, yy);
    }
    c.stroke();

    // end tendrils (little curls)
    c.lineWidth = Math.max(1.2, h * 0.07);
    [[x0, -1], [x1, 1]].forEach(([ex, d]) => {
      c.beginPath();
      for (let t = 0; t <= 1.0001; t += 0.05) {
        const a = t * Math.PI * 1.4;
        const r = h * 0.16 * (1 - t * 0.5);
        const px = ex + d * (t * h * 0.45 + Math.cos(a) * r - r);
        const py = y + Math.sin(a) * r * (Math.sin(0) + 1);
        if (t === 0) c.moveTo(ex, y); else c.lineTo(px, py);
      }
      c.stroke();
    });

    // leaves: a pointed teardrop with a center vein
    c.fillStyle = rgba(ink.rgb, fillA);
    const leaf = (x, yy, ang, len) => {
      c.save(); c.translate(x, yy); c.rotate(ang);
      c.beginPath();
      c.moveTo(0, 0);
      c.quadraticCurveTo(len * 0.45, -len * 0.4, len, 0);
      c.quadraticCurveTo(len * 0.45, len * 0.4, 0, 0);
      c.fill();
      c.save(); c.strokeStyle = rgba(ink.rgb, light ? 0.3 : 0.45);
      c.lineWidth = Math.max(0.8, len * 0.04);
      c.beginPath(); c.moveTo(len * 0.08, 0); c.lineTo(len * 0.82, 0); c.stroke();
      c.restore();
      c.restore();
    };
    const nLeaves = 7;
    for (let i = 1; i < nLeaves; i++) {
      const t = i / nLeaves;
      const up = i % 2 === 0 ? -1 : 1;
      // angle the leaf roughly tangent-out from the stem
      leaf(x0 + span * t, stemY(t), up * (1.05 + rand(rng, -0.25, 0.25)), h * rand(rng, 0.46, 0.62));
    }

    // 5-petal flowers
    const flower = (x, yy, r) => {
      c.save(); c.translate(x, yy);
      c.fillStyle = rgba(ink.rgb, fillA);
      for (let k = 0; k < 5; k++) {
        c.save(); c.rotate((k / 5) * Math.PI * 2 + 0.3);
        c.beginPath(); c.ellipse(0, -r * 0.95, r * 0.46, r * 0.86, 0, 0, Math.PI * 2); c.fill();
        c.restore();
      }
      c.fillStyle = rgba(ink.rgb, 0.95);
      c.beginPath(); c.arc(0, 0, r * 0.38, 0, Math.PI * 2); c.fill();
      c.restore();
    };
    const spots = light ? [0.5] : [0.26, 0.74];
    spots.forEach((t) => flower(x0 + span * t, stemY(t), h * rand(rng, 0.34, 0.44)));
    c.restore();
  }

  function pad2(n) { return String(n).padStart(2, "0"); }

  const SETTINGS_DEFAULTS = { subfolder: "stamps", showPrice: true, defaultStyle: "vintage" };
  function getSettings() {
    return new Promise((res) => {
      try {
        chrome.storage.local.get(SETTINGS_DEFAULTS, (s) => {
          res(chrome.runtime.lastError ? { ...SETTINGS_DEFAULTS } : s);
        });
      } catch (e) { res({ ...SETTINGS_DEFAULTS }); }
    });
  }
  function cleanFolder(s) {
    return (s || "")
      .replace(/[<>:"|?*\\]+/g, "")
      .replace(/^\/+|\/+$/g, "")
      .replace(/\/{2,}/g, "/")
      .trim() || "stamps";
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // ---------- denomination (random price) ----------
  function makePrice(rng) {
    const mode = rng();
    if (mode < 0.45) {
      return { sym: pick(rng, ["¢", "₵"]), val: String(Math.floor(rand(rng, 3, 99))), suffix: true };
    } else if (mode < 0.75) {
      return { sym: "₹", val: String(Math.floor(rand(rng, 1, 95))), suffix: false };
    }
    const cur = pick(rng, ["$", "£", "€"]);
    return { sym: cur, val: rand(rng, 0.2, 4.8).toFixed(2), suffix: false };
  }

  // ---------- arc text for the postmark ----------
  function drawArcText(ctx, text, cx, cy, radius, centerAngle, opts) {
    // centerAngle in radians (0 = right, -PI/2 = top). Letters spread around it.
    const size = opts.size, font = opts.font, color = opts.color;
    const spacing = (opts.letterSpacing || 0);
    const bottom = !!opts.bottom; // text reads left-to-right along the bottom arc
    ctx.save();
    ctx.fillStyle = color;
    ctx.font = `${opts.weight || "bold"} ${size}px ${font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // angular width per character
    const chars = text.split("");
    const widths = chars.map((c) => ctx.measureText(c).width + spacing);
    const total = widths.reduce((a, b) => a + b, 0);
    const totalAngle = total / radius;
    let a = centerAngle - (bottom ? -1 : 1) * totalAngle / 2;
    for (let i = 0; i < chars.length; i++) {
      const wAng = widths[i] / radius;
      const charAngle = a + (bottom ? -1 : 1) * wAng / 2;
      ctx.save();
      ctx.translate(cx + Math.cos(charAngle) * radius, cy + Math.sin(charAngle) * radius);
      ctx.rotate(charAngle + (bottom ? -Math.PI / 2 : Math.PI / 2));
      ctx.fillText(chars[i], 0, 0);
      ctx.restore();
      a += (bottom ? -1 : 1) * wAng;
    }
    ctx.restore();
  }

  // ---------- procedural paper noise tile ----------
  let _noiseTile = null;
  function noiseTile() {
    if (_noiseTile) return _noiseTile;
    const c = document.createElement("canvas");
    c.width = c.height = 72;
    const x = c.getContext("2d");
    const img = x.createImageData(72, 72);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 120 + Math.floor(Math.random() * 135);
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = Math.floor(Math.random() * 26); // very faint
    }
    x.putImageData(img, 0, 0);
    _noiseTile = c;
    return c;
  }

  // ---------- the renderer ----------
  // crop: a canvas holding the captured region.
  // returns a canvas (with soft shadow + transparent perforations).
  function renderStamp(crop, opts) {
    const rng = makeRng(opts.seed);
    const vintage = opts.style === "vintage";

    // scale the crop to a sane long-edge
    const maxLong = 660;
    const cw = crop.width, ch = crop.height;
    const s = Math.min(1, maxLong / Math.max(cw, ch));
    const imgW = Math.max(40, Math.round(cw * s));
    const imgH = Math.max(40, Math.round(ch * s));

    const frame = Math.round(Math.min(imgW, imgH) * (vintage ? 0.13 : 0.1)) + 14;
    const bodyW = imgW + frame * 2;
    const bodyH = imgH + frame * 2;
    const pad = 30; // room for the drop shadow

    // ---- stamp body on its own canvas (so we can punch perforations) ----
    const sc = document.createElement("canvas");
    sc.width = bodyW; sc.height = bodyH;
    const c = sc.getContext("2d");

    // random colour pairing: paper (body) × ink (marks). Picked first so the
    // pairing is stable for a given seed; shuffle re-rolls both.
    const paper = pick(rng, PAPERS);
    const ink = pick(rng, INKS);

    // paper base — coloured for both styles (modern just stays crisp & cleaner)
    {
      const g = c.createLinearGradient(0, 0, bodyW, bodyH);
      g.addColorStop(0, paper.a);
      g.addColorStop(0.5, paper.b);
      g.addColorStop(1, paper.c);
      c.fillStyle = g;
      c.fillRect(0, 0, bodyW, bodyH);
      if (vintage) {
        const pat = c.createPattern(noiseTile(), "repeat");
        c.save(); c.globalAlpha = 0.5; c.fillStyle = pat; c.fillRect(0, 0, bodyW, bodyH); c.restore();
      }
    }

    // the captured image
    c.save();
    roundRectPath(c, frame, frame, imgW, imgH, vintage ? 4 : 2);
    c.clip();
    if (vintage) c.filter = "sepia(0.28) saturate(0.85) contrast(0.96) brightness(1.03)";
    c.drawImage(crop, 0, 0, cw, ch, frame, frame, imgW, imgH);
    c.filter = "none";
    if (vintage) {
      // warm wash + paper vignette over the photo (tinted to the paper colour)
      const wash = c.createLinearGradient(frame, frame, frame, frame + imgH);
      wash.addColorStop(0, rgba(paper.wash, 0.06));
      wash.addColorStop(1, rgba(paper.vig, 0.16));
      c.fillStyle = wash; c.fillRect(frame, frame, imgW, imgH);
    }
    c.restore();

    // inner keyline around the photo (ink-coloured)
    c.strokeStyle = vintage ? rgba(ink.rgb, 0.55) : rgba(ink.rgb, 0.8);
    c.lineWidth = vintage ? 2 : 1.2;
    c.strokeRect(frame - 3.5, frame - 3.5, imgW + 7, imgH + 7);
    if (vintage) {
      c.strokeStyle = rgba(ink.rgb, 0.25);
      c.lineWidth = 1;
      c.strokeRect(frame - 7, frame - 7, imgW + 14, imgH + 14);
    }

    // choose the postmark corner now so the denomination can sit opposite it
    const pmCorner = pick(rng, ["tr", "bl", "tl", "br"]);
    const OPP = { tr: "bl", bl: "tr", tl: "br", br: "tl" };

    // ---- denomination in a corner (opposite the postmark) ----
    (function denom() {
      if (opts.showPrice === false) return;
      const p = opts.price;
      const txt = p.suffix ? p.val + p.sym : p.sym + p.val;
      const corner = OPP[pmCorner];
      const fs = Math.round(frame * 0.62) + 4;
      c.save();
      c.fillStyle = ink.hex;
      c.font = `bold ${fs}px ${vintage ? "'Courier New', monospace" : "Arial, sans-serif"}`;
      c.textBaseline = "middle";
      const m = 6;
      let x, y, align;
      if (corner === "tl") { x = m + 4; y = frame / 2; align = "left"; }
      else if (corner === "tr") { x = bodyW - m - 4; y = frame / 2; align = "right"; }
      else if (corner === "bl") { x = m + 4; y = bodyH - frame / 2; align = "left"; }
      else { x = bodyW - m - 4; y = bodyH - frame / 2; align = "right"; }
      c.textAlign = align;
      if (vintage) {
        // little boxed value like old stamps
        const w = c.measureText(txt).width;
        c.save();
        c.strokeStyle = rgba(ink.rgb, 0.6); c.lineWidth = 1.5;
        const bx = align === "left" ? x - 4 : x - w - 6;
        roundRectPath(c, bx, y - fs * 0.62, w + 10, fs * 1.24, 4);
        c.stroke();
        c.restore();
      }
      c.fillText(txt, x, y);
      c.restore();
    })();

    // ---- vines & flowers along the bottom frame (date now lives in the postmark) ----
    (function botanical() {
      const margin = frame * 1.1;
      drawVine(c, margin, bodyW - margin, bodyH - frame * 0.5, frame * 0.56, ink, rng, !vintage);
    })();

    // ---- top label ----
    (function topLabel() {
      const fs = Math.round(frame * 0.34) + 3;
      c.save();
      c.fillStyle = rgba(ink.rgb, 0.85);
      c.font = `${vintage ? "bold" : "600"} ${fs}px ${vintage ? "Georgia, serif" : "Arial, sans-serif"}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      const word = vintage ? "· POSTAGE ·" : "STAMP";
      c.fillText(word.split("").join(" "), bodyW / 2, frame * 0.42);
      c.restore();
    })();

    // ---- corner ornaments (vintage) ----
    if (vintage) {
      c.save();
      c.fillStyle = rgba(ink.rgb, 0.7);
      c.font = `${Math.round(frame * 0.4)}px Georgia, serif`;
      c.textAlign = "center"; c.textBaseline = "middle";
      const o = frame * 0.5;
      [[o, o], [bodyW - o, o], [o, bodyH - o], [bodyW - o, bodyH - o]].forEach((p) => {
        c.fillText("✦", p[0], p[1]);
      });
      c.restore();
    }

    // ---- postmark (cancellation) ----
    (function postmark() {
      const corner = pmCorner;
      const R = Math.min(imgW, imgH) * rand(rng, 0.28, 0.34);
      let cx, cy;
      const inset = R * 0.55;
      if (corner === "tr") { cx = frame + imgW - inset; cy = frame + inset; }
      else if (corner === "bl") { cx = frame + inset; cy = frame + imgH - inset; }
      else if (corner === "tl") { cx = frame + inset; cy = frame + inset; }
      else { cx = frame + imgW - inset; cy = frame + imgH - inset; }

      const pmInk = rgba(ink.rgb, vintage ? 0.72 : 0.8);
      const rot = rand(rng, -0.22, 0.06);

      // render postmark to its own layer so we can fade it unevenly (vintage)
      const pc = document.createElement("canvas");
      // wide enough that the wavy cancellation lines (out to ~2.3R) aren't clipped
      pc.width = pc.height = Math.ceil(R * 5);
      const p = pc.getContext("2d");
      const ox = pc.width / 2, oy = pc.height / 2;
      p.translate(ox, oy);
      p.rotate(rot);
      p.strokeStyle = pmInk; p.fillStyle = pmInk;

      p.lineWidth = vintage ? 4 : 2.5;
      p.beginPath(); p.arc(0, 0, R, 0, Math.PI * 2); p.stroke();
      p.lineWidth = vintage ? 2.5 : 1.5;
      p.beginPath(); p.arc(0, 0, R * 0.66, 0, Math.PI * 2); p.stroke();

      // domain curved around the top, time-ish word around the bottom
      const ring = (R + R * 0.66) / 2;
      const dom = (opts.domain || "web").toUpperCase();
      drawArcText(p, dom, 0, 0, ring, -Math.PI / 2, {
        size: Math.max(9, R * 0.16), font: vintage ? "Georgia, serif" : "Arial, sans-serif",
        color: pmInk, letterSpacing: 1, weight: "bold"
      });
      // full date curves around the bottom of the ring
      drawArcText(p, opts.dateStr, 0, 0, ring, Math.PI / 2, {
        size: Math.max(8, R * 0.135), font: vintage ? "Georgia, serif" : "Arial, sans-serif",
        color: pmInk, letterSpacing: 1, weight: "bold", bottom: true
      });

      // center: full time down to the second
      p.fillStyle = pmInk;
      p.textAlign = "center"; p.textBaseline = "middle";
      p.font = `${Math.max(7, R * 0.12)}px ${vintage ? "Georgia, serif" : "Arial, sans-serif"}`;
      p.fillText(". . .", 0, -R * 0.27);
      p.font = `bold ${Math.max(11, R * 0.225)}px ${vintage ? "Georgia, serif" : "Arial, sans-serif"}`;
      p.fillText(opts.timeStr, 0, 0);
      p.font = `${Math.max(7, R * 0.12)}px ${vintage ? "Georgia, serif" : "Arial, sans-serif"}`;
      p.fillText(". . .", 0, R * 0.27);

      // killer wavy lines beside the circle
      const dir = (corner === "tr" || corner === "br") ? -1 : 1; // point toward open space
      p.lineWidth = vintage ? 3.2 : 2;
      for (let i = -2; i <= 2; i++) {
        p.beginPath();
        const baseY = i * (R * 0.16);
        for (let t = 0; t <= 1; t += 0.04) {
          const x = dir * (R * 1.05 + t * R * 1.25);
          const y = baseY + Math.sin(t * Math.PI * 3) * (R * 0.05);
          if (t === 0) p.moveTo(x, y); else p.lineTo(x, y);
        }
        p.stroke();
      }

      // uneven ink (vintage): punch faint holes inside the mark
      if (vintage) {
        p.globalCompositeOperation = "destination-out";
        for (let i = 0; i < 26; i++) {
          const ang = rng() * Math.PI * 2, rr = rng() * R;
          p.globalAlpha = rand(rng, 0.05, 0.22);
          p.beginPath();
          p.arc(Math.cos(ang) * rr, Math.sin(ang) * rr, rand(rng, 1, 4.5), 0, Math.PI * 2);
          p.fill();
        }
        p.globalAlpha = 1; p.globalCompositeOperation = "source-over";
      }

      c.save();
      c.globalAlpha = vintage ? 0.92 : 0.95;
      c.drawImage(pc, cx - ox, cy - oy);
      c.restore();
    })();

    // ---- stains & specks (vintage only) ----
    if (vintage) {
      c.save();
      // coffee ring (tinted to the paper's warm tone)
      if (rng() < 0.7) {
        const rx = rand(rng, frame, bodyW - frame), ry = rand(rng, frame, bodyH - frame);
        const rr = rand(rng, imgW * 0.12, imgW * 0.22);
        c.strokeStyle = rgba(paper.wash, rand(rng, 0.1, 0.2));
        c.lineWidth = rand(rng, 3, 7);
        c.beginPath(); c.arc(rx, ry, rr, 0, Math.PI * 2); c.stroke();
      }
      // ink specks (in the ink colour)
      const specks = Math.floor(rand(rng, 8, 20));
      for (let i = 0; i < specks; i++) {
        c.fillStyle = rgba(ink.rgb, rand(rng, 0.08, 0.3));
        c.beginPath();
        c.arc(rand(rng, 4, bodyW - 4), rand(rng, 4, bodyH - 4), rand(rng, 0.5, 2.4), 0, Math.PI * 2);
        c.fill();
      }
      // overall edge vignette
      const vg = c.createRadialGradient(bodyW / 2, bodyH / 2, Math.min(bodyW, bodyH) * 0.35,
        bodyW / 2, bodyH / 2, Math.max(bodyW, bodyH) * 0.62);
      vg.addColorStop(0, rgba(paper.vig, 0));
      vg.addColorStop(1, rgba(paper.vig, 0.16));
      c.fillStyle = vg; c.fillRect(0, 0, bodyW, bodyH);
      c.restore();
    }

    // ---- punch perforations along the edges ----
    (function perforate() {
      c.globalCompositeOperation = "destination-out";
      const spacing = vintage ? 17 : 14;
      const radius = vintage ? spacing * 0.42 : spacing * 0.38;
      const nx = Math.max(6, Math.round(bodyW / spacing));
      const ny = Math.max(6, Math.round(bodyH / spacing));
      const sx = bodyW / nx, sy = bodyH / ny;
      const hole = (x, y) => { c.beginPath(); c.arc(x, y, radius, 0, Math.PI * 2); c.fill(); };
      for (let i = 0; i <= nx; i++) { hole(i * sx, 0); hole(i * sx, bodyH); }
      for (let j = 0; j <= ny; j++) { hole(0, j * sy); hole(bodyW, j * sy); }
      c.globalCompositeOperation = "source-over";
    })();

    // ---- compose onto final canvas with a soft, silhouette-accurate shadow ----
    const out = document.createElement("canvas");
    out.width = bodyW + pad * 2;
    out.height = bodyH + pad * 2;
    const o = out.getContext("2d");
    o.save();
    o.shadowColor = "rgba(0,0,0,0.34)";
    o.shadowBlur = 22;
    o.shadowOffsetX = 0;
    o.shadowOffsetY = 9;
    o.drawImage(sc, pad, pad);
    o.restore();
    return out;
  }

  // ---------- UI / flow ----------

  let host, shadow, state;

  function tearDown() {
    if (host && host.parentNode) host.parentNode.removeChild(host);
    host = shadow = null;
    document.removeEventListener("keydown", onKey, true);
  }

  function onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); tearDown(); }
  }

  function mountHost() {
    tearDown();
    host = document.createElement("div");
    host.style.cssText =
      "all:initial;position:fixed;inset:0;z-index:2147483647;";
    shadow = host.attachShadow({ mode: "open" });
    document.documentElement.appendChild(host);
    document.addEventListener("keydown", onKey, true);
  }

  const FONT_STACK = "'Helvetica Neue',Helvetica,Arial,sans-serif";

  // ----- step 1: drag to select a region -----
  function startSelection() {
    mountHost();
    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <style>
        .ov{position:fixed;inset:0;cursor:crosshair;font-family:${FONT_STACK};}
        .dim{position:absolute;inset:0;background:rgba(15,16,20,0.5);}
        .sel{position:absolute;border:2px solid #ffd76a;box-shadow:0 0 0 9999px rgba(15,16,20,0.5);
             border-radius:3px;display:none;}
        .dims{position:absolute;transform:translateY(-130%);background:#ffd76a;color:#1b1b1b;
             font-size:12px;font-weight:700;padding:3px 7px;border-radius:4px;white-space:nowrap;}
        .hint{position:fixed;left:50%;top:24px;transform:translateX(-50%);background:rgba(20,20,24,0.92);
             color:#fff;font-size:13px;padding:9px 16px;border-radius:999px;border:1px solid rgba(255,255,255,0.14);
             box-shadow:0 8px 30px rgba(0,0,0,.4);letter-spacing:.2px;}
        .hint b{color:#ffd76a;}
      </style>
      <div class="ov">
        <div class="dim"></div>
        <div class="sel"><div class="dims"></div></div>
      </div>
      <div class="hint">Drag to select the area to stamp · <b>Esc</b> to cancel</div>
    `;
    shadow.appendChild(wrap);
    const ov = shadow.querySelector(".ov");
    const dim = shadow.querySelector(".dim");
    const sel = shadow.querySelector(".sel");
    const dims = shadow.querySelector(".dims");

    let sx = 0, sy = 0, drawing = false, rect = null;

    ov.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      drawing = true; sx = e.clientX; sy = e.clientY;
      dim.style.display = "none"; // the .sel box provides the dim via huge box-shadow
      sel.style.display = "block";
      sel.style.left = sx + "px"; sel.style.top = sy + "px";
      sel.style.width = "0px"; sel.style.height = "0px";
    });
    window.addEventListener("mousemove", onMove, true);
    function onMove(e) {
      if (!drawing) return;
      const x = Math.min(e.clientX, sx), y = Math.min(e.clientY, sy);
      const w = Math.abs(e.clientX - sx), h = Math.abs(e.clientY - sy);
      sel.style.left = x + "px"; sel.style.top = y + "px";
      sel.style.width = w + "px"; sel.style.height = h + "px";
      dims.textContent = `${Math.round(w)} × ${Math.round(h)}`;
      rect = { x, y, w, h };
    }
    window.addEventListener("mouseup", onUp, true);
    function onUp() {
      if (!drawing) return;
      drawing = false;
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("mouseup", onUp, true);
      if (!rect || rect.w < 8 || rect.h < 8) { tearDown(); return; }
      capture(rect);
    }
  }

  // ----- step 2: hide UI, grab pixels, crop -----
  function capture(rect) {
    // hide our overlay so it isn't in the screenshot
    host.style.display = "none";
    // wait two frames to be sure the page repainted without our overlay
    requestAnimationFrame(() => requestAnimationFrame(async () => {
      let resp;
      try {
        resp = await chrome.runtime.sendMessage({ type: "STAMP_CAPTURE" });
      } catch (e) { resp = { ok: false, error: String(e) }; }
      host.style.display = "";
      if (!resp || !resp.ok) { toastError("Couldn't capture this page."); return; }
      const img = new Image();
      img.onload = () => {
        const dpr = window.devicePixelRatio || 1;
        const crop = document.createElement("canvas");
        crop.width = Math.max(1, Math.round(rect.w * dpr));
        crop.height = Math.max(1, Math.round(rect.h * dpr));
        const cx = crop.getContext("2d");
        cx.drawImage(img,
          rect.x * dpr, rect.y * dpr, rect.w * dpr, rect.h * dpr,
          0, 0, crop.width, crop.height);
        openPreview(crop);
      };
      img.onerror = () => toastError("Capture decode failed.");
      img.src = resp.dataUrl;
    }));
  }

  function toastError(msg) {
    mountHost();
    const d = document.createElement("div");
    d.innerHTML = `<div style="position:fixed;left:50%;top:28px;transform:translateX(-50%);
      font-family:${FONT_STACK};background:#3a1d1d;color:#ffd9d9;border:1px solid #6a3a3a;
      padding:10px 16px;border-radius:10px;font-size:13px;box-shadow:0 10px 30px rgba(0,0,0,.4)">${msg}</div>`;
    shadow.appendChild(d);
    setTimeout(tearDown, 2200);
  }

  // ----- step 3: live preview + save -----
  async function openPreview(crop) {
    const settings = await getSettings();
    const now = new Date();
    const domain = (location.hostname || "web").replace(/^www\./, "");
    const dateStr = `${pad2(now.getDate())} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
    const dateShort = `${pad2(now.getDate())}.${pad2(now.getMonth() + 1)}.${String(now.getFullYear()).slice(2)}`;
    const timeStr = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;

    state = {
      crop, domain, dateStr, dateShort, timeStr,
      style: settings.defaultStyle === "modern" ? "modern" : "vintage",
      showPrice: settings.showPrice !== false,
      subfolder: cleanFolder(settings.subfolder),
      seed: (Math.floor(Math.random() * 1e9)) >>> 0
    };

    mountHost();
    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <style>
        :host{all:initial;}
        .back{position:fixed;inset:0;background:rgba(12,12,16,0.62);backdrop-filter:blur(6px);
          display:flex;align-items:center;justify-content:center;font-family:${FONT_STACK};}
        .card{width:min(560px,92vw);max-height:92vh;overflow:auto;background:#15161b;color:#eee;
          border:1px solid rgba(255,255,255,0.09);border-radius:18px;box-shadow:0 30px 90px rgba(0,0,0,.6);
          padding:20px 20px 18px;}
        .hd{display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;}
        .ttl{font-size:17px;font-weight:700;letter-spacing:.2px;}
        .sub{font-size:12px;color:#9a9aa6;margin-top:2px;}
        .x{cursor:pointer;border:none;background:rgba(255,255,255,.06);color:#ccc;width:30px;height:30px;
          border-radius:8px;font-size:15px;line-height:1;}
        .x:hover{background:rgba(255,255,255,.12);}
        .stage{margin:14px 0;border-radius:14px;padding:22px;display:flex;align-items:center;justify-content:center;
          background:
            radial-gradient(120% 120% at 30% 20%, #efe7d6 0%, #d9cdb4 55%, #c7b899 100%);
          box-shadow:inset 0 0 0 1px rgba(0,0,0,.08);}
        .stage.modern{background:radial-gradient(120% 120% at 30% 20%,#2a2c34 0%,#1c1d23 60%,#141419 100%);}
        .stage img{max-width:100%;max-height:48vh;display:block;}
        .tabs{display:flex;gap:8px;margin-bottom:12px;}
        .tab{flex:1;cursor:pointer;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.03);
          color:#cfcfd8;border-radius:10px;padding:9px;font-size:13px;font-weight:600;text-align:center;}
        .tab.on{background:#ffd76a;color:#1b1b1b;border-color:#ffd76a;}
        .opt{display:flex;align-items:center;gap:9px;margin:0 2px 12px;font-size:13px;
          color:#cfcfd8;cursor:pointer;user-select:none;}
        .opt input{width:16px;height:16px;accent-color:#ffd76a;}
        .row{display:flex;gap:9px;}
        .btn{cursor:pointer;border:none;border-radius:11px;padding:12px 14px;font-size:13.5px;font-weight:700;
          display:flex;align-items:center;justify-content:center;gap:7px;}
        .ghost{background:rgba(255,255,255,.07);color:#e8e8ee;flex:0 0 auto;}
        .ghost:hover{background:rgba(255,255,255,.13);}
        .save{background:linear-gradient(180deg,#ffe08a,#ffce4d);color:#241c00;flex:1;}
        .save:hover{filter:brightness(1.04);}
        .file{font-size:11px;color:#7d7d88;margin-top:10px;text-align:center;font-family:ui-monospace,monospace;}
        .ok{color:#7be38a;}
      </style>
      <div class="back">
        <div class="card">
          <div class="hd">
            <div>
              <div class="ttl">Your stamp</div>
              <div class="sub">${domain} · ${dateStr} · ${timeStr}</div>
            </div>
            <button class="x" title="Close (Esc)">✕</button>
          </div>
          <div class="tabs">
            <div class="tab" data-style="vintage">Vintage postage</div>
            <div class="tab" data-style="modern">Clean modern</div>
          </div>
          <div class="stage"><img alt="stamp preview"/></div>
          <label class="opt"><input type="checkbox" class="priceck"/> Show denomination (price)</label>
          <div class="row">
            <button class="btn ghost" data-act="shuffle" title="Re-roll price, postmark & stains">🎲 Shuffle</button>
            <button class="btn save" data-act="save">⬇ Save stamp</button>
          </div>
          <div class="file"></div>
        </div>
      </div>
    `;
    shadow.appendChild(wrap);

    const stage = shadow.querySelector(".stage");
    const imgEl = shadow.querySelector(".stage img");
    const fileEl = shadow.querySelector(".file");
    const tabs = shadow.querySelectorAll(".tab");
    const priceCk = shadow.querySelector(".priceck");

    // reflect saved defaults in the controls
    tabs.forEach((t) => t.classList.toggle("on", t.dataset.style === state.style));
    priceCk.checked = state.showPrice;

    function rerender() {
      state.price = makePrice(makeRng(state.seed ^ 0x9e3779b9));
      const canvas = renderStamp(state.crop, state);
      state.canvas = canvas;
      imgEl.src = canvas.toDataURL("image/png");
      stage.classList.toggle("modern", state.style === "modern");
      const safe = state.domain.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");
      const ts = `${state.dateShort.replace(/\./g, "")}-${state.timeStr.replace(/:/g, "")}`;
      state.filename = `${state.subfolder}/stamp-${safe}-${ts}.png`;
      fileEl.textContent = "→ " + state.filename;
    }

    tabs.forEach((t) => t.addEventListener("click", () => {
      tabs.forEach((o) => o.classList.remove("on"));
      t.classList.add("on");
      state.style = t.dataset.style;
      rerender();
    }));

    priceCk.addEventListener("change", () => {
      state.showPrice = priceCk.checked;
      rerender();
    });

    shadow.querySelector('[data-act="shuffle"]').addEventListener("click", () => {
      state.seed = (state.seed * 1664525 + 1013904223) >>> 0;
      rerender();
    });
    shadow.querySelector(".x").addEventListener("click", tearDown);
    shadow.querySelector(".back").addEventListener("mousedown", (e) => {
      if (e.target.classList.contains("back")) tearDown();
    });

    const saveBtn = shadow.querySelector('[data-act="save"]');
    saveBtn.addEventListener("click", async () => {
      saveBtn.textContent = "Saving…";
      saveBtn.disabled = true;
      try {
        const dataUrl = state.canvas.toDataURL("image/png");
        const resp = await chrome.runtime.sendMessage({
          type: "STAMP_SAVE", dataUrl, filename: state.filename
        });
        if (resp && resp.ok) {
          saveBtn.innerHTML = "✓ Saved";
          fileEl.innerHTML = '<span class="ok">Saved to ' + state.filename + "</span>";
          setTimeout(tearDown, 1100);
        } else {
          saveBtn.textContent = "⬇ Save to Downloads/stamps";
          saveBtn.disabled = false;
          fileEl.textContent = "Save failed: " + (resp && resp.error || "unknown");
        }
      } catch (e) {
        saveBtn.textContent = "⬇ Save to Downloads/stamps";
        saveBtn.disabled = false;
        fileEl.textContent = "Save failed: " + String(e);
      }
    });

    rerender();
  }

  window.__stampStart = startSelection;

  // message from the background worker
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "STAMP_START") startSelection();
  });
})();
