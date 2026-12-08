/* YamVideo graphics engine, template version 1.
 *
 * Builds every graphic from one JSON object, then one paused GSAP timeline. The same file
 * runs in the app's preview (WKWebView), in HyperFrames for export, and in Node for
 * planning (`plan` only, no DOM). Synchronous and deterministic: no timers, no network,
 * no randomness. (Cards clear of the bubble are measured again when the fonts and the
 * pictures are in; see `settleClear`.) Text from the JSON is only ever set as textContent.
 * See docs/plans/graphics-track.md.
 */
(function (root) {
  "use strict";

  const VERSION = 1;
  const COLUMN = { left: 1240, top: 72, width: 640, height: 900 };
  const PANEL_MOVE = { left: 960, top: 0, width: 960, height: 1080 };
  const PANEL_STAY = { left: 1110, top: 0, width: 810, height: 1080 };
  const PANEL_MERGE_GAP = 1.0;   // panel graphics closer than this share one panel
  const PANEL_SLIDE = 0.8;       // the panel and the video move take this long
  const VIDEO_SHIFT = 480;       // the video moves this far left while a panel shows
  const ZONES = {
    namePlate: "column", featureList: "column", titleCard: "column", phoneScreens: "column",
    route: "column", link: "column", endCard: "column",
    panelTitle: "panel", rule: "panel", checklist: "panel",
    endScreen: "screen",
    logoBadge: "speaker",
    kineticText: "cover", sectionCard: "cover",
  };
  const STAGE = { left: 0, top: 0, width: 1920, height: 1080 };
  const DEFAULT_STYLE = { accent: "#F5C42C", panel: "shade", moveVideo: true, edge: 170, look: "glass" };
  /**
   * The style's size, for viewers on a phone (the app's GraphicsStyle.size, 1 to 1.5):
   * cards grow by it about the column's top-right corner (a 600 px card's right edge), so
   * they grow left, away from the frame's edge; panels grow by half as much about the
   * panel's top-right corner, so they stay on their shade. Speaker and screen zones, and
   * Shorts, keep their own sizes.
   */
  const SIZE_RANGE = { min: 1, max: 1.5 };
  const SIZE_ANCHOR = { column: { x: 1840, y: 72 }, panel: { x: 1860, y: 40 } };
  function sizeOf(zone, style, short) {
    if (short || !SIZE_ANCHOR[zone]) return 1;
    const size = Math.max(SIZE_RANGE.min, Math.min(SIZE_RANGE.max, num(style.size, 1)));
    return zone === "panel" ? 1 + (size - 1) / 2 : size;
  }
  const PANEL_PAD = 108;         // panel content starts this far past the soft edge's start

  /**
   * Pure: where a Short (a 1080×1920 canvas) puts things. Each zone is where the template's
   * own zone (the 640×900 column, the 960×1080 panel) has its top-left corner, and its size.
   * Zoomed out, the cards, the bottom sheet and the captions sit `drop` pixels lower, under
   * the face. The app has the same numbers (ShortLayout in Sources/Shorts.swift).
   */
  const SHORT_STAGE = { left: 0, top: 0, width: 1080, height: 1920 };
  const SHORT_PANELS = {
    sheet: { x: 29, y: 717, scale: 0.9 },
    shade: { x: 0, y: 312, scale: 0.96 },
    split: { x: 53, y: 802, scale: 0.85 },
  };
  function shortLayout(panels, drop) {
    const name = SHORT_PANELS[panels] ? panels : "sheet";
    const d = typeof drop === "number" && isFinite(drop) ? Math.max(0, Math.min(400, drop)) : 0;
    const panel = Object.assign({}, SHORT_PANELS[name]);
    if (name === "sheet") panel.y += d;
    return {
      panels: name, stage: SHORT_STAGE, drop: d,
      column: { x: 72, y: 760 + d, scale: 1.2 },
      panel,
      sheetTop: 700 + d, lift: 240,
      splitFrame: { x: 333, y: 112, w: 414, h: 736 },
      captionBottom: 1320 + d,
    };
  }

  /** The video move curve. Core Image and FFmpeg use the same polynomial. */
  function smooth(p) { return p * p * (3 - 2 * p); }

  function zoneOf(kind) {
    const zone = ZONES[kind];
    if (!zone) throw new Error("Unknown graphic kind: " + kind);
    return zone;
  }

  function parseRate(value) {
    if (typeof value === "number") return value;
    const text = String(value || "30");
    const parts = text.split("/");
    return parts.length === 2 ? Number(parts[0]) / Number(parts[1]) : Number(text);
  }

  /**
   * Pure: where the end screen puts everything on the 1920×1080 stage. The speaker's frame
   * (half size), YouTube's Subscribe circle and one or two 16:9 video cards, and the text by
   * the circle. The app has the same numbers (EndScreenLayout in Sources/EndScreen.swift).
   */
  function endLayout(props) {
    const p = props || {};
    const videos = p.videos === 1 ? 1 : 2;
    const side = p.side === "right" ? "right" : "left";
    const card = (y) => ({ x: 1209, y, w: 615, h: 346 });
    // The circle ends inside YouTube's element area (bottom 917), so the frame sits high.
    let frame = { x: 160, y: 92, w: 832, h: 468 };
    let circle = { x: 96, y: 612, w: 296, h: 296 };
    let text = { x: 432, y: 612, w: 624, h: 296 };
    let cards = videos === 2 ? [card(162), card(556)] : [card(153)];
    if (side === "right") {
      const flip = (r) => ({ x: 1920 - r.x - r.w, y: r.y, w: r.w, h: r.h });
      frame = flip(frame); circle = flip(circle); text = flip(text); cards = cards.map(flip);
    }
    return { videos, side, frame, circle, text, cards };
  }

  /** Pure: zones, panel spans and render units. Shared with Tools/Graphics/assemble.mjs. */
  function plan(data) {
    const items = (data.items || []).slice().sort((a, b) => a.start - b.start);
    const spans = [];
    for (const g of items) {
      if (zoneOf(g.kind) !== "panel") continue;
      const last = spans[spans.length - 1];
      if (last && g.start - last.end < PANEL_MERGE_GAP) {
        last.end = Math.max(last.end, g.end);
        last.items.push(g.id);
      } else {
        spans.push({ id: "panel-" + spans.length, start: g.start, end: g.end, items: [g.id] });
      }
    }
    // A panel's shade comes before the graphics that start with it, so they draw over it.
    const units = items.map((g) => ({ id: g.id, kind: g.kind, start: g.start, end: g.end }))
      .concat(spans.map((s) => ({ id: s.id, kind: "panel", start: s.start, end: s.end + PANEL_SLIDE })))
      .sort((a, b) => a.start - b.start || (b.kind === "panel") - (a.kind === "panel"));
    return { version: VERSION, items, spans, units };
  }

  // ───────────────────────── DOM helpers ─────────────────────────

  const SVG_TAGS = new Set(["svg", "path", "circle", "rect", "text", "g", "line", "image", "defs", "filter", "feMorphology", "feFlood", "feComposite", "feMerge", "feMergeNode"]);
  function h(tag, attrs) {
    const node = SVG_TAGS.has(tag)
      ? document.createElementNS("http://www.w3.org/2000/svg", tag)
      : document.createElement(tag);
    for (const key in attrs || {}) {
      const value = attrs[key];
      if (value === null || value === undefined) continue;
      if (key === "text") node.textContent = String(value);
      else node.setAttribute(key, String(value));
    }
    for (let i = 2; i < arguments.length; i++) append(node, arguments[i]);
    return node;
  }
  function append(node, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) { child.forEach((c) => append(node, c)); return; }
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  /** A short uppercase label in the accent colour. No leading bar: viewers read it as a dash. */
  function kicker(text, pill) {
    return { bar: null, node: h("div", { class: "yg-kicker" + (pill ? " yg-pill" : "") }, h("span", { text: text || "" })) };
  }
  function pad2(n) { return n < 10 ? "0" + n : String(n); }
  function num(value, fallback) { return typeof value === "number" && isFinite(value) ? value : fallback; }

  const ICONS = {
    camera: [["rect", { x: 17, y: 20, width: 14, height: 24, rx: 4 }], ["rect", { x: 15, y: 4, width: 18, height: 13, rx: 3 }],
      ["circle", { cx: 24, cy: 10.5, r: 3.6 }], ["path", { d: "M24 17v3" }], ["circle", { cx: 24, cy: 31, r: 2 }]],
    mic: [["rect", { x: 17, y: 10, width: 14, height: 22, rx: 7 }], ["path", { d: "M24 32v8M18 40h12" }],
      ["path", { d: "M10 14a14 14 0 0 0 0 14M38 14a14 14 0 0 1 0 14" }]],
    app: [["rect", { x: 8, y: 8, width: 32, height: 32, rx: 9 }], ["path", { d: "M17 24h14M24 17v14" }]],
    link: [["path", { d: "M20 28l8-8" }], ["path", { d: "M22 14l3-3a7 7 0 0 1 10 10l-3 3M26 34l-3 3a7 7 0 0 1-10-10l3-3" }]],
    check: [["circle", { cx: 24, cy: 24, r: 16 }], ["path", { d: "M17 24l5 5 9-10" }]],
  };
  function icon(name) {
    const parts = ICONS[name];
    if (!parts) return null;
    return h("svg", { viewBox: "0 0 48 48", fill: "none", stroke: "var(--yg-accent)", "stroke-width": 2.6,
      "stroke-linecap": "round", "stroke-linejoin": "round" }, parts.map((p) => h(p[0], p[1])));
  }

  // ───────────────────────── Kinds ─────────────────────────
  // Each kind builds its DOM inside `inner` and schedules its beats on the context `c`.
  // Beat times (`at`) are seconds after the graphic's start.

  const KINDS = {};

  KINDS.namePlate = function (inner, p, c) {
    // Reusable Mosaic wording + independently drawn ink symbols. No panel surface.
    if (p.variant === "inkStory" || p.variant === "paperStory") {
      const bx=parseFloat(c.host.style.left)||0, by=parseFloat(c.host.style.top)||0;
      const x=num(p.x,40)-bx,y=num(p.y,105)-by,w=num(p.width,650),ink=p.ink||"#fffbed";
      const root=h("div",{style:`position:absolute;left:${x}px;top:${y}px;width:${w}px;transform:scale(${num(p.contentScale,1)});transform-origin:0 0;`});append(inner,root);
      function chips(text,left,top,width,at,size){
        const row=h("div",{class:"yg-mosaic-row",style:`position:absolute;left:${left}px;top:${top}px;gap:3px;font:500 ${size}px/1.05 'Helvetica Neue',Arial;white-space:nowrap;`});
        const words=String(text||"").split(/\s+/).filter(Boolean),ctx=document.createElement("canvas").getContext("2d");
        let fs=size;const measure=()=>{ctx.font=`500 ${fs}px 'Helvetica Neue',Arial`;return words.reduce((n,t)=>n+ctx.measureText(t).width+16,0)+3*words.length;};while(fs>24&&measure()>width)fs--;row.style.fontSize=fs+"px";
        words.forEach((word,i)=>{const chip=h("span",{class:"yg-mosaic-word"+(i===words.length-1?" yg-mosaic-dark":""),style:"padding:7px 8px;"});
          for(let k=0;k<8;k++){const tile=h("i",{class:"yg-mosaic-tile",style:`left:${k%4*25}%;top:${Math.floor(k/4)*50}%;`});append(chip,tile);c.tl.fromTo(tile,{opacity:0,scaleX:0},{opacity:1,scaleX:1,duration:.09,ease:"steps(2)"},c.at(at+i*.045+(k*5%8)*.018));}
          const glyph=h("span",{class:"yg-mosaic-glyph",text:word});append(chip,glyph);append(row,chip);c.tl.fromTo(glyph,{opacity:0},{opacity:1,duration:.06},c.at(at+i*.045+.16));});append(root,row);
      }
      function paperAsset(image,px,py,size,at,rotation){
          const sticker=h("div",{style:`position:absolute;left:${px}px;top:${py}px;width:${size}px;height:${size}px;filter:drop-shadow(2px 4px 3px #10181266);`});
          const art=h("svg",{viewBox:"-9 -9 114 114",style:"width:100%;height:100%;overflow:visible;"});
          const filter=h("filter",{id:"paperStoryEdge",x:"-25%",y:"-25%",width:"150%",height:"150%"},
            h("feMorphology",{in:"SourceAlpha",operator:"dilate",radius:5,result:"edge"}),
            h("feFlood",{"flood-color":"#fffdf6",result:"paper"}),
            h("feComposite",{in:"paper",in2:"edge",operator:"in",result:"cutout"}),
            h("feMerge",{},h("feMergeNode",{in:"cutout"}),h("feMergeNode",{in:"SourceGraphic"})));
          append(art,h("defs",{},filter));append(art,h("image",{href:image,x:0,y:0,width:96,height:96,preserveAspectRatio:"xMidYMid meet",filter:"url(#paperStoryEdge)"}));append(sticker,art);append(root,sticker);
          const angle=rotation;
          c.tl.fromTo(sticker,{opacity:0,scale:1.16,rotation:angle-7,y:-10},{opacity:1,scale:1,rotation:angle,y:0,duration:.32,ease:"power2.out"},c.at(at));
      }
      chips(p.title,0,0,w,0,num(p.headingSize,36));
      const symbols={code:["M12 25 Q3 35 13 44 L25 53 M56 25 Q68 35 57 44 L46 53 M39 19 L30 59"],spark:["M35 6 L34 65 M7 35 L65 34 M14 13 L56 57 M13 57 L57 13 M23 8 L47 62 M8 22 L62 47 M8 48 L62 22"],database:["M8 18 C8 4 62 4 62 18 C62 32 8 32 8 18 M8 18 L8 53 C8 68 62 68 62 53 L62 18 M8 36 C8 49 62 49 62 36"],phone:["M20 5 Q13 5 13 13 L14 58 Q14 66 22 65 L50 65 Q57 65 57 57 L56 12 Q56 5 49 5 Z M29 13 L42 13 M30 57 L41 57"],canvas:["M8 10 L62 9 L61 60 L9 61 Z M9 23 L61 22 M16 16 L18 16 M24 16 L26 16 M21 40 L30 48 L49 31"]};
      if (Array.isArray(p.nodes)) {
        (p.nodes||[]).forEach((node,i)=>{
          const nx=num(node.x,0),ny=num(node.y,90),nw=num(node.width,280),at=num(node.at,0),size=num(node.imageSize,100);
          if(node.image)paperAsset(node.image,nx+(nw-size)/2,ny,size,at,num(node.rotation,i%2?4:-5));
          const textY=ny+(node.image?size+12:0);
          chips(node.label,nx,textY,nw,at+.12,num(node.fontSize,p.fontSize||42));
          if(node.detail)chips(node.detail,nx,textY+62,nw,at+.3,num(node.detailSize,32));
        });
        (p.links||[]).forEach(link=>{
          const svg=h("svg",{viewBox:"0 0 650 480",style:"position:absolute;left:0;top:0;width:650px;height:480px;overflow:visible;filter:drop-shadow(0 1px 2px #101812);"});
          const path=h("path",{d:link.d,fill:"none",stroke:link.color||ink,"stroke-width":num(link.strokeWidth,3),"stroke-linecap":"round","stroke-linejoin":"round"});append(svg,h("g",{transform:`scale(${num(p.linkScaleX,1)} 1)`},path));append(root,svg);c.draw(path,num(link.at,0),num(link.duration,.7));
        });
        c.tl.fromTo(c.host,{opacity:0},{opacity:1,duration:.01},c.at(0));c.tl.to(c.host,{opacity:0,duration:.18},c.at(c.length-.18));return;
      }
      (p.rows||[]).slice(0,3).forEach((r,i)=>{
        const at=num(r.at,0),top=90+i*125,key=r.icon||"canvas";
        if(p.variant === "paperStory" && r.image){
          // A die-cut edge follows the asset alpha; there is no rectangular paper panel.
          paperAsset(r.image,0,top-5,96,at,num(r.rotation,i%2?4:-5));
        } else if(p.variant !== "paperStory") {
        const svg=h("svg",{viewBox:"0 0 72 72",style:`position:absolute;left:4px;top:${top}px;width:82px;height:82px;overflow:visible;filter:drop-shadow(0 1px 2px #101812);`});
        (symbols[key]||symbols.canvas).forEach(d=>{const path=h("path",{d,fill:"none",stroke:ink,"stroke-width":2.5,"stroke-linecap":"round","stroke-linejoin":"round"});append(svg,path);c.draw(path,at,.6);});append(root,svg);
        }
        chips(r.label,98,top+13,200,at+.12,num(p.fontSize,40));
        const arrow=h("svg",{viewBox:"0 0 72 80",style:`position:absolute;left:304px;top:${top}px;width:66px;height:80px;overflow:visible;filter:drop-shadow(0 1px 2px #101812);`});
        const line=h("path",{d:"M3 43 Q25 36 59 41 M47 29 Q55 37 61 41 Q54 47 47 52",fill:"none",stroke:ink,"stroke-width":3,"stroke-linecap":"round","stroke-linejoin":"round"});append(arrow,line);append(root,arrow);c.draw(line,at+.35,.55);
        chips(r.detail,380,top+13,w-380,at+.65,num(p.fontSize,40));
      });
      c.tl.fromTo(c.host,{opacity:0},{opacity:1,duration:.01},c.at(0));c.tl.to(c.host,{opacity:0,duration:.18},c.at(c.length-.18));return;
    }
    // A quiet, scene-placed caption. Coordinates are on the 1920 x 1080 picture.
    // Keep this opt-in so existing name plates retain their layout and motion.
    if(p.variant === "frameHeading") {
      const bx=parseFloat(c.host.style.left)||0,by=parseFloat(c.host.style.top)||0;
      const heading=h("div",{class:"yg-frame-heading",style:"position:absolute;left:"+(num(p.x,960)-bx)+"px;top:"+(num(p.y,28)-by)+"px;transform:translateX(-50%);text-align:center;color:"+(p.color||"#203329")+";font:600 "+num(p.fontSize,34)+"px/1.15 Inter,sans-serif;white-space:nowrap;"});
      append(heading,h("span",{text:p.title||"Before"}));
      if(p.detail)append(heading,h("span",{text:" · "+p.detail,style:"font-weight:400;font-size:.72em;opacity:.8;"}));
      append(inner,heading);c.tl.fromTo(c.host,{opacity:0},{opacity:1,duration:.01},c.at(0));c.tl.to(c.host,{opacity:0,duration:.01},c.at(c.length-.01));c.tl.fromTo(heading,{opacity:0},{opacity:1,duration:.08},c.at(0));return;
    }
    if (p.variant === "asideCaption") {
      const parts = [];
      if (p.softEdges) {
        const veil = h("div", { class: "yg-aside-edges", style: "left:" + (-COLUMN.left) + "px;top:" + (-COLUMN.top) + "px;" });
        append(inner, veil);
        c.tl.fromTo(veil, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: "sine.out" }, c.at(0));
        c.tl.to(veil, { opacity: 0, duration: 0.3, ease: "sine.in" }, c.at(c.length - 0.3));
      }
      const add = (text, x, width, delay, until, wordAt) => {
        if (!text) return;
        const node = h("div", { class: "yg-aside-caption", text,
          style: "left:" + (num(x, 80) - COLUMN.left) + "px;top:" + (num(p.y, 570) - COLUMN.top - (p.balanced ? 75 : 0)) +
            "px;width:" + num(width, 480) + "px;font-size:" + num(p.fontSize, 46) + "px;" });
        node.style.fontWeight = String(num(p.fontWeight, 400));
        if (p.balanced) node.classList.add("yg-aside-balanced");
        if (p.noShadow) node.style.textShadow = "none";
        if (p.motion === "mosaic") {
          node.classList.add("yg-mosaic-caption");
          node.textContent = "";
          const words = text.trim().split(/\s+/);
          const row = h("div", { class: "yg-mosaic-row" });
          const measure = document.createElement("canvas").getContext("2d");
          let font = num(p.fontSize, 50);
          const fits = () => {
            measure.font = "500 " + font + "px 'Helvetica Neue', Arial";
            return words.reduce((sum, word) => sum + measure.measureText(word).width + 20, 0) + (words.length - 1) * 4;
          };
          while (font > 36 && fits() > num(width, 480)) font -= 1;
          row.style.fontSize = font + "px";
          words.forEach((word, i) => {
            const dark = words.length > 1 && i === words.length - 1;
            const chip = h("span", { class: "yg-mosaic-word" + (dark ? " yg-mosaic-dark" : "") });
            const glyph = h("span", { class: "yg-mosaic-glyph", text: word });
            const time = num(delay, 0) + (Array.isArray(wordAt) ? num(wordAt[i], i * 0.065) : i * 0.065);
            for (let k = 0; k < 8; k++) {
              const tile = h("i", { class: "yg-mosaic-tile", style: "left:" + (k % 4 * 25) + "%;top:" + (Math.floor(k / 4) * 50) + "%;" });
              append(chip, tile);
              c.tl.fromTo(tile, { opacity: 0, scaleX: 0 }, { opacity: 1, scaleX: 1, duration: 0.09, ease: "steps(2)" }, c.at(time + (k * 5 % 8) * 0.018));
            }
            append(chip, glyph); append(row, chip);
            c.tl.fromTo(glyph, { opacity: 0 }, { opacity: 1, duration: 0.08, ease: "none" }, c.at(time + 0.14));
            c.tl.fromTo(chip, { y: i % 2 ? -3 : 3 }, { y: 0, duration: 0.24, ease: "steps(3)" }, c.at(time));
          });
          append(node, row);
        }
        append(inner, node); parts.push(node);
        c.tl.fromTo(node, { opacity: 0, y: p.motion === "mosaic" ? 0 : 5 }, { opacity: 1, y: 0, duration: p.motion === "mosaic" ? 0.01 : 0.18, ease: "power1.out" }, c.at(num(delay, 0)));
        c.tl.to(node, { opacity: 0, duration: 0.16, ease: "power1.in" }, c.at(Math.min(c.length, num(until, c.length)) - 0.16));
      };
      add(p.title, p.leftX, p.width, p.leftAt, null, p.leftWordAt);
      if (Array.isArray(p.rightPhrases) && p.rightPhrases.length) {
        for (const phrase of p.rightPhrases) add(phrase.text, num(p.rightX, 1370), num(p.rightWidth, 470), phrase.at, phrase.end, phrase.wordAt);
      } else add(p.right, num(p.rightX, 1370), num(p.rightWidth, 470), p.rightAt, null, p.rightWordAt);
      c.tl.fromTo(c.host, { opacity: 0 }, { opacity: 1, duration: 0.01 }, c.at(0));
      c.tl.to(c.host, { opacity: 0, duration: 0.01 }, c.at(c.length));
      return;
    }
    const k = kicker(p.kicker);
    const name = h("div", { class: "yg-np-name", text: p.title });
    const role = h("div", { class: "yg-np-role yg-muted", text: p.detail });
    append(inner, h("div", { class: "yg-np-plate yg-glass" }, k.node, name, role));
    c.enterColumn();
    c.grow(k.bar, 0.25);
    c.up([name, role], 0.3, 0.12);
    c.exitColumn();
  };

  KINDS.featureList = function (inner, p, c) {
    const k = kicker(p.kicker, true);
    const list = h("div", { class: "yg-fl-list" });
    append(inner, [k.node, list]);
    c.enterColumn();
    c.grow(k.bar, 0.2);
    for (const item of p.items || []) {
      // A product photo (transparent PNG) takes the icon's place and pops in with a tilt.
      const photo = item.image ? h("div", { class: "yg-fl-photo" }, h("img", { src: item.image, alt: "" })) : null;
      const row = h("div", { class: "yg-fl-row yg-glass" + (photo ? " yg-has-photo" : "") },
        photo || (icon(item.icon) ? h("div", { class: "yg-fl-icon" }, icon(item.icon)) : null),
        h("div", {}, h("div", { class: "yg-fl-t", text: item.title }), h("div", { class: "yg-fl-d yg-muted", text: item.detail })));
      append(list, row);
      c.up(row, num(item.at, 0.2));
      if (photo) c.tl.fromTo(photo, { opacity: 0, scale: 0.6, rotation: -10 }, { opacity: 1, scale: 1, rotation: 0, duration: 0.6, ease: "back.out(1.7)" }, c.at(num(item.at, 0.2) + 0.15));
      const stat = item.stat;
      if (stat) {
        const digits = h("span", { text: String(Math.round(num(stat.from, 0))) });
        const value = h("span", { class: "yg-fl-val" }, digits, stat.suffix ? h("span", { class: "yg-fl-x", text: stat.suffix }) : null);
        const pill = h("div", { class: "yg-fl-stat yg-glass" }, h("span", { class: "yg-fl-lbl yg-muted", text: stat.label }), value);
        append(list, pill);
        c.up(pill, num(stat.at, 1));
        c.count(digits, num(stat.from, 0), num(stat.to, 0), "", num(stat.at, 1) + 0.2, 2.4);
        c.pop(value, num(stat.at, 1) + 2.6);
      }
    }
    c.exitColumn();
  };

  KINDS.titleCard = function (inner, p, c) {
    // Optional compact progress card for a walking weekly update.
    if (p.variant === "weeklyProgress") {
      const count = h("span", { class: "yg-week-count", text: (p.completed || 0) + " of " + (p.total || 1) });
      const rows = (p.items || []).map((item) => h("div", { class: "yg-week-row " + (item.state || "next") },
        h("span", { class: "yg-week-check", text: item.state === "done" ? "✓" : "" }),
        h("span", { class: "yg-week-text", text: item.text })));
      const binding = h("div", { class: "yg-week-binding", "aria-hidden": "true" },
        Array.from({ length: 8 }, () => h("span", { class: "yg-week-ring" })));
      const page = h("div", { class: "yg-week-page" },
        h("div", { class: "yg-week-head" }, h("span", { class: "yg-week-dot" }),
          h("span", { class: "yg-week-title", text: p.title || "This week" }), count),
        h("div", { class: "yg-week-list" }, rows));
      const card = h("div", { class: "yg-week-card" }, binding, page);
      const scene = p.fullPage ? h("div", { class: "yg-week-full-page" + (p.pip ? " yg-with-speaker" : "") }, card) : card;
      append(inner, scene);
      // Real screenshots share the timed note, so preview and export use one clock.
      const visuals = p.fullPage && Array.isArray(p.visuals) ? p.visuals : [];
      const screenFirst = visuals.length > 0 && p.presentation === "notebookToScreen";
      const unfoldAt = Math.max(1, Math.min(num(p.screenAt, 2.1), c.length - 1.1));
      if (screenFirst) {
        scene.classList.add("yg-notebook-to-screen");
        if (p.sidebarLabels) scene.classList.add("yg-sidebar-labels");
        const topic = h("div", { class: "yg-week-topic", text: p.title || "This week" });
        append(scene, topic);
        c.tl.fromTo(topic, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.3 }, c.at(unfoldAt + 0.3));
        c.tl.fromTo(card, { rotationX: 0, opacity: 1, scale: 1, transformPerspective: 1200, transformOrigin: "50% 0%" },
          { rotationX: -82, opacity: 0, scale: 0.96, duration: 0.55, ease: "power2.inOut" }, c.at(unfoldAt));
      }
      visuals.forEach((v, i) => {
        const at = Math.max(0, num(v.at, 0.35));
        const until = i + 1 < visuals.length ? num(visuals[i + 1].at, c.length) : c.length - 0.25;
        const picture = h("img", { class: "yg-week-visual-image", src: v.image, alt: v.label || "Product screen" });
        const visual = h("div", { class: "yg-week-visual" + (v.portrait ? " yg-portrait" : "") },
          h("div", { class: "yg-week-visual-label" },
            v.brand && v.brand.image ? h("img", { class: "yg-week-brand-icon", src: v.brand.image, alt: v.brand.name || "" }) : null,
            h("span", { text: v.label || p.title })),
          h("div", { class: "yg-week-visual-frame" }, picture),
          h("div", { class: "yg-week-visual-url", text: v.url || "" }));
        append(scene, visual);
        if (screenFirst && p.sidebarLabels) {
          const name = v.shortLabel || String(v.label || p.title).replace(/ on GitHub$/, "").split(" · ")[0];
          const identity = h("div", { class: "yg-week-side-identity" },
            v.brand && v.brand.image ? h("img", { class: "yg-week-brand-icon", src: v.brand.image, alt: v.brand.name || "" }) : null,
            h("span", { text: name }));
          append(scene, identity);
          const identityAt = Math.max(at, unfoldAt + 0.4);
          c.tl.fromTo(identity, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.25 }, c.at(identityAt));
          c.tl.to(identity, { opacity: 0, duration: 0.15 }, c.at(Math.max(identityAt + 0.3, until - 0.18)));
          const heading = visual.querySelector(".yg-week-visual-label");
          if (at >= unfoldAt + 0.55) heading.style.opacity = "0";
          else c.tl.to(heading, { opacity: 0, duration: 0.25 }, c.at(unfoldAt));
        }
        const frame = visual.querySelector(".yg-week-visual-frame");
        const ratio = Math.max(0.2, num(v.aspect, v.portrait ? 0.75 : 16 / 9));
        const fitted = (maxWidth, maxHeight) => {
          const width = Math.min(maxWidth, maxHeight * ratio);
          return { width, height: width / ratio };
        };
        const introFrame = fitted(1090, 730);
        const expandedFrame = fitted(1505, 846);
        frame.style.width = introFrame.width + "px";
        frame.style.height = introFrame.height + "px";
        c.tl.fromTo(visual, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.3, ease: "power2.out" }, c.at(at));
        if (screenFirst) {
          const url = visual.querySelector(".yg-week-visual-url");
          if (at >= unfoldAt + 0.55) url.style.opacity = "0";
          else c.tl.fromTo(url, { opacity: 1 }, { opacity: 0, duration: 0.25 }, c.at(unfoldAt));
          // Later reference screens enter directly at the expanded size.
          if (at >= unfoldAt + 0.55) {
            visual.style.left = "375px";
            visual.style.width = "1505px";
            visual.style.top = "50px";
            visual.style.height = "auto";
            frame.style.width = expandedFrame.width + "px";
            frame.style.height = expandedFrame.height + "px";
          } else {
            c.tl.fromTo(visual, { left: 770, width: 1090, top: 50 },
              { left: 375, width: 1505, top: 50, duration: 0.65, ease: "power2.inOut" }, c.at(unfoldAt));
            c.tl.fromTo(frame, introFrame,
              Object.assign({}, expandedFrame, { duration: 0.65, ease: "power2.inOut" }), c.at(unfoldAt));
          }
        }
        // A real demo plays in the native screen track after the notebook reveal.
        // The matching first frame covers the intro, then clears for smooth native video.
        if (screenFirst && v.nativeVideo) {
          c.tl.to(picture, { opacity: 0, duration: 0.1, ease: "none" }, c.at(unfoldAt + 0.65));
        }
        c.tl.fromTo(picture, { scale: 1 }, { scale: 1.025, duration: Math.max(0.3, until - at), ease: "none" }, c.at(at));
        c.tl.to(visual, { opacity: 0, duration: 0.18, ease: "sine.inOut" }, c.at(Math.max(at + 0.3, until - 0.18)));
      });
      if (p.fullPage && Array.isArray(p.beats)) {
        p.beats.forEach((b, i) => {
          const at = Math.max(0.35, num(b.at, 0.35));
          const until = Math.min(c.length - 0.25, num(b.end, i + 1 < p.beats.length ? p.beats[i + 1].at : c.length - 0.25));
          const words = String(b.text || "").split(/\s+/).filter(Boolean).map(text => h("span", { text }));
          const line = h("div", { class: "yg-week-spoken" }, words);
          append(scene, line);
          c.tl.fromTo(line, { opacity: 0 }, { opacity: 1, duration: 0.12 }, c.at(at));
          c.tl.fromTo(words, { opacity: 0, y: 20, scale: 0.94 }, { opacity: 1, y: 0, scale: 1, stagger: 0.07, duration: 0.28, ease: "power2.out" }, c.at(at));
          c.tl.to(line, { opacity: 0, y: -6, duration: 0.18 }, c.at(Math.max(at + 0.35, until - 0.18)));
        });
      }
      c.tl.fromTo(c.host, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.35, ease: "power2.out" }, c.at(0));
      if (p.pageTurn) {
        const beat = p.pip ? 0.32 : 0;
        c.tl.fromTo(page, { rotationX: -86, opacity: 0.2, transformPerspective: 1200, transformOrigin: "50% 0%" },
          { rotationX: 0, opacity: 1, duration: 0.62, ease: "power2.out" }, c.at(beat));
        c.tl.fromTo(page, { boxShadow: "0 22px 22px rgba(37,34,25,0.24)" },
          { boxShadow: "0 0px 0px rgba(37,34,25,0)", duration: 0.62, ease: "power2.out" }, c.at(beat));
      }
      c.tl.to(c.host, { opacity: 0, duration: 0.25, ease: "sine.inOut" }, c.at(c.length - 0.25));
      return;
    }
    if (p.variant === "referenceCredit") {
      const image = p.image ? h("img", { class: "yg-reference-image", src: p.image, alt: p.title || "Video reference" }) : null;
      append(inner, h("div", { class: "yg-reference-page" + (p.pip ? " yg-with-speaker" : "") },
        h("div", { class: "yg-reference-kicker", text: p.kicker || "INSPIRED BY" }),
        h("div", { class: "yg-reference-author", text: p.author }), image,
        h("div", { class: "yg-reference-title", text: p.title }),
        h("div", { class: "yg-reference-source", text: p.source })));
      c.tl.fromTo(c.host, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: "sine.inOut" }, c.at(0));
      c.tl.to(c.host, { opacity: 0, duration: 0.3, ease: "sine.inOut" }, c.at(c.length - 0.3));
      return;
    }
    // Clearly marked stand-ins for product footage the owner will add later.
    if (p.variant === "demoPlaceholder") {
      append(inner, h("div", { class: "yg-demo-placeholder" },
        h("div", { class: "yg-demo-tag", text: "DEMO PLACEHOLDER" }),
        h("div", { class: "yg-demo-title", text: p.title }),
        h("div", { class: "yg-demo-detail", text: p.detail || "Replace with a screen recording" })));
      c.tl.fromTo(c.host, { opacity: 0 }, { opacity: 1, duration: 0.25, ease: "sine.inOut" }, c.at(0));
      c.tl.to(c.host, { opacity: 0, duration: 0.25, ease: "sine.inOut" }, c.at(c.length - 0.25));
      return;
    }
    const k = kicker(p.kicker);
    const words = String(p.title || "").split(/\s+/).filter(Boolean).map((w) => h("span", { class: "yg-tc-w", text: w }));
    const detail = h("span", { class: "yg-muted", text: p.detail });
    const badges = (p.badges || []).map((b) => h("span", { class: "yg-badge", text: b }));
    append(inner, h("div", { class: "yg-tc-panel yg-glass" }, k.node,
      h("div", { class: "yg-tc-title" }, words), h("div", { class: "yg-tc-sub" }, detail, badges)));
    const badgesAt = num(p.badgesAt, 5);
    c.enterColumn();
    c.grow(k.bar, 0.2);
    c.up(words, 0.3, 0.06);
    c.up(detail, Math.max(0.6, badgesAt - 0.4));
    if (badges.length) c.pop(badges, badgesAt, 0.15);
    c.exitColumn();
  };

  KINDS.phoneScreens = function (inner, p, c) {
    const screens = (p.screens || []).map((s) => ({ at: num(s.at, 0), img: h("img", { src: s.image, alt: "" }) }));
    const phone = h("div", { class: "yg-phone yg-ps-phone" }, h("div", { class: "yg-screen" }, screens.map((s) => s.img)));
    const k = kicker(p.kicker);
    const label = h("div", { class: "yg-ps-label yg-glass" }, k.node,
      h("div", { class: "yg-ps-name", text: p.title }), h("div", { class: "yg-ps-d yg-muted", text: p.detail }));
    append(inner, [phone, label]);
    const tl = c.tl;
    tl.fromTo(c.host, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: "power2.out" }, c.at(0));
    tl.fromTo(phone, { y: 120, rotation: 5, opacity: 0 }, { y: 0, rotation: 0, opacity: 1, duration: 0.8, ease: "power3.out" }, c.at(0));
    tl.fromTo(label, { x: 40, opacity: 0 }, { x: 0, opacity: 1, duration: 0.6, ease: "power3.out" }, c.at(0.4));
    c.grow(k.bar, 0.7);
    if (screens.length) {
      const firstHold = screens.length > 1 ? Math.max(0.5, screens[1].at) : Math.max(0.5, c.length - 0.4);
      tl.fromTo(screens[0].img, { scale: 1 }, { scale: 1.05, duration: firstHold, ease: "none" }, c.at(0));
    }
    screens.slice(1).forEach((s) => {
      tl.fromTo(s.img, { opacity: 0, x: 40 }, { opacity: 1, x: 0, duration: 0.5, ease: "power2.out" }, c.at(s.at));
    });
    if (c.length > 5.4) tl.to(phone, { y: -12, duration: c.length - 4.4 - 0.5, ease: "sine.inOut" }, c.at(4.4));
    c.exitColumn();
  };

  /** Waypoints [{name, lat, lon, label?}] as an SVG path, north up, fitted in w×h. */
  function mapPath(points, w, h, pad) {
    const lat0 = points.reduce((a, q) => a + q.lat, 0) / points.length;
    const k = Math.cos(lat0 * Math.PI / 180);
    const xs = points.map((q) => q.lon * k), ys = points.map((q) => -q.lat);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const scale = Math.min((w - 2 * pad) / Math.max(1e-6, maxX - minX), (h - 2 * pad) / Math.max(1e-6, maxY - minY));
    const offX = (w - (maxX - minX) * scale) / 2, offY = (h - (maxY - minY) * scale) / 2;
    const at = points.map((q, i) => ({ x: offX + (xs[i] - minX) * scale, y: offY + (ys[i] - minY) * scale, q }));
    const grid = [];
    for (let lat = Math.ceil(Math.min(...points.map((q) => q.lat))); lat <= Math.max(...points.map((q) => q.lat)); lat++) {
      grid.push(offY + (-lat - minY) * scale);
    }
    return { at, d: at.map((p, i) => (i ? "L" : "M") + p.x.toFixed(1) + " " + p.y.toFixed(1)).join(" "), grid, scale };
  }

  KINDS.route = function (inner, p, c) {
    if (Array.isArray(p.waypoints) && p.waypoints.length >= 2) return routeMap(inner, p, c);
    const k = kicker(p.kicker);
    const title = h("div", { class: "yg-rt-title", text: (p.from || "") + " → " + (p.to || "") });
    const d = "M470 38 C 390 38, 350 112, 268 116 S 120 150, 66 166";
    const path = h("path", { d, stroke: "var(--yg-accent)", "stroke-width": 6, fill: "none", "stroke-linecap": "round" });
    const bike = h("circle", { cx: 470, cy: 38, r: 15, fill: "var(--yg-accent)", stroke: "#0d0f13", "stroke-width": 5 });
    const toLabel = h("text", { x: 66, y: 122, fill: "#f4f5f7", "font-family": "Inter", "font-weight": 700, "font-size": 22, "text-anchor": "middle", text: p.to });
    const svg = h("svg", { class: "yg-rt-svg", viewBox: "0 0 536 200" },
      h("path", { d, stroke: "rgba(255,255,255,0.12)", "stroke-width": 6, fill: "none", "stroke-linecap": "round", "stroke-dasharray": "2 12" }),
      path,
      h("circle", { cx: 470, cy: 38, r: 10, fill: "#0d0f13", stroke: "#f4f5f7", "stroke-width": 4 }),
      h("circle", { cx: 66, cy: 166, r: 10, fill: "var(--yg-accent)" }),
      bike,
      h("text", { x: 470, y: 84, fill: "#f4f5f7", "font-family": "Inter", "font-weight": 700, "font-size": 22, "text-anchor": "middle", text: p.from }),
      toLabel);
    append(inner, h("div", { class: "yg-rt-panel yg-glass" }, k.node, title, svg));
    const drawAt = num(p.drawAt, 1.8);
    c.enterColumn();
    c.grow(k.bar, 0.2);
    c.up(title, 0.4);
    c.draw(path, drawAt, 2.6);
    c.along(bike, path, drawAt, 2.6);
    c.pop(toLabel, drawAt + 2.0);
    if (p.question) {
      const chips = (p.chips || []).map((chip) => ({ at: num(chip.at, 0), node: h("span", { class: "yg-chip" }, h("span", { class: "yg-x", text: "✕" }), h("span", { text: chip.text })) }));
      const risks = h("div", { class: "yg-rt-risks yg-glass" }, h("div", { class: "yg-rt-q", text: p.question }),
        h("div", { class: "yg-rt-chips" }, chips.map((x) => x.node)));
      append(inner, risks);
      c.up(risks, num(p.questionAt, drawAt + 3));
      chips.forEach((x) => c.pop(x.node, x.at));
    }
    c.exitColumn();
  };

  /** The route card with a real path: waypoints by latitude and longitude, drawn north up. */
  function routeMap(inner, p, c) {
    const points = p.waypoints.filter((q) => isFinite(q.lat) && isFinite(q.lon));
    const W = 536, H = 330;
    const map = mapPath(points, W, H, 34);
    const k = kicker(p.kicker);
    const first = points[0].name || p.from || "", last = points[points.length - 1].name || p.to || "";
    const title = h("div", { class: "yg-rt-title", text: (p.from || first) + " → " + (p.to || last) });
    const path = h("path", { d: map.d, stroke: "var(--yg-accent)", "stroke-width": 6, fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round" });
    const svg = h("svg", { class: "yg-rt-svg yg-map", viewBox: "0 0 " + W + " " + H },
      map.grid.map((y) => h("line", { x1: 0, x2: W, y1: y.toFixed(1), y2: y.toFixed(1), stroke: "rgba(255,255,255,0.06)", "stroke-width": 1 })),
      h("path", { d: map.d, stroke: "rgba(255,255,255,0.14)", "stroke-width": 6, fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round", "stroke-dasharray": "2 12" }),
      path);
    const labels = [];
    map.at.forEach((m, i) => {
      const end = i === 0 || i === map.at.length - 1;
      append(svg, h("circle", { cx: m.x.toFixed(1), cy: m.y.toFixed(1), r: end ? 9 : 5,
        fill: i === map.at.length - 1 ? "var(--yg-accent)" : (end ? "#0d0f13" : "rgba(255,255,255,0.75)"),
        stroke: end ? "#f4f5f7" : "none", "stroke-width": end ? 4 : 0 }));
      if (end || m.q.label) {
        const right = m.x < W * 0.55;
        const gap = end ? 22 : 14;
        // The start label sits above its dot, clear of the path leaving it.
        const above = i === 0;
        const label = h("text", { x: (above ? m.x + 10 : m.x + (right ? gap : -gap)).toFixed(1),
          y: (above ? m.y - 18 : m.y + 7).toFixed(1), fill: "#f4f5f7",
          "font-family": "Inter", "font-weight": end ? 700 : 400, "font-size": end ? 22 : 18,
          "text-anchor": above ? "end" : (right ? "start" : "end"), text: m.q.name });
        append(svg, label);
        labels.push({ node: label, index: i });
      }
    });
    const bike = h("circle", { cx: map.at[0].x.toFixed(1), cy: map.at[0].y.toFixed(1), r: 13, fill: "var(--yg-accent)", stroke: "#0d0f13", "stroke-width": 5 });
    append(svg, bike);
    const km = p.distance ? h("div", { class: "yg-rt-km" }, h("span", { class: "yg-accent", text: p.distance }),
      p.roads ? h("span", { class: "yg-muted", text: p.roads }) : null) : null;
    append(inner, h("div", { class: "yg-rt-panel yg-glass" }, k.node, title, svg, km));
    const drawAt = num(p.drawAt, 1.8), drawFor = num(p.drawFor, 3.2);
    c.enterColumn();
    c.up(title, 0.4);
    c.draw(path, drawAt, drawFor);
    c.along(bike, path, drawAt, drawFor);
    labels.forEach((l) => c.pop(l.node, drawAt + drawFor * (l.index / Math.max(1, map.at.length - 1))));
    if (km) c.up(km, drawAt + drawFor);
    if (p.question) {
      const chips = (p.chips || []).map((chip) => ({ at: num(chip.at, 0), node: h("span", { class: "yg-chip" }, h("span", { class: "yg-x", text: "✕" }), h("span", { text: chip.text })) }));
      const risks = h("div", { class: "yg-rt-risks yg-glass", style: "top:" + (km ? 560 : 530) + "px;" }, h("div", { class: "yg-rt-q", text: p.question }),
        h("div", { class: "yg-rt-chips" }, chips.map((x) => x.node)));
      append(inner, risks);
      c.up(risks, num(p.questionAt, drawAt + drawFor + 1));
      chips.forEach((x) => c.pop(x.node, x.at));
    }
    c.exitColumn();
  }

  // A real browser bar (owner, 21 Oct 2026): macOS window lights, a round address field,
  // a mouse pointer that turns into a text cursor and clicks, the address typed letter by
  // letter, and with `image` a window under the bar where that page loads. The times are
  // shared with `soundCues`, so a change to the motion also moves its sounds.
  const LINK_MOTION = { click: 1.05, typeAt: 1.3, letter: 0.09, open: 0.2 };
  function linkTyping(p) {
    const typeAt = Math.max(LINK_MOTION.typeAt, num(p.typeAt, LINK_MOTION.typeAt));
    const letters = Array.from(String(p.url || "")).length;
    return { typeAt, letters, typed: typeAt + letters * LINK_MOTION.letter };
  }
  KINDS.link = function (inner, p, c) {
    const k = p.kicker ? kicker(p.kicker, true) : null;
    // The label is an action the viewer must read on a phone, so it is larger than a card kicker.
    if (k) k.node.classList.add("yg-ln-label");
    const top = k ? 84 : 0;
    const url = String(p.url || "");
    const slash = url.indexOf("/");
    const chars = Array.from(url).map((ch, i) => h("span", { class: slash >= 0 && i >= slash ? "yg-ln-path" : null, text: ch }));
    const caret = h("span", { class: "yg-ln-caret" });
    const lights = h("div", { class: "yg-ln-lights" }, h("i"), h("i"), h("i"));
    const field = h("div", { class: "yg-ln-field" }, h("div", { class: "yg-ln-url" }, chars), caret);
    const bar = h("div", { class: "yg-ln-bar yg-glass", style: "top:" + top + "px;" }, lights, field);
    const arrow = h("svg", { class: "yg-ln-ptr", viewBox: "0 0 34 34", width: 34, height: 34 },
      h("path", { d: "M4 3L4 27L10 21.2L14.4 31L18.6 29.2L14.3 19.6L22.6 19.6Z", fill: "#fff", stroke: "#000", "stroke-width": 1.6, "stroke-linejoin": "round" }));
    const ibeam = h("svg", { class: "yg-ln-ptr", viewBox: "0 0 34 34", width: 34, height: 34 },
      h("path", { d: "M12 5H22M17 5V29M12 29H22", fill: "none", stroke: "#000", "stroke-width": 4.2, "stroke-linecap": "round" }),
      h("path", { d: "M12 5H22M17 5V29M12 29H22", fill: "none", stroke: "#fff", "stroke-width": 1.8, "stroke-linecap": "round" }));
    const ring = h("div", { class: "yg-ln-ring" });
    const load = p.image ? h("div", { class: "yg-ln-load" }) : null;
    const shot = p.image ? h("img", { src: p.image, alt: "" }) : null;
    const win = p.image ? h("div", { class: "yg-ln-win", style: "top:" + (top + 106) + "px;" }, load,
      h("div", { class: "yg-ln-skel" }, h("i"), h("i"), h("i")), shot) : null;
    append(inner, [k ? k.node : null, bar, win, ring, arrow, ibeam].filter(Boolean));
    const tl = c.tl;
    c.enterColumn();
    c.up(bar, 0.2);
    // The pointer glides in to the start of the address, from the lower right. Every state
    // is set at 0 and changed with `to`, so seeking back and forth shows the same frame.
    const fx = 137, fy = top + 44;
    const { typeAt, typed } = linkTyping(p);
    tl.set(arrow, { opacity: 0, x: fx + 330, y: fy + 170 }, c.at(0));
    tl.set(ibeam, { opacity: 0, x: fx - 2, y: fy - 17, scale: 1, transformOrigin: "17px 17px" }, c.at(0));
    tl.set(ring, { opacity: 0, scale: 0.4, left: fx + 15, top: fy }, c.at(0));
    tl.set(caret, { opacity: 0 }, c.at(0));
    tl.to(arrow, { opacity: 1, x: fx + 12, y: fy - 4, duration: 0.5, ease: "power2.out" }, c.at(0.45));
    tl.set(arrow, { opacity: 0 }, c.at(0.95));
    tl.set(ibeam, { opacity: 1 }, c.at(0.95));
    tl.to(ibeam, { scale: 0.86, duration: 0.08, yoyo: true, repeat: 1, ease: "power1.out" }, c.at(LINK_MOTION.click));
    tl.set(ring, { opacity: 0.9 }, c.at(LINK_MOTION.click));
    tl.to(ring, { opacity: 0, scale: 1.25, duration: 0.42, ease: "power2.out" }, c.at(LINK_MOTION.click));
    tl.set(caret, { opacity: 1 }, c.at(1.15));
    if (chars.length) tl.fromTo(chars, { opacity: 0 }, { opacity: 1, duration: 0.01, stagger: LINK_MOTION.letter }, c.at(typeAt));
    tl.set(ibeam, { opacity: 0 }, c.at(typeAt));
    if (win) {
      // Enter: the field lights up for a moment, the window drops in, a loading line runs, the page appears.
      tl.set(win, { opacity: 0, y: -10, scale: 0.97 }, c.at(0));
      tl.set(load, { width: "0%", opacity: 1 }, c.at(0));
      tl.set(shot, { opacity: 0 }, c.at(0));
      tl.to(field, { backgroundColor: "rgba(255,255,255,0.16)", duration: 0.08 }, c.at(typed + 0.15));
      tl.to(field, { backgroundColor: "rgba(255,255,255,0.07)", duration: 0.25 }, c.at(typed + 0.23));
      tl.to(win, { opacity: 1, y: 0, scale: 1, duration: 0.32, ease: "power3.out" }, c.at(typed + LINK_MOTION.open));
      tl.to(load, { width: "100%", duration: 0.7, ease: "power1.inOut" }, c.at(typed + 0.25));
      tl.to(load, { opacity: 0, duration: 0.2 }, c.at(typed + 0.95));
      tl.to(shot, { opacity: 1, duration: 0.32 }, c.at(typed + 0.95));
    }
    const blinks = Math.min(14, Math.max(0, Math.floor((c.length - typed - 0.6) / 0.48)));
    if (blinks) tl.to(caret, { opacity: 0, duration: 0.01, repeat: blinks, yoyo: true, repeatDelay: 0.47 }, c.at(typed + 0.3));
    c.exitColumn();
  };

  KINDS.endCard = function (inner, p, c) {
    const k = kicker(p.kicker);
    const title = h("div", { class: "yg-ec-title", text: p.title });
    const detail = h("div", { class: "yg-ec-d yg-muted", text: p.detail });
    // A filled bell with a clapper, and two ring arcs that show while it rings.
    const bellBody = h("path", { fill: "#fff", d: "M23 4.5c1.4 0 2.5 1.1 2.5 2.5v1.3c5.3 1.1 9 5.8 9 11.2v8.2l3.3 3.9c.7.8.1 2-1 2H9.2c-1.1 0-1.7-1.2-1-2l3.3-3.9v-8.2c0-5.4 3.7-10.1 9-11.2V7c0-1.4 1.1-2.5 2.5-2.5z" });
    const clapper = h("path", { fill: "#fff", d: "M18.6 37.6h8.8a4.4 4.4 0 0 1-8.8 0z" });
    const ringLeft = h("path", { d: "M6.5 12.5a16 16 0 0 0-3 9.5", stroke: "#fff", "stroke-width": 3, "stroke-linecap": "round", fill: "none" });
    const ringRight = h("path", { d: "M39.5 12.5a16 16 0 0 1 3 9.5", stroke: "#fff", "stroke-width": 3, "stroke-linecap": "round", fill: "none" });
    const bellShape = h("g", {}, bellBody, clapper);
    const bell = h("span", { class: "yg-ec-bell" }, h("svg", { viewBox: "0 0 46 46" }, ringLeft, ringRight, bellShape));
    const button = p.button ? h("div", { class: "yg-ec-btn" }, bell, h("span", { text: p.button })) : null;
    append(inner, h("div", { class: "yg-ec-panel yg-glass" }, k.node, title, detail, button));
    c.enterColumn();
    c.up([title, detail], 0.3, 0.12);
    if (button) {
      c.pop(button, 1.2);
      const ringAt = 2.2;
      c.tl.fromTo(bellShape, { rotation: 0 }, { rotation: 16, svgOrigin: "23 6", duration: 0.11, yoyo: true, repeat: 7, ease: "sine.inOut" }, c.at(ringAt));
      c.tl.fromTo([ringLeft, ringRight], { opacity: 0, scale: 0.6, svgOrigin: "23 22" }, { opacity: 1, scale: 1, svgOrigin: "23 22", duration: 0.25, ease: "power2.out" }, c.at(ringAt));
      c.tl.to([ringLeft, ringRight], { opacity: 0, duration: 0.3, ease: "power2.in" }, c.at(ringAt + 0.9));
    }
    c.exitColumn();
  };

  /**
   * The end screen: a frame round the speaker, who moves into it natively (in the app) or
   * as #bg-video (full mode), and empty boxes exactly where YouTube's end screen elements
   * sit, so nothing covers them. In the app's preview each box says what goes in it
   * (`guides`, written by the app from the publish details); exports draw the boxes only,
   * because YouTube's elements cover them.
   */
  const END_MARGIN = 10;
  KINDS.endScreen = function (inner, p, c) {
    const layout = endLayout(p);
    const px = (r, pad) => "left:" + (r.x - pad) + "px;top:" + (r.y - pad) + "px;width:" + (r.w + 2 * pad) + "px;height:" + (r.h + 2 * pad) + "px;";
    const frame = h("div", { class: "yg-es-frame", style: px({ x: STAGE.left, y: STAGE.top, w: STAGE.width, h: STAGE.height }, 0) });
    const guides = c.mode === "preview" && p.guides ? p.guides : null;
    const box = (r, round, label) => h("div", { class: "yg-es-box" + (round ? " yg-es-round" : ""), style: px(r, END_MARGIN) },
      guides ? h("div", { class: "yg-es-guide" }, h("span", { text: label }), h("span", { class: "yg-es-note", text: "YouTube places it" })) : null);
    const circle = box(layout.circle, true, guides && guides.circle ? guides.circle : "Subscribe");
    const cards = layout.cards.map((r, i) => box(r, false, guides && guides.cards && guides.cards[i] ? guides.cards[i] : "Video " + (i + 1)));
    const k = kicker(p.kicker);
    const title = h("div", { class: "yg-es-title", text: p.title });
    const text = h("div", { class: "yg-es-text " + layout.side, style: px(layout.text, 0) }, p.kicker ? k.node : null, p.title ? title : null);
    append(inner, [frame, circle, cards, text]);
    const tl = c.tl;
    tl.fromTo(c.host, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: "power2.out" }, c.at(0));
    // The frame follows the picture's move: the same curve and length as the native move.
    tl.fromTo(frame, { left: 0, top: 0, width: 1920, height: 1080, opacity: 0 },
      { left: layout.frame.x, top: layout.frame.y, width: layout.frame.w, height: layout.frame.h, opacity: 1, duration: PANEL_SLIDE, ease: smooth }, c.at(0));
    c.pop([circle].concat(cards), PANEL_SLIDE + 0.1, 0.12);
    c.up([k.node, title], PANEL_SLIDE + 0.35, 0.12);
  };

  /**
   * Covers fill the whole picture with their own background: near black (solid), the
   * picture darkened (dim), or overlay: the picture stays, a dark gradient rises from the
   * bottom, and the words sit in the lower third (owner, 21 Oct 2026: a black screen
   * breaks a talking video). In a Short they fill its 1080×1920 canvas.
   */
  function coverBackground(inner, p) {
    const bg = p.background === "dim" || p.background === "overlay" ? p.background : "solid";
    const node = h("div", { class: "yg-cv-bg " + bg });
    append(inner, node);
    return { bg, node };
  }

  /** A kinetic text's words: `words` [{text, at}], or `text` spread evenly near the start. */
  function kineticWords(p, length) {
    if (Array.isArray(p.words) && p.words.length) {
      return p.words.map((w) => ({ text: String((w && w.text) || ""), at: Math.max(0, num(w && w.at, 0)) }))
        .filter((w) => w.text.trim());
    }
    const parts = String(p.text || "").split(/\s+/).filter(Boolean);
    const span = Math.min(Math.max(0.3 * parts.length, 0.6), Math.max(0.3, length * 0.6));
    return parts.map((text, i) => ({ text, at: parts.length > 1 ? (span * i) / (parts.length - 1) : 0 }));
  }

  /**
   * Kinetic text: big words, each shown on the time it is spoken (`at`, seconds after the
   * start), over a cover. `layout` line (one centred line that wraps) or stack (one word
   * on each line). Words between asterisks take the accent colour. Fewer words, bigger type.
   */
  KINDS.kineticText = function (inner, p, c) {
    const cover = coverBackground(inner, p);
    const low = cover.bg === "overlay";
    const stack = p.layout === "stack";
    const words = kineticWords(p, c.length);
    const n = words.length;
    const size = stack ? 170 : n <= 4 ? 150 : n <= 8 ? 128 : n <= 14 ? 108 : 92;
    const box = h("div", { class: "yg-kt" + (stack ? " yg-kt-stack" : "") + (c.short ? " yg-kt-short" : "") + (low ? " yg-kt-low" : ""),
      style: "font-size:" + Math.round(size * (c.short ? 0.85 : 1)) + "px;" });
    const spans = words.map((w) => {
      const node = h("span", { class: "yg-kt-w" });
      accented(node, w.text);
      append(box, node);
      // The last word lands before the words start to go out (0.5 s before the end).
      return { node, at: Math.min(w.at, Math.max(0, c.length - 0.8)) };
    });
    append(inner, box);
    const tl = c.tl;
    c.enterCover(cover.node);
    // Each word rises out of a soft blur on the time it is said.
    spans.forEach((s) => tl.fromTo(s.node, { opacity: 0, y: 36, filter: "blur(12px)" },
      { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.55, ease: "expo.out" }, c.at(s.at)));
    c.exitCover(cover.node, spans.map((s) => s.node));
  };

  /**
   * A section card: the section's title (and a kicker) over a seek bar split at every
   * section card (`marks`), its fill moving up to where this one starts (`progress`). The
   * app writes both, from 0 to 1, so they follow the edit.
   */
  // lowWidth: an overlay card's bar ends before the speaker's bubble in the lower right corner.
  const SECTION_BAR = { width: 1400, lowWidth: 1200, shortWidth: 860, gap: 10 };
  KINDS.sectionCard = function (inner, p, c) {
    if(p.variant === "mosaicBreak") {
      const bg=h("div",{"aria-hidden":"true",style:"position:absolute;inset:-4px;background:#101412;overflow:hidden;"});append(inner,bg);
      const vocab=String(p.vocabulary||"DESIGN BUILD SHIP LEARN PRODUCT MOBILE FINTECH CODE").split(/\s+/);
      for(let row=0;row<25;row++){
        const line=h("div",{text:Array.from({length:22},(_,i)=>vocab[(i+row*3)%vocab.length]).join("  "),style:"position:absolute;left:"+(-80-(row%3)*85)+"px;top:"+(row*47-25)+"px;color:#334139;font:24px Menlo,monospace;white-space:nowrap;"});append(bg,line);
      }
      const title=h("div",{style:"position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:7px;"});append(inner,title);
      String(p.title||"Back to it").split(/\s+/).forEach((word,index)=>{
        const tile=h("span",{text:word,style:"display:block;padding:18px 22px;background:"+(index%2?"#d7ef63":"#f2eddf")+";color:#101412;font:500 100px/1.1 Menlo,monospace;white-space:nowrap;"});append(title,tile);
        c.tl.fromTo(tile,{opacity:0,scaleX:.05},{opacity:1,scaleX:1,duration:.12,ease:"steps(3)"},c.at(.03+index*.035));
      });
      c.tl.fromTo(c.host,{opacity:0},{opacity:1,duration:.04},c.at(0));
      c.tl.to(c.host,{opacity:0,duration:.12},c.at(c.length-.12));return;
    }

    if (p.variant === "wordMosaicIntro" || p.variant === "wordMosaicOutro") {
      const outro=p.variant === "wordMosaicOutro";
      c.tl.fromTo(c.host,{opacity:outro?1:0},{opacity:1,duration:.01},c.at(0));
      // The opaque backing belongs to the frame, not the moving camera world.
      // Overscan the edges so subpixel preview scaling cannot expose the footage.
      const frameBacking=h("div",{style:"position:absolute;inset:-4px;background:#101412;"});append(inner,frameBacking);
      if(!outro)c.tl.fromTo(frameBacking,{opacity:0},{opacity:1,duration:.06},c.at(2.02));
      const world=h("div",{style:"position:absolute;inset:0;overflow:visible;transform-origin:960px 540px;"});append(inner,world);
      const ground=h("div",{style:"position:absolute;inset:-500px;background:#101412;"});append(world,ground);
      if(!outro)c.tl.fromTo(ground,{opacity:0},{opacity:1,duration:.06},c.at(2.02));
      const vocabulary=["DESIGN","FINTECH","SAAS","BUILD","SHIP","YAMDRIVE","PRODUCT","REACT NATIVE","AI","PORTFOLIO","CODE","LEARN","MOBILE","SYSTEMS","HYPERFRAMES","CREATE","APP STORE","INDIASTOCKX","TEAM","BACKEND"];
      const subjects=[{row:5,x:430,text:"YAMDRIVE",color:"#d7ef63"},{row:7,x:1450,text:"APP STORE",color:"#b2d4f0"},{row:14,x:650,text:"PORTFOLIO",color:"#eba27f"},{row:18,x:1250,text:"HYPERFRAMES",color:"#b9a4f0"}];
      const titles=[{row:9,x:900,text:"WEEK",color:"#f2eddf"},{row:10,x:1030,text:"3",color:"#d7ef63"},{row:11,x:930,text:"UPDATE",color:"#f2eddf"}];
      const farewells=[{row:14,x:1500,text:"SEE",color:"#f2eddf"},{row:15,x:1660,text:"YOU",color:"#d7ef63"},{row:16,x:1530,text:"NEXT",color:"#f2eddf"},{row:17,x:1690,text:"WEEK",color:"#d7ef63"}];
      const measure=document.createElement("canvas").getContext("2d");measure.font="24px Menlo,monospace";
      for(let row=-6;row<33;row++){
        const pending=[...subjects,...titles,...farewells].filter(v=>v.row===row).sort((a,b)=>a.x-b.x);
        let x=-500-(((row*73)%173+173)%173),col=0;
        while(x<3000){
          const key=pending.length&&x>=pending[0].x?pending.shift():null;
          const title=key&&titles.includes(key),bye=key&&farewells.includes(key);
          const text=key?key.text:vocabulary[((row*13+col*7+row*col)%20+20)%20];
          const width=Math.ceil(measure.measureText(text).width)+14,y=row*50-12;
          // Rows pack by actual word width; staggered starts prevent column alignment.
          const cell=h("div",{style:"position:absolute;left:"+x+"px;top:"+y+"px;width:"+width+"px;height:46px;overflow:hidden;background:#101412;"});
          const glyph=h("span",{text:text,style:"display:block;width:max-content;box-sizing:border-box;padding:8px 7px;border:0;outline:0;background:#101412;color:#68736b;font:24px/30px Menlo,monospace;white-space:nowrap;"});append(cell,glyph);append(world,cell);
          if(key)key.bounds={x:x,y:y,w:width,h:46};
          const seed=(((row*43+col*97)%271+271)%271)/271;
          if(!outro)c.tl.fromTo(cell,{opacity:0,scaleX:.08},{opacity:1,scaleX:1,duration:.12,ease:"steps(3)"},c.at(1.22+seed*.72));
          if(key){
            const at=outro?(bye?1.18+farewells.indexOf(key)*.05:0):(title?2.08+titles.indexOf(key)*.1:bye?2.42:2.08+subjects.indexOf(key)*.1);
            c.tl.to(glyph,{backgroundColor:key.color,color:"#101412",duration:.12},c.at(at));
          }
          x+=width+7;col++;
        }
      }
      function frameWords(words,maxScale){
        const boxes=words.map(v=>v.bounds),left=Math.min(...boxes.map(v=>v.x)),right=Math.max(...boxes.map(v=>v.x+v.w)),top=Math.min(...boxes.map(v=>v.y)),bottom=Math.max(...boxes.map(v=>v.y+v.h));
        const scale=Math.min(maxScale,1500/(right-left+110),780/(bottom-top+70));
        return {scale:scale,x:(960-(left+right)/2)*scale,y:(540-(top+bottom)/2)*scale};
      }
      const titleCamera=frameWords(titles,3.7),outroCamera=frameWords(farewells,3.1);
      if(!outro){
        c.tl.fromTo(world,{scale:1,x:0,y:0},{scale:1.13,duration:.48,ease:"power2.inOut"},c.at(2.63));
        c.tl.to(world,{...titleCamera,duration:.9,ease:"power3.inOut"},c.at(3.18));
      }else{
        c.tl.fromTo(world,titleCamera,{scale:1,x:0,y:0,duration:.88,ease:"power3.inOut"},c.at(.16));
        c.tl.to(world,{...outroCamera,duration:1.08,ease:"power3.inOut"},c.at(1.38));
      }
      if(outro&&p.image){
        // Pre-blurred last footage frame carries across the cut as the mosaic resolves.
        const bridge=h("img",{src:p.image,style:"position:absolute;inset:0;width:1920px;height:1080px;object-fit:cover;"});append(inner,bridge);
        c.tl.fromTo(bridge,{opacity:1},{opacity:0,duration:.34,ease:"power1.inOut"},c.at(0));
        c.tl.fromTo(world,{filter:"blur(16px)"},{filter:"blur(0px)",duration:.34,ease:"power2.out"},c.at(0));
      }
      // Hold full-frame coverage through the cut; do not fade back to source footage.
      return;
    }
    if (p.variant === "mosaicBookend") {
      const plate = h("div", { class: "yg-mosaic-bookend" });
      const brand = h("div", { class: "yg-mb-brand", text: "Yamparala Rahul" });
      const issue = h("div", { class: "yg-mb-issue", text: p.kicker || "Weekly updates" });
      const title = h("div", { class: "yg-mb-title", style: "font-size:" + num(p.fontSize, 128) + "px;" });
      const detail = h("div", { class: "yg-mb-detail", text: p.detail || "Build. Learn. Ship." });
      append(plate, [brand, issue, title, detail]); append(inner, plate);
      const words = String(p.title || "Weekly updates").split(/\s+/);
      words.forEach((word, index) => {
        const chip = h("div", { class: "yg-mb-word" + (index % 2 ? " yg-mb-word-dark" : "") });
        const text = h("span", { class: "yg-mb-glyph", text: word });
        for (let k = 0; k < 16; k++) {
          const tile = h("i", { class: "yg-mb-tile", style: "left:" + (k % 8 * 12.5) + "%;top:" + (Math.floor(k / 8) * 50) + "%;" });
          append(chip, tile);
          c.tl.fromTo(tile, { opacity: 0, scaleX: 0 }, { opacity: 1, scaleX: 1, duration: .11, ease: "steps(3)" }, c.at(.08 + index * .09 + (k * 7 % 16) * .013));
        }
        append(chip, text); append(title, chip);
        c.tl.fromTo(text, { opacity: 0 }, { opacity: 1, duration: .08, ease: "none" }, c.at(.28 + index * .09));
      });
      c.tl.fromTo(c.host, { opacity: 0 }, { opacity: 1, duration: .01 }, c.at(0));
      c.tl.fromTo([brand, issue], { opacity: 0 }, { opacity: 1, duration: .16 }, c.at(.06));
      c.tl.fromTo(detail, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: .2, ease: "power1.out" }, c.at(.5));
      c.tl.to(c.host, { opacity: 0, duration: .16, ease: "power1.in" }, c.at(c.length - .16));
      return;
    }
    const cover = coverBackground(inner, p);
    const low = cover.bg === "overlay";
    const width = c.short ? SECTION_BAR.shortWidth : low ? SECTION_BAR.lowWidth : SECTION_BAR.width;
    const seek = sectionBar(p, width);
    const k = p.kicker ? h("div", { class: "yg-sc-kicker", text: p.kicker }) : null;
    const title = h("div", { class: "yg-sc-title", text: p.title });
    append(inner, h("div", { class: "yg-sc" + (c.short ? " yg-sc-short" : "") + (low ? " yg-sc-low" : "") }, k, title, seek.bar));
    const tl = c.tl;
    c.enterCover(cover.node);
    c.up([k, title].filter(Boolean), 0.1, 0.08);
    // The bar is in place before its fill moves at 0.45 s.
    tl.fromTo(seek.bar, { opacity: 0, y: 16, filter: "blur(6px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.45, ease: "power3.out" }, c.at(0.12));
    seek.move(c, 0.45);
    c.exitCover(cover.node, [k, title, seek.bar].filter(Boolean));
  };

  /** A section card's seek bar, `width` px wide: its segments, the fill and the knob, and
   * `move` to run the fill up to where this card starts. */
  function sectionBar(p, width) {
    const gap = SECTION_BAR.gap;
    const progress = Math.max(0, Math.min(1, num(p.progress, 0)));
    const marks = (Array.isArray(p.marks) ? p.marks : []).map((m) => Math.max(0, Math.min(1, num(m, 0))))
      .filter((m) => m > 0.001 && m < 0.999).sort((a, b) => a - b)
      .filter((m, i, list) => i === 0 || m - list[i - 1] > 0.002);
    const edges = [0].concat(marks, [1]);
    const last = edges.length - 2;
    const segments = (cls) => edges.slice(0, -1).map((edge, i) => {
      const left = edge * width + (i > 0 ? gap / 2 : 0);
      const right = edges[i + 1] * width - (i < last ? gap / 2 : 0);
      return h("div", { class: cls, style: "left:" + left.toFixed(1) + "px;width:" + Math.max(2, right - left).toFixed(1) + "px;" });
    });
    const before = marks.filter((m) => m < progress - 0.001);
    const from = before.length ? before[before.length - 1] : 0;
    const fill = h("div", { class: "yg-sc-fill" }, h("div", { class: "yg-sc-fill-in", style: "width:" + width + "px;" }, segments("yg-sc-seg yg-sc-on")));
    const knob = h("div", { class: "yg-sc-knob" });
    const bar = h("div", { class: "yg-sc-track", style: "width:" + width + "px;" }, segments("yg-sc-seg"), fill, knob);
    return {
      bar,
      move(c, rel) {
        const move = Math.min(0.9, Math.max(0.3, c.length - 1));
        c.tl.fromTo(fill, { width: from * width }, { width: progress * width, duration: move, ease: "power2.inOut" }, c.at(rel));
        c.tl.fromTo(knob, { left: from * width }, { left: progress * width, duration: move, ease: "power2.inOut" }, c.at(rel));
      },
    };
  }

  /**
   * Where a logo badge goes: `spot` {x, y, alignX, alignY, compact, vertical, widths}, the
   * point its alignX and alignY edges (start, middle or end) go to. The app works it out
   * from where the layout puts the speaker (LogoSpot in Sources/Logos.swift). Without one:
   * the top right.
   */
  const EDGE_SHIFT = { start: 0, middle: -50, end: -100 };
  function logoSpot(p, short) {
    const s = (p && p.spot) || {};
    const edge = (value, fallback) => (EDGE_SHIFT[value] !== undefined ? value : fallback);
    const widths = Array.isArray(s.widths) ? s.widths : [];
    if (typeof s.x === "number" && isFinite(s.x) && typeof s.y === "number" && isFinite(s.y)) {
      return { x: s.x, y: s.y, alignX: edge(s.alignX, "start"), alignY: edge(s.alignY, "start"), compact: !!s.compact, vertical: !!s.vertical, widths };
    }
    return short ? { x: 888, y: 240, alignX: "end", alignY: "start", compact: true, widths }
      : { x: 1824, y: 54, alignX: "end", alignY: "start", compact: false, widths };
  }

  /**
   * A logo's width in a chip. A logo is 100 px tall (96 in compact chips) and as wide as
   * the app says in `spot.widths` (from the image's own size, LogoBadge.logoWidths in
   * Sources/Logos.swift): from square to three times as wide as tall. Square without one.
   */
  const LOGO_WIDEST = 3;
  function logoHeight(spot) { return spot.compact ? 96 : 100; }
  function logoWidth(spot, index) {
    const height = logoHeight(spot);
    return Math.max(height, Math.min(height * LOGO_WIDEST, num(spot.widths[index], height)));
  }

  /** A brand's logo next to the speaker: a row of chips, each a logo and its name, each
   * popping in at its own `at`; one above the other when `spot.vertical`. A wide logo (a
   * wordmark) makes its chip wider. A Short's compact chips show the logo alone. */
  // Pure local-time sampling: identical when seeking forward, backward or rendering frames.
  function cursorPosition(points, seconds) {
    const keys=points||[];
    if(!keys.length)return {x:0,y:0};
    if(seconds<=keys[0].at)return {x:keys[0].x,y:keys[0].y};
    for(let i=1;i<keys.length;i++)if(seconds<keys[i].at){
      const a=keys[i-1],b=keys[i],t=(seconds-a.at)/(b.at-a.at),u=t*t*(3-2*t);
      const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy)||1,bend=num(b.curve,0)*Math.sin(Math.PI*u);
      return {x:a.x+dx*u-dy/length*bend,y:a.y+dy*u+dx/length*bend};
    }
    return {x:keys[keys.length-1].x,y:keys[keys.length-1].y};
  }

  KINDS.logoBadge = function (inner, p, c) {
    if(p.variant === "collaborativeCursor") {
      const bx=parseFloat(c.host.style.left)||0,by=parseFloat(c.host.style.top)||0;
      const mosaic=p.style==="mosaic",color=mosaic?"#203329":(p.color||"#6554db"),size=mosaic?num(p.markerSize,16):num(p.pointerSize,26),avatar=num(p.avatarSize,38),font=num(p.fontSize,15);
      const accent=p.markerColor||"#d7ef63",cream=p.labelColor||"#eee9da";
      const cursor=h("div",{class:"yg-collaborative-cursor",style:"position:absolute;left:0;top:0;width:0;height:0;filter:drop-shadow(0 1px 1px #0003);"});
      if(mosaic)append(cursor,h("div",{class:"yg-cursor-diamond",style:"position:absolute;left:"+(-size/2)+"px;top:"+(-size/2)+"px;width:"+size+"px;height:"+size+"px;background:"+accent+";border:1px solid #203329;box-sizing:border-box;transform:rotate(45deg);"}));
      const svg=h("svg",{viewBox:"0 0 26 30",width:size,height:size*30/26,style:"position:absolute;left:-1px;top:-1px;overflow:visible;"});
      append(svg,h("path",{d:"M2 2 L23 17 L13.8 18.2 L9 26 Z",fill:color,stroke:"white","stroke-width":1.6,"stroke-linejoin":"round"}));if(!mosaic)append(cursor,svg);
      const badge=h("div",{style:"position:absolute;left:"+(mosaic?size*.8:size*.66)+"px;top:"+(mosaic?size*.8:size*.70)+"px;display:flex;align-items:center;gap:6px;white-space:nowrap;"});
      if(p.showAvatar!==false && p.image){
        const circle=h("div",{class:"yg-cursor-avatar",style:"position:relative;flex:none;width:"+avatar+"px;height:"+avatar+"px;border-radius:"+(mosaic?"0":"50%")+";overflow:hidden;box-sizing:border-box;border:1.5px solid "+(mosaic?"#eee9da":"white")+";background:#f7f5ef;box-shadow:0 0 0 1px "+color+";"});
        append(circle,h("img",{src:p.image,alt:"",style:"position:absolute;left:50%;top:50%;width:"+(100*num(p.faceZoom,1))+"%;height:"+(100*num(p.faceZoom,1))+"%;max-width:none;object-fit:cover;transform:translate(-"+num(p.faceX,50)+"%,-"+num(p.faceY,50)+"%);"}));append(badge,circle);
      }
      if(p.showName!==false && p.name)append(badge,h("span",{class:"yg-cursor-name",text:p.name,style:"display:block;border-radius:"+(mosaic?"0":"999px")+";padding:5px 11px;background:"+color+";color:"+(mosaic?cream:"#fff")+";font:600 "+font+"px/1.1 Inter,sans-serif;white-space:nowrap;"}));
      append(cursor,badge);append(inner,cursor);
      c.tl.fromTo(c.host,{opacity:0},{opacity:1,duration:.01},c.at(0));c.tl.to(c.host,{opacity:0,duration:.01},c.at(c.length-.01));
      const state={seconds:0};const draw=()=>{const xy=cursorPosition(p.keyframes,state.seconds);cursor.style.transform="translate("+(xy.x-bx)+"px,"+(xy.y-by)+"px)";};draw();
      c.tl.fromTo(state,{seconds:0},{seconds:c.length,duration:c.length,ease:"none",onUpdate:draw},c.at(0));
      c.tl.fromTo(cursor,{opacity:0},{opacity:1,duration:Math.min(.12,c.length/4)},c.at(0));
      c.tl.to(cursor,{opacity:0,duration:Math.min(.12,c.length/4)},c.at(c.length-Math.min(.12,c.length/4)));return;
    }

    if(p.variant === "screenshotCorners") {
      const bx=parseFloat(c.host.style.left)||0,by=parseFloat(c.host.style.top)||0;
      const size=num(p.squareSize,26),cream=p.cream||"#d7ef63",green=p.green||"#203329";
      const duration=Math.max(.4,Math.min(1.1,num(p.revealDuration,1.1))),moving=p.settled!==true;
      (p.logos||[]).forEach(asset=>{
        const x=num(asset.x,820)-bx,y=num(asset.y,60)-by,w=num(asset.width,1060),height=num(asset.height,815);
        const image=h("div",{style:"position:absolute;left:"+x+"px;top:"+y+"px;width:"+w+"px;height:"+height+"px;overflow:hidden;"},h("img",{src:asset.image,alt:asset.label||"",style:"display:block;width:"+w+"px;height:"+num(asset.imageHeight,height)+"px;max-width:none;"}));append(inner,image);
        if(moving)c.tl.fromTo(image,{clipPath:"inset(50% 50% 50% 50%)"},{clipPath:"inset(0% 0% 0% 0%)",duration:duration-.18,ease:"sine.inOut"},c.at(.18));
        [[0,0,cream],[w,0,green],[0,height,green],[w,height,cream]].forEach(([dx,dy,color])=>{
          const square=h("div",{"aria-hidden":"true",style:"position:absolute;left:"+(x+dx-size/2)+"px;top:"+(y+dy-size/2)+"px;width:"+size+"px;height:"+size+"px;background:"+color+";"});append(inner,square);
          if(moving){
            const sx=w/2-dx+(dx===0?-size/2:size/2),sy=height/2-dy+(dy===0?-size/2:size/2);
            const side=dx===0?-1:1,vertical=dy===0?-1:1,bend=Math.min(95,w*.09);
            const progress={value:0};
            const draw=()=>{
              const t=progress.value,u=1-t;
              // A curved path bows away from the straight diagonal, then eases into
              // the corner. Its tangent straightens near the end for a calm landing.
              const xx=u*u*u*sx+3*u*u*t*(sx*.82+vertical*bend)+3*u*t*t*(-side*12);
              const yy=u*u*u*sy+3*u*u*t*(sy*.45-side*bend*.45)+3*u*t*t*(-vertical*8);
              const rotation=side*vertical*28*u*u,scale=1+.22*u;
              square.style.transform="translate("+xx+"px,"+yy+"px) rotate("+rotation+"deg) scale("+scale+")";
            };
            draw();
            c.tl.fromTo(progress,{value:0},{value:1,duration:duration-.12,ease:"sine.inOut",onUpdate:draw},c.at(.12));
          }
        });
      });
      c.tl.fromTo(c.host,{opacity:0},{opacity:1,duration:.01},c.at(0));
      c.tl.to(c.host,{opacity:0,duration:.01},c.at(c.length-.01));return;
    }
    if (p.variant === "walkbyCounter") {
      const bx=parseFloat(c.host.style.left)||0, by=parseFloat(c.host.style.top)||0;
      const box=h("div",{style:"position:absolute;left:"+(num(p.x,80)-bx)+"px;top:"+(num(p.y,80)-by)+"px;width:500px;"});
      append(box,h("div",{text:p.label||"People passing by",style:"display:table;padding:10px 16px;background:#203329;color:#f4efdf;font:500 "+num(p.fontSize,42)+"px Inter,sans-serif;white-space:nowrap;"}));
      const shell=h("div",{style:"position:relative;margin:18px 0 0 30px;width:220px;height:164px;border-radius:34px;background:linear-gradient(125deg,#f7f8f6 0%,#9babae 23%,#edf0eb 42%,#6e8085 75%,#d8e0df 100%);border:3px solid #e5ecea;box-shadow:inset 0 0 0 6px #7b8c8e;"});
      append(shell,h("div",{style:"position:absolute;left:85px;top:-17px;width:50px;height:20px;border-radius:5px;background:linear-gradient(#f7faf8,#738489);border:2px solid #cbd4d0;"}));
      const window=h("div",{style:"position:absolute;left:24px;top:29px;width:166px;height:100px;overflow:hidden;border-radius:9px;background:#14201d;border:3px solid #5c6b69;"});
      const values=[{at:0,value:num(p.initial,0)},...(p.events||[])];
      values.forEach((event,index)=>{
        const number=h("div",{text:String(event.value).padStart(2,"0"),style:"position:absolute;inset:0;color:#fffbed;text-align:center;font:600 88px/100px Menlo,monospace;letter-spacing:5px;"});append(window,number);
        const at=num(event.at,0);
        c.tl.fromTo(number,{y:index?100:0,opacity:0},{y:0,opacity:1,duration:index?.22:.01,ease:"power3.out"},c.at(at));
        if(index<values.length-1)c.tl.to(number,{y:-100,opacity:0,duration:.22,ease:"power2.in"},c.at(num(values[index+1].at,0)));
      });
      append(shell,window);append(box,shell);append(inner,box);
      c.tl.fromTo(c.host,{opacity:0},{opacity:1,duration:.12},c.at(0));
      c.tl.fromTo(box,{y:12},{y:0,duration:.25,ease:"power2.out"},c.at(0));
      c.tl.to(c.host,{opacity:0,duration:.18},c.at(c.length-.18));return;
    }

    if(p.variant === "mosaicScreens"){
      const bx=parseFloat(c.host.style.left)||0,by=parseFloat(c.host.style.top)||0;
      for(const asset of p.logos||[]){
        const w=num(asset.width,550),height=num(asset.height,420),x=num(asset.x,35)-bx,y=num(asset.y,80)-by,at=num(asset.at,0);
        const plate=h("div",{style:"position:absolute;left:"+x+"px;top:"+y+"px;width:"+w+"px;height:"+(height+58)+"px;background:transparent;border:0;border-radius:0;overflow:visible;"});
        const paper=h("div",{style:"position:absolute;left:0;top:0;width:"+w+"px;height:"+height+"px;background:#f2eddf;outline:2px solid #f2eddf;"});append(plate,paper);
        const imgHeight=num(asset.imageHeight,height);
        for(let i=0;i<24;i++){
          const xx=i%6*w/6,yy=Math.floor(i/6)*height/4;
          const tile=h("div",{style:"position:absolute;left:"+xx+"px;top:"+yy+"px;width:"+(w/6+.3)+"px;height:"+(height/4+.3)+"px;overflow:hidden;border:0;"});
          const image=h("img",{src:asset.image,alt:asset.label||"",style:"position:absolute;left:"+(-xx)+"px;top:"+(-yy)+"px;width:"+w+"px;height:"+imgHeight+"px;object-fit:cover;object-position:top;max-width:none;"});append(tile,image);append(plate,tile);
          c.tl.fromTo(tile,{opacity:0,scaleX:.06},{opacity:1,scaleX:1,duration:.1,ease:"steps(3)"},c.at(at+(i*7%24)*.009));
        }
        const settled=h("div",{style:"position:absolute;left:0;top:0;width:"+w+"px;height:"+height+"px;overflow:hidden;"},h("img",{src:asset.image,alt:asset.label||"",style:"display:block;width:"+w+"px;height:"+imgHeight+"px;object-fit:cover;object-position:top;max-width:none;"}));append(plate,settled);
        c.tl.fromTo(settled,{opacity:0},{opacity:1,duration:.01},c.at(at+.34));
        const label=h("div",{style:"position:absolute;top:"+(height+12)+"px;left:0;display:flex;align-items:center;gap:3px;font:28px Menlo,monospace;white-space:nowrap;"});
        const words=String(asset.label||"").split(/\s+/).filter(Boolean);
        words.forEach((word,index)=>{const chip=h("span",{text:word,style:"display:block;padding:5px 8px;background:"+(index===words.length-1?"#203329":"#f2eddf")+";color:"+(index===words.length-1?"#f2eddf":"#203329")+";"});append(label,chip);c.tl.fromTo(chip,{opacity:0,scaleX:.2},{opacity:1,scaleX:1,duration:.12,ease:"steps(3)"},c.at(at+.18+index*.035));});
        append(plate,label);append(inner,plate);
        c.tl.fromTo(plate,{opacity:0},{opacity:1,duration:.1},c.at(at));
      }
      c.tl.fromTo(c.host,{opacity:0},{opacity:1,duration:.01},c.at(0));
      c.tl.to(c.host,{opacity:0,duration:.18},c.at(c.length-.18));return;
    }

    if (p.variant === "mosaicAssets") {
      const baseX = parseFloat(c.host.style.left) || 0;
      const baseY = parseFloat(c.host.style.top) || 0;
      for (const logo of p.logos || []) {
        const size = num(logo.size, 180);
        const box = h("div", { class: "yg-mosaic-asset", style: "left:" + (num(logo.x, 225) - baseX) + "px;top:" + (num(logo.y, 350) - baseY) + "px;width:" + size + "px;height:" + size + "px;" });
        for (let i = 0; i < 12; i++) {
          const col = i % 4, row = Math.floor(i / 4);
          const tile = h("div", { class: "yg-mosaic-asset-tile", style: "left:" + (col * size / 4) + "px;top:" + (row * size / 3) + "px;width:" + (size / 4 + .2) + "px;height:" + (size / 3 + .2) + "px;" },
            h("img", { src: logo.image, alt: "", style: "width:" + size + "px;height:" + size + "px;left:" + (-col * size / 4) + "px;top:" + (-row * size / 3) + "px;" }));
          append(box, tile);
          c.tl.fromTo(tile, { opacity: 0, scaleX: 0 }, { opacity: 1, scaleX: 1, duration: .12, ease: "steps(3)" }, c.at(num(logo.at, 0) + (i * 5 % 12) * .016));
        }
        append(inner, box);
      }
      c.tl.fromTo(c.host, { opacity: 0 }, { opacity: 1, duration: .01 }, c.at(0));
      c.tl.to(c.host, { opacity: 0, duration: .18 }, c.at(c.length - .18));
      return;
    }
    const spot = logoSpot(p, c.short);
    const row = h("div", { class: "yg-lb-row" + (spot.compact ? " yg-lb-compact" : "") + (p.tone === "dark" ? " yg-lb-dark" : "")
        + (spot.vertical ? " yg-lb-column yg-lb-x-" + spot.alignX : ""),
      style: "transform:translate(" + EDGE_SHIFT[spot.alignX] + "%," + EDGE_SHIFT[spot.alignY] + "%);" });
    const chips = (p.logos || []).slice(0, 3).map((logo, index) => {
      const label = !spot.compact && logo.label ? h("span", { text: logo.label }) : null;
      const width = logoWidth(spot, index);
      const image = h("img", { src: logo.image, alt: "", style: width > logoHeight(spot) ? "width:" + width + "px;" : null });
      return { at: Math.max(0, num(logo.at, 0)),
        node: h("div", { class: "yg-lb-chip" + (label ? "" : " yg-lb-bare") }, image, label) };
    });
    append(row, chips.map((x) => x.node));
    append(inner, row);
    const tl = c.tl;
    tl.fromTo(c.host, { opacity: 0 }, { opacity: 1, duration: 0.01 }, c.at(0));
    chips.forEach((x) => tl.fromTo(x.node, { opacity: 0, scale: 0.6, y: 14 }, { opacity: 1, scale: 1, y: 0, duration: 0.45, ease: "back.out(1.8)" }, c.at(x.at)));
    // Out: the chips shrink a little as the badge fades. The row keeps its own transform
    // (its alignment), so the timeline never touches it.
    const out = c.at(Math.max(0, c.length - 0.3));
    if (chips.length) tl.to(chips.map((x) => x.node), { scale: 0.9, duration: 0.3, ease: "power2.in" }, out);
    tl.to(c.host, { opacity: 0, duration: 0.3, ease: "power2.in" }, out);
  };

  KINDS.panelTitle = function (inner, p, c) {
    const k = kicker(p.kicker);
    const big = h("div", { class: "yg-pt-big", text: p.title });
    const badges = [];
    for (let i = 1; i <= Math.min(9, num(p.count, 0)); i++) badges.push(h("span", { class: "yg-badge", text: pad2(i) }));
    append(inner, h("div", { class: "yg-pt-intro" }, k.node, big, h("div", { class: "yg-pt-count" }, badges)));
    c.enterPanel();
    c.grow(k.bar, 0.7);
    c.up(big, 0.8);
    if (badges.length) c.pop(badges, num(p.countAt, 2), 0.15);
    c.exitPanel();
  };

  KINDS.rule = function (inner, p, c) {
    const k = kicker(p.kicker);
    const title = h("div", { class: "yg-title", text: p.title });
    const number = p.number ? h("div", { class: "yg-num", text: p.number }) : null;
    const subtitle = p.subtitle ? h("div", { class: "yg-rule-sub yg-muted", text: p.subtitle }) : null;
    append(inner, h("div", { class: "yg-rule-head" }, k.node, number ? h("div", { class: "yg-rule-top" }, number, title) : title, subtitle));
    const demo = p.demo || null;
    const type = demo && DEMOS[demo.type] ? demo.type : "none";
    const points = (p.points || []).map((pt) => ({ at: num(pt.at, 1), node: h("div", { class: "yg-point" }, h("span", { class: "yg-dot" }), h("span", { text: pt.text })) }));
    append(inner, h("div", { class: "yg-points yg-points-" + type }, points.map((x) => x.node)));
    c.enterPanel();
    if (number) { c.pop(number, 0.2); c.up(title, 0.3); } else { c.up(title, 0.13); }
    if (subtitle) c.up(subtitle, num(p.subtitleAt, 0.7));
    points.forEach((x) => c.up(x.node, x.at));
    if (type !== "none") DEMOS[type](inner, demo, c);
    c.exitPanel();
  };

  KINDS.checklist = function (inner, p, c) {
    const k = kicker(p.kicker);
    const title = h("div", { class: "yg-title", text: p.title });
    const items = (p.items || []).map((item, i) => {
      const fill = h("span", { class: "yg-cl-fill", text: "✓" });
      const row = h("div", { class: "yg-cl-item yg-glass" }, h("span", { class: "yg-cl-box" }, fill),
        h("span", { class: "yg-cl-n", text: pad2(i + 1) }), h("span", { class: "yg-cl-l", text: item.text }));
      return { row, fill, at: num(item.at, 1.5 + i * 0.8) };
    });
    const footer = p.footer ? h("div", { class: "yg-cl-foot yg-muted", text: p.footer }) : null;
    append(inner, h("div", { class: "yg-cl-wrap" }, k.node, title, h("div", { class: "yg-cl-list" }, items.map((x) => x.row)), footer));
    c.enterPanel();
    c.up(title, 0.14);
    if (items.length) c.up(items.map((x) => x.row), 0.44, 0.12);
    items.forEach((x) => c.pop(x.fill, x.at));
    if (footer) c.up(footer, num(p.footerAt, 4.6));
    c.exitPanel();
  };

  // ───────────────────────── Rule demos ─────────────────────────

  const DEMOS = {};

  DEMOS.image = function (inner, d, c) {
    const screenW = 280, screenH = 574, left = 88, top = 352;
    const img = h("img", { src: d.image, alt: "" });
    const screen = h("div", { class: "yg-screen" }, img);
    const phone = h("div", { class: "yg-phone yg-dm-phone" }, screen);
    append(inner, phone);
    c.up(phone, num(d.at, 1));
    const flag = d.flag;
    if (flag && flag.box) {
      const b = flag.box;
      const box = h("div", { class: "yg-dm-box", style: "left:" + (b.x * 100) + "%;top:" + (b.y * 100) + "%;width:" + (b.w * 100) + "%;height:" + (b.h * 100) + "%;" });
      append(screen, box);
      const label = h("div", { class: "yg-dm-flag", text: "✕ " + (flag.text || ""),
        style: "left:" + Math.round(left + 10 + (b.x + b.w * 0.4) * screenW) + "px;top:" + Math.round(top + 10 + b.y * screenH - 38) + "px;" });
      append(inner, label);
      c.tl.fromTo(box, { opacity: 0, scale: 1.15 }, { opacity: 1, scale: 1, duration: 0.45, ease: "power3.out" }, c.at(num(flag.at, 2)));
      c.pop(label, num(flag.at, 2) + 0.6);
    }
  };

  DEMOS.account = function (inner, d, c) {
    const rows = (d.rows || []).map((text) => {
      const strike = h("i", { class: "yg-ac-strike" });
      return { strike, node: h("div", { class: "yg-ac-row" }, h("span", { text }), h("span", { class: "yg-muted", text: "›" }), strike) };
    });
    const tap = h("span", { class: "yg-ac-tap" });
    const button = h("div", { class: "yg-ac-del" }, h("span", { text: d.button || "Delete account" }), tap);
    const toast = h("div", { class: "yg-ac-toast", text: "✓ " + (d.toast || "") });
    const ui = h("div", { class: "yg-ac-ui yg-glass" }, h("div", { class: "yg-ac-h", text: d.title || "Account" }),
      h("div", { class: "yg-ac-rows" }, rows.map((r) => r.node)), button, toast);
    append(inner, ui);
    const tl = c.tl;
    c.up(ui, num(d.at, 1.1));
    const tapAt = num(d.tapAt, 3);
    tl.fromTo(tap, { opacity: 0.9, scale: 0.3 }, { opacity: 0, scale: 1.8, duration: 0.7, ease: "power2.out", immediateRender: false }, c.at(tapAt));
    tl.fromTo(button, { scale: 1 }, { scale: 0.96, duration: 0.12, yoyo: true, repeat: 1, ease: "power1.inOut" }, c.at(tapAt));
    const clearAt = num(d.clearAt, tapAt + 2);
    if (rows.length) {
      c.grow(rows.map((r) => r.strike), clearAt);
      tl.to(rows.map((r) => r.node), { opacity: 0.35, duration: 0.4, stagger: 0.12, ease: "power2.out" }, c.at(clearAt + 0.2));
    }
    c.up(toast, clearAt + 1.2);
  };

  DEMOS.flow = function (inner, d, c) {
    const nodes = (d.nodes || []).map((n, i) => ({
      at: num(n.at, 1 + i),
      node: h("div", { class: "yg-fw-node yg-glass" + (n.tone === "danger" ? " yg-danger" : ""), style: "top:" + i * 114 + "px;" },
        h("span", { class: "yg-fw-i", text: String(i + 1) }), h("span", { class: "yg-fw-l", text: n.text })),
    }));
    const lineEnd = 38 + 114 * Math.max(0, nodes.length - 1);
    const pathD = "M42 38 L42 " + lineEnd;
    const line = h("path", { d: pathD, stroke: "rgba(255,255,255,0.18)", "stroke-width": 4, "stroke-linecap": "round", fill: "none" });
    const glow = h("path", { d: pathD, stroke: "var(--yg-accent)", "stroke-width": 4, "stroke-linecap": "round", fill: "none" });
    append(inner, h("div", { class: "yg-fw" }, h("svg", { class: "yg-fw-links", viewBox: "0 0 120 460" }, line, glow), nodes.map((n) => n.node)));
    if (nodes.length > 1) c.draw(line, num(d.lineAt, 1.3), 1.2);
    nodes.forEach((n) => c.up(n.node, n.at));
    if (d.note) {
      const note = h("div", { class: "yg-fw-note yg-glass" }, h("span", { class: "yg-muted", text: d.note.text }));
      append(inner, note);
      c.up(note, num(d.note.at, 3));
    }
    if (nodes.length > 1) c.draw(glow, num(d.sweepAt, 5), 2.2);
    if (d.stamp) {
      const stamp = h("div", { class: "yg-fw-stamp", text: "✓ " + d.stamp.text });
      append(inner, stamp);
      c.pop(stamp, num(d.stamp.at, 6));
    }
  };

  DEMOS.accessibility = function (inner, d, c) {
    const tl = c.tl;
    const labels = d.labels || {};
    const aa = h("span", { class: "yg-ax-aa", text: "Aa" });
    const ok1 = h("span", { class: "yg-ax-ok", text: "✓" });
    const ok2 = h("span", { class: "yg-ax-ok", text: "✓" });
    const high = h("div", { class: "yg-ax-pill yg-ax-high", text: d.button || "Start ride" });
    const tile1 = h("div", { class: "yg-ax-tile yg-glass" }, h("div", { class: "yg-ax-lbl yg-muted", text: labels.text || "Bigger text" }), aa, ok1);
    const tile2 = h("div", { class: "yg-ax-tile yg-glass" }, h("div", { class: "yg-ax-lbl yg-muted", text: labels.contrast || "Contrast" }),
      h("div", { class: "yg-ax-pill yg-ax-low", text: d.button || "Start ride" }), high, ok2);
    append(inner, h("div", { class: "yg-ax-tiles" }, tile1, tile2));
    const chips = (d.chips || []).map((chip) => ({ at: num(chip.at, 0), node: h("span", { class: "yg-chip", text: chip.text }) }));
    const long = h("span", { class: "yg-ax-long", text: d.sample || "" });
    const fixed = h("span", { class: "yg-ax-fixed", text: d.sample || "" });
    const bad = h("span", { class: "yg-ax-bad" });
    const good = h("span", { class: "yg-ax-good" });
    const badNote = h("span", { class: "yg-ax-note", style: "color:var(--yg-flag)", text: "✕ " + (d.breakNote || "") });
    const goodNote = h("span", { class: "yg-ax-note", style: "color:var(--yg-ok)", text: "✓ " + (d.fixNote || "") });
    const tip = h("div", { class: "yg-ax-tip yg-glass" }, h("div", { class: "yg-ax-q", text: d.tip ? d.tip.text : "" }),
      h("div", { class: "yg-ax-chips" }, chips.map((x) => x.node)),
      h("div", { class: "yg-ax-test" }, long, fixed, bad, good, badNote, goodNote));
    append(inner, tip);
    const growAt = num(d.growAt, 2), contrastAt = num(d.contrastAt, 4);
    c.up([tile1, tile2], num(d.tilesAt, 1), 0.15);
    tl.fromTo(aa, { scale: 0.55 }, { scale: 1.3, duration: 1.0, ease: "power3.out" }, c.at(growAt));
    c.pop(ok1, growAt + 1.0);
    tl.fromTo(high, { opacity: 0 }, { opacity: 1, duration: 0.5, ease: "power2.out" }, c.at(contrastAt));
    c.pop(ok2, contrastAt + 0.6);
    c.up(tip, d.tip ? num(d.tip.at, 6) : 6);
    chips.forEach((x) => c.pop(x.node, x.at));
    const breakAt = num(d.breakAt, 8), fixAt = num(d.fixAt, 10);
    tl.fromTo(long, { opacity: 0 }, { opacity: 1, duration: 0.3 }, c.at(breakAt));
    tl.fromTo([bad, badNote], { opacity: 0 }, { opacity: 1, duration: 0.3 }, c.at(breakAt + 0.6));
    tl.to([long, bad, badNote], { opacity: 0, duration: 0.3 }, c.at(fixAt));
    tl.fromTo([fixed, good, goodNote], { opacity: 0 }, { opacity: 1, duration: 0.35 }, c.at(fixAt + 0.1));
  };

  // ───────────────────────── Ink look ─────────────────────────
  // Handwriting (Virgil) revealed left to right, and marks drawn stroke by stroke over a
  // soft haze. Every wobble comes from a PRNG seeded by the graphic's ID, so a render is
  // repeatable. Positions are in panel pixels; the writing starts at INK_X.

  const INK_X = 130;

  function seeded(text) {
    let s = 2166136261;
    for (let i = 0; i < text.length; i++) { s ^= text.charCodeAt(i); s = Math.imul(s, 16777619); }
    return function () {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pen(rand) {
    const j = (amount) => (rand() - 0.5) * 2 * amount;
    const f = (n) => n.toFixed(1);
    const head = (x, y, angle, size) => {
      const s = size || 16, a1 = angle + Math.PI * 0.82, a2 = angle - Math.PI * 0.82;
      return " M" + f(x + Math.cos(a1) * s) + " " + f(y + Math.sin(a1) * s) + " L" + f(x) + " " + f(y) +
        " L" + f(x + Math.cos(a2) * s) + " " + f(y + Math.sin(a2) * s);
    };
    const line = (x1, y1, x2, y2, wobble) => {
      const w = wobble === undefined ? 3 : wobble;
      return "M" + f(x1) + " " + f(y1) + " Q " + f((x1 + x2) / 2 + j(w)) + " " + f((y1 + y2) / 2 + j(w)) + " " + f(x2 + j(1)) + " " + f(y2 + j(1));
    };
    return {
      line,
      arrow: (x1, y1, x2, y2) => line(x1, y1, x2, y2, 4) + head(x2, y2, Math.atan2(y2 - y1, x2 - x1)),
      curve: (x1, y1, cx, cy, x2, y2) => "M" + f(x1) + " " + f(y1) + " Q " + f(cx + j(4)) + " " + f(cy + j(4)) + " " + f(x2) + " " + f(y2) + head(x2, y2, Math.atan2(y2 - cy, x2 - cx)),
      ring(cx, cy, rx, ry) {
        const start = -2.2 + j(0.3), steps = 30, tilt = j(0.06);
        let d = "";
        for (let i = 0; i <= steps; i++) {
          const t = start + (i / steps) * 1.12 * Math.PI * 2;
          const r = 1 + j(0.02) + (i / steps) * 0.06;
          const x = Math.cos(t) * rx * r, y = Math.sin(t) * ry * r;
          d += (i ? " L" : "M") + f(cx + x * Math.cos(tilt) - y * Math.sin(tilt)) + " " + f(cy + x * Math.sin(tilt) + y * Math.cos(tilt));
        }
        return d;
      },
      box: (x, y, w, h) => "M" + f(x + j(2)) + " " + f(y + j(2)) + " L" + f(x + w + j(2)) + " " + f(y + j(2)) + " L" + f(x + w + j(2)) + " " + f(y + h + j(2)) +
        " L" + f(x + j(2)) + " " + f(y + h + j(2)) + " L" + f(x + j(2)) + " " + f(y - 5 + j(2)),
      tick: (x, y, s) => "M" + f(x) + " " + f(y + s * 0.5) + " L" + f(x + s * 0.38 + j(2)) + " " + f(y + s * 0.88 + j(2)) + " L" + f(x + s + j(3)) + " " + f(y - s * 0.1 + j(3)),
      figure: (x, y) => "M" + f(x - 14) + " " + f(y) + " a14 14 0 1 0 28 0 a14 14 0 1 0 -28 0 M" + f(x) + " " + f(y + 14) + " L" + f(x - 1) + " " + f(y + 52) +
        " M" + f(x - 22) + " " + f(y + 30) + " L" + f(x + 22) + " " + f(y + 26) + " M" + f(x - 1) + " " + f(y + 52) + " L" + f(x - 18) + " " + f(y + 78) +
        " M" + f(x - 1) + " " + f(y + 52) + " L" + f(x + 18) + " " + f(y + 77),
      burst(x, y) {
        let d = "";
        for (let i = 0; i < 3; i++) { const a = -2.4 + i * 0.6; d += " M" + f(x + Math.cos(a) * 22) + " " + f(y + Math.sin(a) * 22) + " L" + f(x + Math.cos(a) * 40) + " " + f(y + Math.sin(a) * 40); }
        return d.trim();
      },
      scribble(x1, y, x2) {
        let d = "M" + f(x1) + " " + f(y);
        const n = Math.max(2, Math.round((x2 - x1) / 60));
        for (let i = 1; i <= n; i++) d += " L" + f(x1 + (x2 - x1) * i / n) + " " + f(y + (i % 2 ? -6 : 6) + j(2));
        return d;
      },
    };
  }

  /** Rough width of handwriting: Virgil averages about half an em per character. */
  function inkWidth(text, size) { return String(text || "").length * size * 0.5; }

  function inkKit(inner, c) {
    inner.classList.add("yg-ink");
    const svg = h("svg", { class: "yg-draw", viewBox: "0 0 960 1080" });
    append(inner, svg);
    return {
      text(text, x, y, cls, width) {
        const node = h("div", { class: "yg-w " + (cls || "") + (width ? " yg-wrap" : ""), text,
          style: "left:" + Math.round(x) + "px;top:" + Math.round(y) + "px;" + (width ? "width:" + Math.round(width) + "px;" : "") });
        append(inner, node);
        return node;
      },
      path(d, cls) { const node = h("path", { d, class: cls || null }); append(svg, node); return node; },
      add(node) { append(inner, node); return node; },
    };
  }

  /** Writes a line of handwriting from left to right. */
  function write(c, node, rel, duration) {
    const length = (node.textContent || "").length;
    const d = duration || Math.min(1.4, Math.max(0.35, length * 0.045));
    c.tl.fromTo(node, { opacity: 0, clipPath: "inset(-30% 100% -30% -5%)" },
      { opacity: 1, clipPath: "inset(-30% -5% -30% -5%)", duration: d, ease: "none" }, c.at(rel));
    return d;
  }

  /** "01." in the accent colour, then the title. Returns the y below the underline. */
  function inkHeading(k, c, p, x, top, rel) {
    const size = String(p.title || "").length > 18 ? 60 : 76;
    let y = top;
    if (!p.number && p.kicker) { write(c, k.text(p.kicker, x, y - 50, "yg-tag"), rel); }
    const heading = k.text("", x, y, "yg-h1");
    heading.style.fontSize = size + "px";
    if (p.number) append(heading, h("span", { class: "yg-n", text: p.number + ". " }));
    append(heading, document.createTextNode(p.title || ""));
    const shown = (p.number ? p.number + ". " : "") + (p.title || "");
    const d = write(c, heading, rel + 0.15);
    y += size * 1.2 + 6;
    c.draw(k.path(c.ink.line(x, y, x + Math.min(760, inkWidth(shown, size) * 0.9), y - 4)), rel + 0.2 + d, 0.5);
    return y + 24;
  }

  const INK = {};
  const INK_DEMOS = {};

  INK.panelTitle = function (inner, p, c) {
    const k = inkKit(inner, c);
    const x = INK_X;
    c.enterPanel();
    write(c, k.text(p.kicker, x, 250, "yg-tag"), 0.5);
    const big = k.text(p.title, x, 300, "yg-big", 720);
    const d = write(c, big, 0.9, 1.2);
    c.draw(k.path(c.ink.line(x, 530, x + 430, 524)), 0.9 + d, 0.5);
    const count = Math.min(9, num(p.count, 0));
    const countAt = num(p.countAt, 2);
    for (let i = 0; i < count; i++) {
      const cx = x + 40 + i * 120;
      c.draw(k.path(c.ink.ring(cx, 640, 40, 38), "yg-s-accent"), countAt + i * 0.3, 0.45);
      write(c, k.text(String(i + 1), cx - 14, 606, "yg-l"), countAt + i * 0.3 + 0.2, 0.25);
    }
    c.exitPanel();
  };

  INK.rule = function (inner, p, c) {
    const k = inkKit(inner, c);
    const x = INK_X;
    c.enterPanel();
    let y = inkHeading(k, c, p, x, 110, 0.2);
    if (p.subtitle) { write(c, k.text(p.subtitle, x, y - 6, "yg-sub"), num(p.subtitleAt, 0.7)); y += 60; }
    const demo = p.demo && INK_DEMOS[p.demo.type] ? p.demo : null;
    // Without a demo the points have the panel to themselves, so they are large enough to
    // read on a phone (yg-ink-point); beside a demo they keep the demo's narrow column.
    const layout = demo ? INK_DEMOS[demo.type](k, demo, c, x, Math.max(y + 20, 290)) : { points: { x, y: Math.max(y + 30, 300), width: 760, gap: 140 } };
    if (layout && layout.points) {
      (p.points || []).forEach((pt, i) => {
        const node = k.text("→ " + pt.text, layout.points.x, layout.points.y + i * (layout.points.gap || 130), demo ? "yg-p" : "yg-p yg-ink-point", layout.points.width);
        write(c, node, num(pt.at, 1), 0.9);
      });
    }
    c.exitPanel();
  };

  INK.checklist = function (inner, p, c) {
    const k = inkKit(inner, c);
    const x = INK_X;
    c.enterPanel();
    write(c, k.text(p.kicker, x, 150, "yg-tag"), 0.1);
    const titleSize = 76;
    const title = k.text(p.title, x, 190, "yg-h1");
    const d = write(c, title, 0.2);
    c.draw(k.path(c.ink.line(x, 290, x + Math.min(700, inkWidth(p.title, titleSize) * 0.9), 286)), 0.2 + d, 0.5);
    (p.items || []).forEach((item, i) => {
      const y = 360 + i * 120;
      c.draw(k.path(c.ink.box(x, y, 60, 60)), 0.5 + i * 0.15, 0.5);
      write(c, k.text(item.text, x + 92, y - 4, "yg-l"), 0.6 + i * 0.15, 0.6);
      c.draw(k.path(c.ink.tick(x + 8, y + 10, 48), "yg-s-accent"), num(item.at, 1.5 + i * 0.8), 0.35);
    });
    if (p.footer) write(c, k.text(p.footer, x, 380 + (p.items || []).length * 120, "yg-sub"), num(p.footerAt, 4.6));
    c.exitPanel();
  };

  INK_DEMOS.image = function (k, d, c, x, top) {
    const w = 270, hgt = 533;
    const photo = h("div", { class: "yg-photo", style: "left:" + x + "px;top:" + top + "px;width:" + (w + 16) + "px;height:" + (hgt + 16) + "px;" },
      h("img", { src: d.image, alt: "" }));
    k.add(photo);
    c.tl.fromTo(photo, { opacity: 0, y: 30, rotation: -8 }, { opacity: 1, y: 0, rotation: -3, duration: 0.6, ease: "power3.out" }, c.at(num(d.at, 1)));
    const flag = d.flag;
    if (flag && flag.box) {
      const b = flag.box;
      const cx = x + 8 + (b.x + b.w / 2) * w, cy = top + 8 + (b.y + b.h / 2) * hgt;
      const rx = (b.w * w) / 2 + 22, ry = (b.h * hgt) / 2 + 20;
      const at = num(flag.at, 2);
      c.draw(k.path(c.ink.ring(cx, cy, rx, ry), "yg-s-red"), at, 0.8);
      write(c, k.text(flag.text, x + 330, top + 30, "yg-p yg-red", 420), at + 0.7, 1.0);
      c.draw(k.path(c.ink.curve(x + 330, top + 150, x + 300, cy - 20, cx + rx + 6, cy - 6), "yg-s-red"), at + 1.6, 0.5);
    }
    return { points: { x: x + 330, y: top + 250, width: 440, gap: 140 } };
  };

  INK_DEMOS.account = function (k, d, c, x, top) {
    const at = num(d.at, 1.1);
    c.draw(k.path(c.ink.box(x, top, 340, 440)), at, 0.9);
    write(c, k.text(d.title || "Account", x + 28, top + 22, "yg-p"), at + 0.6, 0.5);
    const rows = (d.rows || []).map((text, i) => {
      const node = k.text(text, x + 28, top + 100 + i * 64, "yg-small");
      write(c, node, at + 0.9 + i * 0.25, 0.5);
      return { node, y: top + 120 + i * 64, width: Math.min(290, inkWidth(text, 30)) };
    });
    c.draw(k.path(c.ink.box(x + 24, top + 330, 292, 66), "yg-s-red"), at + 1.8, 0.5);
    write(c, k.text(d.button || "Delete account", x + 44, top + 344, "yg-small yg-red"), at + 2.1, 0.6);
    const tapAt = num(d.tapAt, 3);
    c.draw(k.path(c.ink.burst(x + 310, top + 334)), tapAt, 0.3);
    const clearAt = num(d.clearAt, tapAt + 2);
    rows.forEach((r, i) => {
      c.draw(k.path(c.ink.scribble(x + 22, r.y, x + 40 + r.width), "yg-s-red"), clearAt + i * 0.15, 0.35);
      c.tl.to(r.node, { opacity: 0.45, duration: 0.3 }, c.at(clearAt + 0.4 + i * 0.15));
    });
    write(c, k.text("✓ " + (d.toast || ""), x, top + 470, "yg-sub yg-green"), clearAt + 1.2, 0.8);
    return { points: { x: x + 380, y: top + 20, width: 380, gap: 175 } };
  };

  INK_DEMOS.flow = function (k, d, c, x, top) {
    const nodes = d.nodes || [];
    const step = 140;
    nodes.forEach((n, i) => {
      const y = top + i * step;
      const at = num(n.at, 1 + i);
      let tx = x + 20;
      if (i === 0) { c.draw(k.path(c.ink.figure(x + 40, y + 6)), at, 0.8); tx = x + 90; }
      else c.draw(k.path(c.ink.arrow(x + 56, y - step + 86, x + 58, y - 6)), at - 0.35, 0.3);
      const node = k.text(n.text, tx, y, "yg-l");
      const dw = write(c, node, i === 0 ? at + 0.3 : at);
      if (n.tone === "danger") {
        const w = inkWidth(n.text, 54);
        c.draw(k.path(c.ink.ring(tx + w / 2 + 6, y + 36, w / 2 + 34, 52), "yg-s-red"), at + dw, 0.7);
      }
      n._end = tx + inkWidth(n.text, 54);
    });
    if (nodes.length > 1) {
      c.draw(k.path(c.ink.line(x - 8, top - 6, x - 6, top + (nodes.length - 1) * step + 76, 6), "yg-s-accent"), num(d.sweepAt, 5), 1.2);
    }
    if (d.note && nodes.length) {
      const nx = Math.max(x + 400, nodes[0]._end + 90);
      write(c, k.text(d.note.text, nx, top - 14, "yg-sub", 820 - nx), num(d.note.at, 3), 1.0);
      c.draw(k.path(c.ink.curve(nx - 12, top + 34, nx - 40, top + 40, nodes[0]._end + 18, top + 40)), num(d.note.at, 3) + 0.9, 0.4);
    }
    if (d.stamp) {
      const node = k.text("= " + d.stamp.text + " ", x + 20, top + nodes.length * step + 20, "yg-l");
      append(node, h("span", { style: "color:var(--yg-accent)", text: "✓" }));
      write(c, node, num(d.stamp.at, 6), 1.1);
    }
    return null;
  };

  INK_DEMOS.accessibility = function (k, d, c, x, top) {
    const tl = c.tl;
    const labels = d.labels || {};
    const growAt = num(d.growAt, 2), contrastAt = num(d.contrastAt, 4);
    const tilesAt = num(d.tilesAt, 1);
    // Bigger text: a small "Aa", an arrow, a big "Aa".
    write(c, k.text("Aa", x, top + 40, "yg-p"), tilesAt, 0.3);
    write(c, k.text(labels.text || "bigger text", x, top + 150, "yg-sub"), tilesAt + 0.3, 0.6);
    c.draw(k.path(c.ink.arrow(x + 70, top + 66, x + 140, top + 66)), growAt, 0.3);
    const big = k.text("Aa", x + 160, top - 30, "yg-l");
    big.style.fontSize = "120px";
    big.style.lineHeight = "1";
    write(c, big, growAt + 0.3, 0.4);
    c.draw(k.path(c.ink.tick(x + 250, top + 150, 40), "yg-s-accent"), growAt + 1.0, 0.3);
    // Contrast: a grey pill, then a yellow one over it.
    const px = x + 400;
    c.draw(k.path(c.ink.box(px, top + 30, 260, 66)), tilesAt + 0.2, 0.5);
    const low = k.text(d.button || "Start ride", px + 36, top + 42, "yg-sub yg-dimmed");
    tl.fromTo(low, { opacity: 0 }, { opacity: 0.35, duration: 0.4, ease: "power2.out" }, c.at(tilesAt + 0.4));
    const sticker = h("div", { class: "yg-sticker", text: d.button || "Start ride",
      style: "left:" + px + "px;top:" + (top + 30) + "px;width:260px;height:66px;background:var(--yg-accent);color:#111;" });
    k.add(sticker);
    tl.fromTo(sticker, { opacity: 0, scale: 0.8, rotation: -4 }, { opacity: 1, scale: 1, rotation: -2, duration: 0.4, ease: "back.out(1.8)" }, c.at(contrastAt));
    write(c, k.text(labels.contrast || "contrast", px, top + 150, "yg-sub"), tilesAt + 0.5, 0.5);
    c.draw(k.path(c.ink.tick(px + 170, top + 150, 40), "yg-s-accent"), contrastAt + 0.6, 0.3);
    // The AI tip and the messy content.
    const tipY = top + 240;
    if (d.tip) write(c, k.text(d.tip.text, x, tipY, "yg-sub"), num(d.tip.at, 6), 1.2);
    let cx = x;
    (d.chips || []).forEach((chip) => {
      const label = "“" + chip.text + "”";
      write(c, k.text(label, cx, tipY + 64, "yg-small"), num(chip.at, 0), 0.5);
      cx += inkWidth(label, 30) + 36;
    });
    const testY = tipY + 150;
    c.draw(k.path(c.ink.box(x, testY, 420, 70)), num(d.tip && d.tip.at, 6) + 0.4, 0.5);
    const sample = d.sample || "";
    const long = k.text(sample, x + 18, testY + 14, "yg-sub");
    long.style.fontSize = "32px";
    const breakAt = num(d.breakAt, 8), fixAt = num(d.fixAt, 10);
    write(c, long, breakAt, 1.0);
    const overflow = Math.max(80, inkWidth(sample, 32) - 400);
    const bad = k.path(c.ink.ring(x + 420 + overflow / 2, testY + 34, overflow / 2 + 26, 50), "yg-s-red");
    c.draw(bad, breakAt + 1.0, 0.6);
    const badNote = k.text("✗ " + (d.breakNote || ""), x, testY + 96, "yg-sub yg-red");
    write(c, badNote, breakAt + 1.4, 0.8);
    tl.to([long, bad, badNote], { opacity: 0, duration: 0.3 }, c.at(fixAt));
    const fixed = k.text(sample.slice(0, 24) + "…", x + 18, testY + 14, "yg-sub");
    fixed.style.fontSize = "32px";
    write(c, fixed, fixAt + 0.2, 0.6);
    write(c, k.text("✓ " + (d.fixNote || ""), x, testY + 96, "yg-sub yg-green"), fixAt + 0.6, 0.8);
    return null;
  };

  // ───────────────────────── Paper look ─────────────────────────
  // An off-white card with a soft shadow and a small tilt, a strip of tape in the accent's
  // colour family, the eyebrow in small capitals, the title in Fraunces Black and `detail`
  // as a Fraunces italic line, and an optional `label`: a tilted sticker in Virgil. Only the
  // card kinds have it (PAPER); the others keep their look. The tilt comes from the
  // graphic's ID, so a render is repeatable.

  const PAPER_CARD = "#F7F2E7";
  const PAPER_INK = "#2A211B";

  function rgbOf(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    const v = m ? parseInt(m[1], 16) : 0xF5C42C;
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  function hexOf(rgb) {
    return "#" + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  function luminance(rgb) {
    const lin = rgb.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  }
  /** The WCAG contrast of two colours, 1 to 21. */
  function contrast(a, b) {
    const la = luminance(rgbOf(a)), lb = luminance(rgbOf(b));
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  function mixed(a, b, t) { const x = rgbOf(a), y = rgbOf(b); return hexOf(x.map((v, i) => v + (y[i] - v) * t)); }

  /**
   * Pure: the Paper colours from the accent. kicker: the accent made darker until it reads
   * on the card (4.5:1 or more), because a light accent such as yellow is about 1.5:1 on
   * cream. tape: the accent made a little lighter, see-through. sticker: the accent, with
   * the ink or white on it, whichever reads better.
   */
  /** Weekly keeps its quiet cream surfaces; the recording supplies its accent. */
  function weeklyColours(accent) {
    const card = "#FBF8F1", ink = "#24342B", muted = "#626E62";
    const base = hexOf(rgbOf(accent));
    let strong = base;
    for (let t = 0.05; contrast(strong, card) < 4.5 && t <= 1.0001; t += 0.05) strong = mixed(base, ink, t);
    return { card, ink, muted, accent: strong, active: mixed(strong, card, 0.90), line: mixed(strong, card, 0.84),
      checkInk: contrast(strong, "#FFFFFF") >= 4.5 ? "#FFFFFF" : ink };
  }

  function paperColours(accent) {
    const base = hexOf(rgbOf(accent));
    let kicker = base;
    for (let t = 0.05; contrast(kicker, PAPER_CARD) < 4.5 && t <= 1.0001; t += 0.05) kicker = mixed(base, PAPER_INK, t);
    const [r, g, b] = rgbOf(mixed(base, "#FFFFFF", 0.1));
    const stickerInk = contrast(base, "#FFFFFF") >= contrast(base, PAPER_INK) ? "#FFFFFF" : PAPER_INK;
    return { card: PAPER_CARD, ink: PAPER_INK, kicker, tape: "rgba(" + r + ", " + g + ", " + b + ", 0.88)", sticker: base, stickerInk };
  }

  /** A paper card: the card with `children`, its tape, and the label sticker when there is one. */
  function paperCard(cls, children, label) {
    const card = h("div", { class: "yg-pp-card" }, children);
    const tape = h("div", { class: "yg-pp-tape" });
    const sticker = label ? h("div", { class: "yg-pp-label", text: label }) : null;
    return { wrap: h("div", { class: "yg-pp " + cls }, card, tape, sticker), card, tape, sticker };
  }
  function paperKicker(text) { return text ? h("div", { class: "yg-pp-kicker", text }) : null; }
  function paperTitle(text) { return h("div", { class: "yg-pp-title", text: text || "" }); }
  function paperDetail(text) { return text ? h("div", { class: "yg-pp-detail", text }) : null; }

  /**
   * The paper's motion: the card drops in and settles its tilt, then the tape comes in,
   * then the label pops. `tilt` (degrees, a little to the left) and the tape's angle come
   * from the graphic's ID. Times are seconds after `rel`.
   */
  function paperIn(c, paper, rel, tilt) {
    const tl = c.tl, rand = c.rand;
    const lean = -(tilt.min + (tilt.max - tilt.min) * rand());
    const tape = -2.5 - 3 * rand();
    tl.fromTo(paper.wrap, { opacity: 0 }, { opacity: 1, duration: 0.28, ease: "power1.out" }, c.at(rel));
    tl.fromTo(paper.wrap, { y: -64, rotation: lean - 6 }, { y: 0, rotation: lean, duration: 0.85, ease: "back.out(1.5)" }, c.at(rel));
    tl.fromTo(paper.tape, { opacity: 0, scale: 1.3, rotation: tape - 8 }, { opacity: 1, scale: 1, rotation: tape, duration: 0.38, ease: "power3.out" }, c.at(rel + 0.45));
    if (paper.sticker) {
      tl.fromTo(paper.sticker, { opacity: 0, scale: 0.4, rotation: -16 }, { opacity: 1, scale: 1, rotation: -4 - 2 * rand(), duration: 0.5, ease: "back.out(2.2)" }, c.at(rel + 0.8));
    }
  }

  // Cards tilt 0.8–2°, the large section card and panel card less.
  const PAPER_TILT = { card: { min: 0.8, max: 2 }, wide: { min: 0.4, max: 1 } };
  // The bar inside a section card's paper: the card is 1100 px wide (900 in a Short), so an
  // overlay card ends before the speaker's bubble in the lower right corner, as glass does.
  const PAPER_BAR = { width: 960, short: 760 };
  const PAPER = {};

  PAPER.namePlate = function (inner, p, c) {
    const paper = paperCard("yg-pp-np", [paperKicker(p.kicker), paperTitle(p.title), paperDetail(p.detail)], p.label);
    append(inner, paper.wrap);
    c.tl.fromTo(c.host, { opacity: 0 }, { opacity: 1, duration: 0.01 }, c.at(0));
    paperIn(c, paper, 0, PAPER_TILT.card);
    c.exitColumn();
  };

  PAPER.titleCard = function (inner, p, c) {
    const badges = (p.badges || []).map((b) => h("span", { class: "yg-pp-badge", text: b }));
    const foot = badges.length ? h("div", { class: "yg-pp-badges" }, badges) : null;
    const paper = paperCard("yg-pp-tc", [paperKicker(p.kicker), paperTitle(p.title), paperDetail(p.detail), foot], p.label);
    append(inner, paper.wrap);
    c.tl.fromTo(c.host, { opacity: 0 }, { opacity: 1, duration: 0.01 }, c.at(0));
    paperIn(c, paper, 0, PAPER_TILT.card);
    if (badges.length) c.pop(badges, Math.max(1.1, num(p.badgesAt, 5)), 0.15);
    c.exitColumn();
  };

  PAPER.sectionCard = function (inner, p, c) {
    const cover = coverBackground(inner, p);
    const low = cover.bg === "overlay";
    const seek = sectionBar(p, c.short ? PAPER_BAR.short : PAPER_BAR.width);
    const paper = paperCard("yg-pp-sc", [paperKicker(p.kicker), paperTitle(p.title), seek.bar], p.label);
    append(inner, h("div", { class: "yg-pp-stage" + (low ? " yg-pp-low" : "") + (c.short ? " yg-pp-short" : "") }, paper.wrap));
    c.enterCover(cover.node);
    paperIn(c, paper, 0.05, PAPER_TILT.wide);
    seek.move(c, 0.6);
    c.exitCover(cover.node, [paper.wrap]);
  };

  PAPER.panelTitle = function (inner, p, c) {
    const badges = [];
    for (let i = 1; i <= Math.min(9, num(p.count, 0)); i++) badges.push(h("span", { class: "yg-pp-count-n", text: pad2(i) }));
    const count = badges.length ? h("div", { class: "yg-pp-count" }, badges) : null;
    const paper = paperCard("yg-pp-pt", [paperKicker(p.kicker), paperTitle(p.title), paperDetail(p.detail), count], p.label);
    append(inner, paper.wrap);
    c.enterPanel();
    paperIn(c, paper, c.delayIn, PAPER_TILT.wide);
    if (badges.length) c.pop(badges, Math.max(c.delayIn + 1.1, num(p.countAt, 2)), 0.15);
    // The column cards' exit, a 0.5 s glide through a soft blur, so the card is gone by its
    // last frame; the panel's own short fade would still show it there.
    c.exitColumn();
  };

  // ───────────────────────── Timeline ─────────────────────────

  function context(tl, toTime, graphic, host, delayIn, mode, short) {
    const length = graphic.end - graphic.start;
    const at = (rel) => toTime(graphic.start + rel);
    const end = (rel) => toTime(graphic.end + rel);
    return {
      tl, host, length, at, mode, short: !!short, delayIn, ink: pen(seeded(String(graphic.id))), rand: seeded(graphic.id + ":paper"),
      // A card glides in on a long ease-out and goes out on an ease-in-out through a soft
      // blur, so neither end jumps. Column cards have no backdrop-filter, so the blur is safe.
      enterColumn() {
        tl.fromTo(host, { opacity: 0 }, { opacity: 1, duration: 0.5, ease: "power1.out" }, at(0));
        tl.fromTo(host, { x: 48 }, { x: 0, duration: 0.9, ease: "expo.out" }, at(0));
      },
      exitColumn() {
        tl.to(host, { opacity: 0, x: 28, duration: 0.5, ease: "power2.inOut" }, end(-0.5));
        tl.fromTo(host, { filter: "blur(0px)" }, { filter: "blur(6px)", duration: 0.5, ease: "power2.in", immediateRender: false }, end(-0.5));
      },
      enterPanel() { tl.fromTo(host, { opacity: 0 }, { opacity: 1, duration: 0.45, ease: "power2.out" }, at(delayIn)); },
      exitPanel() { tl.to(host, { opacity: 0, duration: 0.35, ease: "power2.in" }, end(-0.35)); },
      // A cover's shade eases in and out; its words come and go on their own, over it.
      enterCover(shade) {
        tl.fromTo(host, { opacity: 0 }, { opacity: 1, duration: 0.01 }, at(0));
        tl.fromTo(shade, { opacity: 0 }, { opacity: 1, duration: 0.5, ease: "sine.inOut" }, at(0));
      },
      exitCover(shade, parts) {
        const stagger = parts.length > 1 ? Math.min(0.03, 0.12 / (parts.length - 1)) : 0;
        tl.to(parts, { opacity: 0, y: -16, filter: "blur(10px)", duration: 0.35, ease: "power2.inOut", stagger }, end(-0.5));
        tl.to(shade, { opacity: 0, duration: 0.45, ease: "sine.inOut" }, end(-0.45));
      },
      up(targets, rel, stagger) {
        tl.fromTo(targets, { opacity: 0, y: 20, filter: "blur(6px)" },
          { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.6, ease: "power3.out", stagger: stagger || 0 }, at(rel));
      },
      pop(targets, rel, stagger) { tl.fromTo(targets, { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: 0.45, ease: "back.out(1.8)", stagger: stagger || 0 }, at(rel)); },
      grow(targets, rel) {
        if (!targets || (Array.isArray(targets) && !targets.length)) return;
        tl.fromTo(targets, { scaleX: 0 }, { scaleX: 1, duration: 0.5, ease: "power3.out" }, at(rel));
      },
      draw(path, rel, duration) {
        const length = path.getTotalLength();
        // Hidden until it starts: an undrawn stroke with round caps still shows a dot.
        tl.fromTo(path, { opacity: 0 }, { opacity: 1, duration: 0.01 }, at(rel));
        tl.fromTo(path, { strokeDasharray: length + 1, strokeDashoffset: length + 1 }, { strokeDashoffset: 0, duration, ease: "power2.inOut" }, at(rel));
      },
      along(dot, path, rel, duration) {
        const length = path.getTotalLength();
        const state = { p: 0 };
        tl.to(state, { p: 1, duration, ease: "power2.inOut", onUpdate() {
          const point = path.getPointAtLength(state.p * length);
          dot.setAttribute("cx", point.x.toFixed(2));
          dot.setAttribute("cy", point.y.toFixed(2));
        } }, at(rel));
      },
      count(node, from, to, suffix, rel, duration) {
        const state = { v: from };
        tl.to(state, { v: to, duration, ease: "power2.out", onUpdate() { node.textContent = Math.round(state.v) + suffix; } }, at(rel));
      },
    };
  }

  /** glass, ink or paper for one graphic. "mix" writes the panel kinds in ink and keeps cards
   * for the rest. A kind without the wanted look stays glass. */
  function lookOf(graphic, style) {
    const want = graphic.look || (style.look === "mix" ? (zoneOf(graphic.kind) === "panel" ? "ink" : "glass") : style.look);
    if (want === "ink" && INK[graphic.kind]) return "ink";
    if (want === "weekly" && (zoneOf(graphic.kind) === "column" || graphic.kind === "sectionCard")) return "weekly";
    return want === "paper" && PAPER[graphic.kind] ? "paper" : "glass";
  }

  let current = null;

  /**
   * Builds the graphics and the timeline. Modes:
   * - "preview": every graphic and panel; the app seeks it. No video.
   * - "unit": one graphic or one panel span, with its own time starting at 0. `origin`
   *   (seconds, default the unit's start) is the data time shown at page time 0; the app
   *   puts it on a frame, so beats land on the same frames as in the preview.
   * - "full": every graphic, plus the video move on #bg-video when the style asks for it.
   */
  function load(data, options) {
    const opts = options || {};
    const mode = opts.mode || "preview";
    const gsap = root.gsap;
    if (current) { current.tl.kill(); current.node.remove(); current = null; }

    const p = plan(data);
    const style = Object.assign({}, DEFAULT_STYLE, data.style || {});
    const short = data.layout && data.layout.canvas === "short" ? shortLayout(data.layout.panels, data.layout.drop) : null;
    const stage = short ? SHORT_STAGE : STAGE;
    setStage(stage);
    document.documentElement.style.setProperty("--yg-accent", style.accent);
    const paint = paperColours(style.accent);
    document.documentElement.style.setProperty("--yg-paper-kicker", paint.kicker);
    document.documentElement.style.setProperty("--yg-paper-tape", paint.tape);
    document.documentElement.style.setProperty("--yg-paper-sticker", paint.sticker);
    document.documentElement.style.setProperty("--yg-paper-sticker-ink", paint.stickerInk);
    const edge = Math.max(0, Math.min(400, num(style.edge, 170)));
    document.documentElement.style.setProperty("--yg-edge", edge + "px");
    const panelOffset = style.panel === "shade" ? Math.max(0, edge - PANEL_PAD) : 0;
    const rate = parseRate(data.fps);

    let shift = 0, items = p.items, spans = p.spans;
    if (mode === "unit") {
      const unit = p.units.find((u) => u.id === opts.unit);
      if (!unit) throw new Error("Unknown unit: " + opts.unit);
      shift = typeof opts.origin === "number" ? opts.origin : unit.start;
      items = unit.kind === "panel" ? [] : p.items.filter((g) => g.id === unit.id);
      spans = unit.kind === "panel" ? p.spans.filter((s) => s.id === unit.id) : [];
    }
    const toTime = (seconds) => Math.max(0, Math.round((seconds - shift) * rate) / rate);

    const container = h("div", { id: "yg-root" });
    (document.getElementById("stage") || document.body).appendChild(container);
    const tl = gsap.timeline({ paused: true });

    const placement = short ? "short-" + short.panels : style.moveVideo ? "move" : "stay";
    const byID = new Map(p.items.map((g) => [g.id, g]));
    for (const span of spans) {
      const inkSpan = span.items.every((id) => lookOf(byID.get(id), style) === "ink");
      if (inkSpan) {
        const veil = h("div", { class: "yg-veil " + placement });
        if (short && short.panels === "sheet" && short.drop) veil.style.top = short.drop + "px";
        if (short && short.panels === "split") append(veil, splitFrame(short));
        append(container, veil);
        tl.fromTo(veil, { opacity: 0 }, { opacity: 1, duration: PANEL_SLIDE, ease: "power2.out" }, toTime(span.start));
        tl.to(veil, { opacity: 0, duration: PANEL_SLIDE, ease: "power2.in" }, toTime(span.end));
        continue;
      }
      const bg = h("div", { class: "yg-panel-bg " + (style.panel === "solid" ? "solid" : "shade") + " " + placement });
      if (short && short.panels === "sheet" && short.drop) { bg.style.top = short.sheetTop + "px"; bg.style.height = (SHORT_STAGE.height - short.sheetTop) + "px"; }
      if (short && short.panels === "split") append(bg, splitFrame(short));
      append(container, bg);
      if (short) {
        // A Short's sheet rises from the bottom; the full shade and the split fade in.
        const rise = short.panels === "sheet" ? 160 : 0;
        tl.fromTo(bg, { opacity: 0, y: rise }, { opacity: 1, y: 0, duration: PANEL_SLIDE, ease: "power3.out" }, toTime(span.start));
        tl.to(bg, { opacity: 0, y: rise, duration: PANEL_SLIDE, ease: "power3.in" }, toTime(span.end));
      } else if (style.panel === "solid" && style.moveVideo) {
        tl.fromTo(bg, { opacity: 1, x: 960 }, { x: 0, duration: PANEL_SLIDE, ease: smooth }, toTime(span.start));
        tl.to(bg, { x: 960, duration: PANEL_SLIDE, ease: smooth }, toTime(span.end));
      } else {
        tl.fromTo(bg, { opacity: 0, x: 160 }, { opacity: 1, x: 0, duration: PANEL_SLIDE, ease: "power3.out" }, toTime(span.start));
        tl.to(bg, { opacity: 0, x: 160, duration: PANEL_SLIDE, ease: "power3.in" }, toTime(span.end));
      }
    }

    if (mode === "full" && style.moveVideo && !short) {
      // The video moves aside; a blurred copy fills the space it leaves, and its right
      // edge fades into that copy. In the app these three are native (see the plan).
      const video = document.getElementById("bg-video");
      const fill = document.getElementById("bg-fill");
      p.spans.forEach((span, i) => {
        if (!video) return;
        const first = i === 0;
        tl.fromTo(video, { x: 0 }, { x: -VIDEO_SHIFT, duration: PANEL_SLIDE, ease: smooth, immediateRender: first }, toTime(span.start));
        tl.to(video, { x: 0, duration: PANEL_SLIDE, ease: smooth }, toTime(span.end));
        tl.fromTo(video, { "--yg-fade": "1920px" }, { "--yg-fade": "1700px", duration: PANEL_SLIDE, ease: "none", immediateRender: first }, toTime(span.start));
        tl.to(video, { "--yg-fade": "1920px", duration: PANEL_SLIDE, ease: "none" }, toTime(span.end));
        if (fill) {
          tl.fromTo(fill, { opacity: 0 }, { opacity: 1, duration: PANEL_SLIDE, ease: "power2.out", immediateRender: first }, toTime(span.start));
          tl.to(fill, { opacity: 0, duration: PANEL_SLIDE, ease: "power2.in" }, toTime(span.end));
        }
      });
    }

    const screen = p.items.find((g) => g.kind === "endScreen");
    if (mode === "full" && screen && !short) {
      // The end screen: the video moves into the speaker's frame over the blurred copy.
      const video = document.getElementById("bg-video");
      const fill = document.getElementById("bg-fill");
      const f = endLayout(screen.props).frame;
      if (video) {
        tl.fromTo(video, { x: 0, y: 0, scale: 1, transformOrigin: "0 0" },
          { x: f.x, y: f.y, scale: f.w / 1920, transformOrigin: "0 0", duration: PANEL_SLIDE, ease: smooth, immediateRender: false }, toTime(screen.start));
      }
      if (fill) tl.fromTo(fill, { opacity: 0 }, { opacity: 1, duration: PANEL_SLIDE, ease: "power2.out", immediateRender: false }, toTime(screen.start));
    }

    const firstInSpan = new Set(p.spans.map((s) => s.items[0]));
    const places = {};
    for (const graphic of items) {
      const zone = zoneOf(graphic.kind);
      if (short && zone === "screen") continue;   // Shorts have no end screen
      let rect = zone === "column" ? COLUMN : zone === "screen" ? STAGE : zone === "cover" ? (short ? SHORT_STAGE : STAGE)
        : (style.moveVideo ? PANEL_MOVE : PANEL_STAY);
      let scaled = null;
      if (zone === "speaker") {
        // A point on the canvas, the Short's as well: the badge's own size comes from its chips.
        const spot = logoSpot(graphic.props, short);
        rect = { left: spot.x, top: spot.y, width: 0, height: 0 };
      } else if (short && zone !== "cover") {
        // The template's zone, scaled into the Short's own zone for it.
        const z = zone === "column" ? short.column : short.panel;
        const size = zone === "column" ? COLUMN : PANEL_MOVE;
        rect = { left: z.x, top: z.y, width: size.width * z.scale, height: size.height * z.scale };
        scaled = { width: size.width, height: size.height, scale: z.scale };
      }
      const look = lookOf(graphic, style);
      const host = h("div", { class: "yg-host yg-kind-" + graphic.kind + (look === "weekly" ? " yg-weekly" : ""), "data-graphic-id": graphic.id,
        style: "left:" + rect.left + "px;top:" + rect.top + "px;width:" + rect.width + "px;height:" + rect.height + "px;" });
      if (look === "weekly") {
        const colours = weeklyColours(style.accent);
        for (const key of Object.keys(colours)) host.style.setProperty("--weekly-" + key, colours[key]);
        host.style.setProperty("--yg-accent", colours.accent);
        host.style.setProperty("--yg-text", colours.ink);
        host.style.setProperty("--yg-muted", colours.muted);
        host.style.setProperty("--yg-panel", colours.card);
        host.style.setProperty("--yg-line", colours.line);
      }
      const inner = h("div", { class: "yg-inner" + (zone === "panel" && !style.moveVideo && !short ? " yg-scaled" : "") });
      if (scaled) {
        inner.style.width = scaled.width + "px"; inner.style.height = scaled.height + "px";
        inner.style.transformOrigin = "0 0"; inner.style.transform = "scale(" + scaled.scale + ")";
      } else if (zone === "panel" && style.moveVideo && panelOffset && look !== "ink") inner.style.transform = "translateX(" + panelOffset + "px)";
      append(host, inner);
      // The place carries the owner's move and scale; the host keeps the template's own
      // motion, so the two never fight over one transform. Between them, the style's size.
      const place = h("div", { class: "yg-place" });
      place.style.transformOrigin = rect.left + "px " + rect.top + "px";
      const own = ownMove(graphic.transform);
      setPlace(place, own);
      const grow = sizeOf(zone, style, short);
      if (grow > 1) {
        const anchor = SIZE_ANCHOR[zone];
        const sized = h("div", { class: "yg-place yg-sized" });
        sized.style.transformOrigin = anchor.x + "px " + anchor.y + "px";
        sized.style.transform = "scale(" + grow + ")";
        append(sized, host);
        append(place, sized);
      } else {
        append(place, host);
      }
      append(container, place);
      places[graphic.id] = { place, host, rect, graphic, own, clear: null };
      const delayIn = zone === "panel" && firstInSpan.has(graphic.id) ? 0.3 : 0;
      const mosaicVariant=["paperStory","inkStory","collaborativeCursor","frameHeading","screenshotCorners","mosaicBreak","asideCaption","walkbyCounter","mosaicScreens","mosaicAssets","wordMosaicIntro","wordMosaicOutro","mosaicBookend"].includes((graphic.props||{}).variant);
      (mosaicVariant ? KINDS : look === "ink" ? INK : look === "paper" ? PAPER : KINDS)[graphic.kind](inner, graphic.props || {}, context(tl, toTime, graphic, host, delayIn, mode, short));
    }

    current = { tl, node: container, plan: p, places, shift, stage, short };
    settleClear();
    settleClearLater(container);
    root.__timelines = root.__timelines || {};
    root.__timelines[opts.compositionId || "yam-graphics"] = tl;
    return tl;
  }

  /** The light frame round the picture in a Short's split layout: an outer shadow only. */
  function splitFrame(short) {
    const f = short.splitFrame;
    return h("div", { class: "yg-split-frame", style: "left:" + f.x + "px;top:" + f.y + "px;width:" + f.w + "px;height:" + f.h + "px;" });
  }

  /** Sizes the page and the stage for a canvas: 1920×1080, or a Short's 1080×1920. */
  function setStage(size) {
    const root = document.documentElement;
    root.style.setProperty("--yg-w", size.width + "px");
    root.style.setProperty("--yg-h", size.height + "px");
  }

  /** The design canvas the graphics are on now. */
  function stageSize() { return current ? { width: current.stage.width, height: current.stage.height } : { width: STAGE.width, height: STAGE.height }; }

  // ───────────────────────── Captions (a Short's Preview) ─────────────────────────
  // The app lays a Short's captions out (lines, size, where each one's bottom sits) and
  // the export burns the same with libass. Here they are drawn for the Preview only.

  let captionList = null;
  let captionNode = null;
  /** {size, outline, left, right, items: [{start, end, lines, bottom}]}, or null for none. */
  function captions(data) {
    captionList = data && Array.isArray(data.items) ? data : null;
    if (!captionNode) {
      captionNode = h("div", { id: "yg-captions" });
      (document.getElementById("stage") || document.body).appendChild(captionNode);
    }
    captionNode.textContent = "";
    captionNode.dataset.shown = "";
    if (current) showCaption(current.tl.time() + current.shift);
  }
  function showCaption(time) {
    if (!captionNode) return;
    const found = captionList ? captionList.items.find((c) => time >= c.start && time < c.end) : null;
    const key = found ? found.start + ":" + found.bottom + ":" + found.lines.join("|") : "";
    if (captionNode.dataset.shown === key) return;
    captionNode.dataset.shown = key;
    captionNode.textContent = "";
    if (!found) return;
    // libass's line ends 0.236 em under the baseline, a 1.18 em CSS line 0.32 em under it.
    const box = h("div", { class: "yg-cap", style: "bottom:" + (stageSize().height - found.bottom - 0.084 * captionList.size) + "px;font-size:" + captionList.size +
      "px;-webkit-text-stroke-width:" + (2 * captionList.outline) + "px;left:" + num(captionList.left, 40) + "px;right:" + num(captionList.right, 40) + "px;" });
    found.lines.forEach((line, i) => { if (i) append(box, h("br")); append(box, line); });
    append(captionNode, box);
  }

  /** A graphic's move and scale on the picture: `transform` {x, y, scale} in design
   * pixels, scaled from the top-left corner of the graphic's zone. */
  function setPlace(place, transform) {
    const x = num(transform && transform.x, 0), y = num(transform && transform.y, 0), s = num(transform && transform.scale, 1);
    place.style.transform = x || y || s !== 1 ? "translate(" + x + "px," + y + "px) scale(" + s + ")" : "";
  }

  /** Moves and scales graphics without rebuilding them: {id: transform or null}. Null (or
   * no move at all) gives the graphic back its place clear of the bubble, if it has one. */
  function place(transforms) {
    if (!current) return;
    for (const id in transforms) {
      const entry = current.places[id];
      if (!entry) continue;
      entry.own = ownMove(transforms[id]);
      setPlace(entry.place, entry.own || entry.clear);
    }
  }

  /** The owner's move and scale, or null when it leaves the graphic where it is. */
  function ownMove(transform) {
    if (!transform) return null;
    const x = num(transform.x, 0), y = num(transform.y, 0), s = num(transform.scale, 1);
    return x || y || s !== 1 ? { x, y, scale: s } : null;
  }

  // ───────────────────────── Clear of the bubble ─────────────────────────

  /**
   * In the Screen layout the speaker is a small picture in a corner, the bubble, and no
   * card may cover the face in it (Sources/BubbleClear.swift). The app gives a column card
   * `clear` {x, y, w, h, side}: the bubble's box in design pixels while the bubble shows
   * with the card. When the card's drawn box meets it, the card moves below the bubble
   * (side "below") or above it ("above"), CLEAR_GAP from it. When that leaves the safe area,
   * it moves beside the bubble, towards the middle of the frame; when neither fits, as far
   * as the safe area lets it go the first way. The owner's own move and scale win.
   */
  const CLEAR_GAP = 24;
  const CLEAR_SAFE = { left: 96, top: 54, right: 1824, bottom: 1026 };

  /** Pure: the move {x, y} that takes `box` {x, y, w, h} clear of `clear`, or null when
   * the two do not meet. The app runs it in JavaScriptCore for its checks. */
  function clearMove(box, clear) {
    const b = clear;
    if (!(box.x < b.x + b.w && b.x < box.x + box.w && box.y < b.y + b.h && b.y < box.y + box.h)) return null;
    const down = b.side !== "above";
    const dy = down ? b.y + b.h + CLEAR_GAP - box.y : b.y - CLEAR_GAP - (box.y + box.h);
    if (box.y + dy >= CLEAR_SAFE.top && box.y + box.h + dy <= CLEAR_SAFE.bottom) return { x: 0, y: Math.round(dy) };
    const toLeft = b.x + b.w / 2 > STAGE.width / 2;
    const dx = toLeft ? b.x - CLEAR_GAP - (box.x + box.w) : b.x + b.w + CLEAR_GAP - box.x;
    if (box.x + dx >= CLEAR_SAFE.left && box.x + box.w + dx <= CLEAR_SAFE.right) return { x: Math.round(dx), y: 0 };
    const room = down ? Math.max(0, CLEAR_SAFE.bottom - (box.y + box.h)) : Math.min(0, CLEAR_SAFE.top - box.y);
    return { x: 0, y: Math.round(down ? Math.min(dy, room) : Math.max(dy, room)) };
  }

  /** A column card's `clear` box, checked, or null. Shorts have no bubble of this kind. */
  function clearOf(graphic, short) {
    const c = graphic.props && graphic.props.clear;
    if (short || !c || zoneOf(graphic.kind) !== "column") return null;
    const x = num(c.x, NaN), y = num(c.y, NaN), w = num(c.w, NaN), h = num(c.h, NaN);
    if (!(isFinite(x) && isFinite(y) && w > 0 && h > 0)) return null;
    return { x, y, w, h, side: c.side === "above" ? "above" : "below" };
  }

  /**
   * Measures each card that has a `clear` box once it has fully come in, without any move,
   * and moves it clear of the bubble unless the owner has moved it. The playhead is put back
   * afterwards. Runs when the graphics are built, and again when the fonts and the images
   * are in, since text and pictures change a card's size.
   */
  function settleClear() {
    if (!current) return;
    const tl = current.tl, now = tl.time();
    let measured = false;
    for (const id in current.places) {
      const entry = current.places[id], clear = clearOf(entry.graphic, current.short);
      if (!clear) continue;
      const g = entry.graphic;
      entry.place.style.transform = "";
      tl.time(Math.max(0, Math.max(g.start, g.end - 0.5) - current.shift), false);
      const box = drawnBox(entry);
      entry.clear = box ? clearMove(box, clear) : null;
      measured = true;
    }
    if (!measured) return;
    tl.time(now, false);
    for (const id in current.places) {
      const entry = current.places[id];
      setPlace(entry.place, entry.own || entry.clear);
    }
  }

  /** Measures the cards again once the fonts and each picture in a card with `clear` are in. */
  function settleClearLater(container) {
    if (!current || !Object.keys(current.places).some((id) => clearOf(current.places[id].graphic, current.short))) return;
    const built = current;
    const again = () => { if (current === built) settleClear(); };
    if (typeof document !== "undefined" && document.fonts && document.fonts.ready) document.fonts.ready.then(again);
    for (const img of container.querySelectorAll("img")) {
      if (!img.complete) img.addEventListener("load", again, { once: true });
    }
  }

  // What a graphic draws: SVG shapes, images, boxes with a fill or a border, and text,
  // measured tightly. Containers that only hold others add nothing of their own.
  function paintedRects(el) {
    if (el instanceof SVGElement) {
      if (el.tagName === "svg" || el.tagName === "g" || el.tagName === "defs") return [];
      return [el.getBoundingClientRect()];
    }
    if (el.tagName === "IMG") return [el.getBoundingClientRect()];
    const cs = getComputedStyle(el);
    const fill = cs.backgroundImage !== "none" || !/^(transparent|rgba\(\d+, \d+, \d+, 0\))$/.test(cs.backgroundColor);
    const border = ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(cs["border" + side + "Width"]) > 0);
    if (fill || border) return [el.getBoundingClientRect()];
    const rects = [];
    for (const node of el.childNodes) {
      if (node.nodeType !== 3 || !node.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNode(node);
      rects.push(range.getBoundingClientRect());
    }
    return rects;
  }
  function shows(el, host) {
    for (let node = el; node; node = node.parentElement) {
      const cs = getComputedStyle(node);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.02) return false;
      if (node === host) return true;
    }
    return true;
  }
  /** The box a graphic draws now, in design pixels, or null when nothing of it shows. */
  function drawnBox(entry) {
    const stage = document.getElementById("stage") || document.body;
    const sr = stage.getBoundingClientRect();
    const k = sr.width / stageSize().width || 1;
    if (!shows(entry.host, entry.host)) return null;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const el of entry.host.querySelectorAll("*")) {
      if (!shows(el, entry.host)) continue;
      for (const r of paintedRects(el)) {
        if (r.width <= 0 && r.height <= 0) continue;
        left = Math.min(left, r.left); top = Math.min(top, r.top);
        right = Math.max(right, r.right); bottom = Math.max(bottom, r.bottom);
      }
    }
    if (!(right > left && bottom > top)) return null;
    return { x: (left - sr.left) / k, y: (top - sr.top) / k, w: (right - left) / k, h: (bottom - top) / k };
  }

  /** Each graphic's box once it has fully come in (half a second before it ends), without
   * its own move and scale, the point its scale works from, and its move clear of the
   * bubble when it has one: {id: {x, y, w, h, ox, oy, cx?, cy?}}. The playhead is put back
   * afterwards. */
  function bounds() {
    if (!current) return {};
    settleClear();
    const tl = current.tl, now = tl.time(), out = {};
    for (const id in current.places) {
      const entry = current.places[id], g = entry.graphic;
      const saved = entry.place.style.transform;
      entry.place.style.transform = "";
      tl.time(Math.max(0, Math.max(g.start, g.end - 0.5) - current.shift), false);
      const box = drawnBox(entry);
      entry.place.style.transform = saved;
      if (box) out[id] = Object.assign(box, { ox: entry.rect.left, oy: entry.rect.top }, entry.clear ? { cx: entry.clear.x, cy: entry.clear.y } : {});
    }
    tl.time(now, false);
    return out;
  }

  /** The graphics showing now, as drawn, move and scale included: {id: {x, y, w, h}}. */
  function boxes() {
    if (!current) return {};
    const out = {};
    for (const id in current.places) {
      const box = drawnBox(current.places[id]);
      if (box) out[id] = box;
    }
    return out;
  }

  // ───────────────────────── Thumbnail ─────────────────────────

  const SVG_NS = "http://www.w3.org/2000/svg";
  /** A white outline round whatever it filters: the alpha, grown by `width` px, filled white, under it. */
  function outlineFilter(width) {
    const radius = Math.max(1, Math.min(16, num(width, 9)));
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", "0"); svg.setAttribute("height", "0");
    svg.style.position = "absolute";
    const filter = document.createElementNS(SVG_NS, "filter");
    const attrs = { id: "yg-outline", x: "-5%", y: "-5%", width: "110%", height: "110%" };
    for (const key in attrs) filter.setAttribute(key, attrs[key]);
    const steps = [
      ["feMorphology", { in: "SourceAlpha", operator: "dilate", radius: String(radius), result: "dilated" }],
      ["feGaussianBlur", { in: "dilated", stdDeviation: String(Math.min(1.4, radius * 0.3)), result: "grown" }],
      ["feFlood", { "flood-color": "#ffffff", result: "white" }],
      ["feComposite", { in: "white", in2: "grown", operator: "in", result: "ring" }],
    ];
    for (const [tag, values] of steps) {
      const node = document.createElementNS(SVG_NS, tag);
      for (const key in values) node.setAttribute(key, values[key]);
      filter.appendChild(node);
    }
    const merge = document.createElementNS(SVG_NS, "feMerge");
    for (const name of ["ring", "SourceGraphic"]) {
      const node = document.createElementNS(SVG_NS, "feMergeNode");
      node.setAttribute("in", name);
      merge.appendChild(node);
    }
    filter.appendChild(merge);
    svg.appendChild(filter);
    return svg;
  }

  /** Lines of the title; words between asterisks take the accent colour (or its band, with highlight). Text only. */
  function accented(node, text) {
    String(text).split("\n").slice(0, 3).forEach((line, index) => {
      if (index > 0) node.appendChild(document.createElement("br"));
      line.split("*").forEach((part, i) => {
        if (!part) return;
        node.appendChild(i % 2 ? h("em", { text: part }) : document.createTextNode(part));
      });
    });
  }

  /** The largest title size, from 170 px down, at which the text column holds everything. */
  function fitTitle(title, column) {
    for (let size = 170; size >= 56; size -= 4) {
      title.style.fontSize = size + "px";
      if (column.scrollHeight <= column.clientHeight + 1 && title.scrollWidth <= title.clientWidth + 1) return size;
    }
    return 56;
  }

  /**
   * Moves the cut-out speaker clear of the title column (tag, title lines and picture):
   * each band of the speaker's outline keeps clear of the text beside it, so wide
   * shoulders below the title do not push the head away. The speaker moves as little as
   * possible toward the far side, and gets smaller (never past `zoom`, growing from the
   * bottom of their box) when the head would leave the picture. Returns the scale.
   */
  function placeClear(root, cut, column, speaker, head, bands, zoom, textOnLeft, smallest) {
    const stage = root.getBoundingClientRect();
    const k = 1920 / (stage.width || 1920);
    const text = [];
    const add = (r) => {
      if (r.width <= 0 || r.height <= 0) return;
      text.push({ x0: (r.left - stage.left) * k, x1: (r.right - stage.left) * k, y0: (r.top - stage.top) * k, y1: (r.bottom - stage.top) * k });
    };
    for (const node of column.children) {
      if (node.classList.contains("yg-thumb-title")) {
        const range = document.createRange();
        range.selectNodeContents(node);
        Array.from(range.getClientRects()).forEach(add);
      } else add(node.getBoundingClientRect());
    }
    const gapX = 56, gapY = 24, margin = 40;
    const box = { x: num(speaker.x, 0), y: num(speaker.y, 0), w: num(speaker.w, 1920), h: num(speaker.h, 1080) };
    const ox = box.x + box.w / 2, oy = box.y + box.h;
    const map = (r, s) => ({ x0: ox + (num(r.x, 0) - ox) * s, x1: ox + (num(r.x, 0) + num(r.w, 0) - ox) * s,
                             y0: oy + (num(r.y, 0) - oy) * s, y1: oy + (num(r.y, 0) + num(r.h, 0) - oy) * s });
    const parts = bands && bands.length ? bands : [box];
    const top = head || box;
    // For a scale: the smallest move (toward the far side) that clears the text, and the
    // largest that keeps the head inside the picture.
    const limits = (s) => {
      let need = textOnLeft ? -Infinity : Infinity;
      for (const part of parts) {
        const q = map(part, s);
        for (const t of text) {
          if (q.y1 <= t.y0 - gapY || q.y0 >= t.y1 + gapY) continue;
          need = textOnLeft ? Math.max(need, t.x1 + gapX - q.x0) : Math.min(need, t.x0 - gapX - q.x1);
        }
      }
      const h = map(top, s);
      return textOnLeft ? { low: need, high: 1920 - margin - h.x1 } : { low: margin - h.x0, high: need };
    };
    let s = zoom, found = limits(s);
    for (let next = zoom; next >= (smallest || 0.4) && found.low > found.high; next -= 0.02) { s = next; found = limits(s); }
    let tx = textOnLeft ? Math.max(found.low, Math.min(0, found.high)) : Math.min(found.high, Math.max(0, found.low));
    if (!isFinite(tx)) tx = 0;
    cut.style.transform = "translateX(" + tx.toFixed(1) + "px) scale(" + s.toFixed(4) + ")";
    return s;
  }

  /**
   * Draws the picture beside the title `imageSize` (1 to 1.6) times its usual size: at
   * most 520×340 and never larger than the file. The title then fits what is left.
   */
  function sizePicture(img, imageSize) {
    const k = Math.max(1, Math.min(1.6, num(imageSize, 1)));
    if (!img || k === 1 || !img.naturalWidth || !img.naturalHeight) return;
    const f = k * Math.min(1, 520 / img.naturalWidth, 340 / img.naturalHeight);
    img.style.maxWidth = "none"; img.style.maxHeight = "none";
    img.style.width = (img.naturalWidth * f).toFixed(1) + "px";
    img.style.height = (img.naturalHeight * f).toFixed(1) + "px";
  }

  /**
   * A YouTube thumbnail on the stage (drawn at 1280×720): the frame, the speaker cut out
   * and outlined, a big title with *accent* words, a tag, and a photo. Resolves with the
   * title's size once the pictures have loaded and the title fits.
   */
  function thumbnail(data) {
    if (current) { current.tl.kill(); current.node.remove(); current = null; }
    setStage(STAGE);
    const old = document.getElementById("yg-thumb");
    if (old) old.remove();
    const d = data || {};
    if(d.place === "mosaic") {
      const root=h("div",{id:"yg-thumb","data-mosaic":"true",style:"position:absolute;inset:0;background:#101412;overflow:hidden;"});
      const vocab=["DESIGN","BUILD","SHIP","YAMDRIVE","APP STORE","PRODUCT","MOBILE","FINTECH","LEARN","PORTFOLIO","HYPERFRAMES","TEAM"];
      for(let row=0;row<26;row++){
        const line=h("div",{"aria-hidden":"true",text:Array.from({length:24},(_,i)=>vocab[(i*5+row*7)%vocab.length]).join("  "),style:"position:absolute;left:"+(-100-(row%4)*73)+"px;top:"+(row*45-20)+"px;font:24px Menlo,monospace;white-space:nowrap;color:#344238;"});append(root,line);
      }
      append(root,h("div",{style:"position:absolute;inset:0;background:radial-gradient(ellipse at 23% 66%,rgba(113,148,66,.38),transparent 53%);"}));
      const portrait=h("img",{src:d.cutout||d.frame,alt:"Yamparala Rahul",style:"position:absolute;left:0;top:0;width:1920px;height:1080px;max-width:none;transform-origin:0 0;"});append(root,portrait);
      const text=h("div",{style:"position:absolute;left:650px;top:190px;width:900px;"});
      append(text,h("div",{class:"yg-mosaic-tag",text:d.tag||"WEEK 3 UPDATE",style:"display:table;background:#203329;color:#d7ef63;padding:12px 18px;font:500 38px Menlo,monospace;margin-bottom:48px;"}));
      String(d.title||"MY APP\nIS LIVE").split("\n").forEach((line,row)=>{
        const strip=h("div",{style:"display:flex;gap:8px;margin-bottom:9px;"});
        line.split(/\s+/).filter(Boolean).forEach((word,i)=>append(strip,h("span",{class:"yg-mosaic-word",text:word,style:"display:block;padding:12px 18px;background:"+(row?"#d7ef63":"#f2eddf")+";color:#101412;font:700 128px/1.06 Menlo,monospace;white-space:nowrap;"})));append(text,strip);
      });
      const proof=h("div",{style:"display:flex;gap:22px;align-items:center;margin-top:56px;background:#101412;padding:12px 16px;width:max-content;"});
      if(d.image)append(proof,h("img",{src:d.image,alt:"YamDrive",style:"width:138px;height:138px;object-fit:contain;"}));
      append(proof,h("div",{text:"ON THE APP STORE",style:"max-width:550px;font:500 34px/1.4 Menlo,monospace;color:#f2eddf;"}));append(text,proof);append(root,text);
      [[620,150,"#d7ef63"],[1850,150,"#203329"],[620,920,"#203329"],[1850,920,"#d7ef63"]].forEach(([x,y,color])=>append(root,h("div",{style:"position:absolute;left:"+x+"px;top:"+y+"px;width:32px;height:32px;background:"+color+";"})));
      append(document.getElementById("stage")||document.body,root);
      const box=d.head||d.speaker||{x:600,y:100,w:600,h:600};
      const scale=Math.min(2.4,340/Math.max(1,box.h));
      portrait.style.transform="translate("+(300-(box.x+box.w/2)*scale)+"px,"+(200-box.y*scale)+"px) scale("+scale+")";
      if((d.icons||[])[0])append(root,h("img",{src:d.icons[0],alt:"YamDrive on the App Store",style:"position:absolute;left:1510px;top:170px;width:335px;height:760px;object-fit:contain;"}));
      return Promise.all(Array.from(root.querySelectorAll("img")).map(img=>img.decode?img.decode().catch(()=>null):Promise.resolve())).then(()=>document.fonts.ready).then(()=>156);
    }
    document.documentElement.style.setProperty("--yg-accent", d.accent || DEFAULT_STYLE.accent);
    const root = h("div", { id: "yg-thumb", class: "yg-thumb bg-" + (d.background || "dim") + " side-" + (d.side === "left" ? "left" : "right")
      + (d.highlight ? " highlight" : "") + (d.accentFont === "serif" ? " accent-serif" : "") });
    if (d.place === "center") root.classList.add("yg-thumb-center");
    const pictures = [];
    const picture = (src, cls) => { const img = h("img", { class: cls, src, alt: "" }); pictures.push(img); return img; };
    append(root, outlineFilter(d.outlineWidth));
    if (d.frame) append(root, picture(d.frame, "yg-thumb-bg"));
    const frost = (d.background === "frost" || d.background === "shade") && d.frame;
    // The white frost: a blurred copy of the frame under a white wash, faded out toward the speaker.
    if (d.background === "frost" && d.frame) {
      const layer = h("div", { class: "yg-thumb-frost" });
      append(layer, picture(d.frame, "yg-thumb-frost-bg"));
      append(root, layer);
    }
    // The dark frost: the blur and the dark grow from the speaker toward the title, with no
    // edge: three copies of the frame, each more blurred and shown further toward the
    // title side, then a dark gradient over all of it.
    if (d.background === "shade" && d.frame) {
      [1, 2, 3].forEach((level) => {
        const layer = h("div", { class: "yg-thumb-shade l" + level });
        append(layer, picture(d.frame, "yg-thumb-frost-bg"));
        append(root, layer);
      });
      append(root, h("div", { class: "yg-thumb-shade-dark" }));
    }
    append(root, h("div", { class: "yg-thumb-scrim" }));
    if (d.cutout) {
      const speaker = d.speaker || { x: 0, y: 0, w: 1920, h: 1080 };
      const cut = picture(d.cutout, "yg-thumb-cut" + (d.outline ? " outlined" : ""));
      const zoom = Math.max(1, Math.min(1.6, num(d.zoom, 1)));
      cut.style.transformOrigin = (num(speaker.x, 0) + num(speaker.w, 1920) / 2) + "px " + (num(speaker.y, 0) + num(speaker.h, 1080)) + "px";
      if (zoom !== 1) cut.style.transform = "scale(" + zoom + ")";
      // Vivid: stronger colours on the speaker alone (1 as recorded, up to 1.4).
      const vivid = Math.max(1, Math.min(1.4, num(d.vivid, 1)));
      if (vivid > 1) {
        cut.style.filter = "saturate(" + vivid + ") contrast(" + (1 + (vivid - 1) / 4).toFixed(3) + ")"
          + (d.outline ? " url(#yg-outline)" : "") + " drop-shadow(0 18px 40px rgba(0, 0, 0, 0.5))";
      }
      append(root, cut);
    }
    const column = h("div", { class: "yg-thumb-text" });
    if (d.tag) append(column, h("div", { class: "yg-thumb-tag", text: d.tag }));
    const title = h("div", { class: "yg-thumb-title" });
    if (d.place === "center") {
      String(d.title || "").replace(/\*/g, "").split(/\s+/).filter(Boolean).forEach((word, i) => {
        const span = h("span", {class: "yg-thumb-depth-word " + (i % 2 ? "depth-right" : "depth-left"), text: word});
        append(title, span);
      });
    } else accented(title, d.title || "");
    append(column, title);
    if (d.image) append(column, picture(d.image, "yg-thumb-image"));
    append(root, column);
    if (d.place === "center" && Array.isArray(d.icons)) {
      const spots = [[180, 390, -12, 210], [1480, 380, 12, 230], [90, 760, -8, 170], [1620, 790, 9, 180], [430, 850, 7, 140], [1370, 850, -7, 145]];
      d.icons.slice(0, 6).forEach((src, i) => {
        const icon = picture(src, "yg-thumb-orbit-icon");
        if (/\.svg(?:$|[?#])/i.test(src)) { icon.style.background = "#f8f8f4"; icon.style.padding = "22px"; }
        const spot = spots[i];
        Object.assign(icon.style, { left: spot[0] + "px", top: spot[1] + "px", width: spot[3] + "px", height: spot[3] + "px", transform: "perspective(900px) rotateY(" + (i % 2 ? -12 : 12) + "deg) rotateX(8deg) rotate(" + spot[2] + "deg)" });
        append(root, icon);
      });
    }
    append(document.getElementById("stage") || document.body, root);
    const loaded = pictures.map((img) => (img.decode ? img.decode().catch(() => null) : Promise.resolve()));
    return Promise.all(loaded).then(() => document.fonts.ready).then(() => {
      sizePicture(root.querySelector(".yg-thumb-image"), d.imageSize);
      const size = d.place === "center" ? 270 : fitTitle(title, column);
      if (d.place === "center") title.style.fontSize = size + "px";
      const cut = root.querySelector(".yg-thumb-cut");
      if (d.place === "center" && cut) {
        const box = d.head || d.speaker || {x: 610, y: 100, w: 700, h: 600};
        const zoom = Math.max(1, Math.min(1.6, num(d.zoom, 1)));
        const scale = Math.min(1.7, 300 / Math.max(1, box.h)) * zoom;
        const x = 960 - (box.x + box.w / 2) * scale;
        const y = 260 - box.y * scale;
        cut.style.transformOrigin = "0 0";
        cut.style.transform = "translate(" + x + "px," + y + "px) scale(" + scale + ")";
      }
      if (d.place === "clear" && cut) {
        const zoom = Math.max(1, Math.min(1.6, num(d.zoom, 1)));
        // Under the frost the frame moves with the speaker, so it may not get smaller than the picture.
        placeClear(root, cut, column, d.speaker || { x: 0, y: 0, w: 1920, h: 1080 }, d.head, d.bands, zoom, d.side === "left", frost ? 1 : 0.4);
      }
      if (frost && cut) {
        root.querySelectorAll(".yg-thumb-bg, .yg-thumb-frost-bg").forEach((img) => {
          img.style.transformOrigin = cut.style.transformOrigin;
          img.style.transform = cut.style.transform;
        });
      }
      return size;
    });
  }

  /** A computed CSS colour as #RRGGBB; null when it is mostly see-through. */
  function hexColour(css) {
    const found = String(css || "").match(/rgba?\(([^)]+)\)/);
    if (!found) return null;
    const parts = found[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat);
    if (parts.length < 3 || (parts.length > 3 && parts[3] < 0.5)) return null;
    return "#" + parts.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase();
  }

  /** A node's own band of colour (a background colour, or a one-colour gradient, as the highlight draws it), as #RRGGBB. */
  function bandColour(style) {
    const solid = hexColour(style.backgroundColor);
    if (solid) return solid;
    const image = String(style.backgroundImage || "");
    return image.indexOf("gradient") >= 0 ? hexColour(image) : null;
  }

  /**
   * What the drawn thumbnail shows, in stage pixels (1920×1080), for the app's phone check:
   * each run of words (the tag, plain title words, accent words) with its boxes (one for
   * each line), letter size and colours (`background` only when the run has its own band),
   * the picture's box, the speaker's move (scale about the origin, then shift in x), and
   * whether the frame shows sharp behind it (not hidden or blurred). Null before
   * `thumbnail(data)`.
   */
  function thumbnailLayout() {
    const root = document.getElementById("yg-thumb");
    if (!root) return null;
    const stage = root.getBoundingClientRect();
    const k = 1920 / (stage.width || 1920);
    const box = (r) => ({ x: (r.left - stage.left) * k, y: (r.top - stage.top) * k, w: r.width * k, h: r.height * k });
    const boxes = (list) => Array.from(list).filter((r) => r.width > 0 && r.height > 0).map(box);
    const runs = [];
    if(root.dataset.mosaic){
      root.querySelectorAll(".yg-mosaic-word,.yg-mosaic-tag").forEach(node=>{
        const style=getComputedStyle(node);
        runs.push({kind:node.classList.contains("yg-mosaic-tag")?"tag":"title",text:node.textContent,
          boxes:boxes([node.getBoundingClientRect()]),size:parseFloat(style.fontSize),color:hexColour(style.color),background:bandColour(style)});
      });
      return {titleSize:156,runs,picture:null,speaker:null,frame:false};
    }
    const tag = root.querySelector(".yg-thumb-tag");
    if (tag) {
      const style = getComputedStyle(tag);
      const text = style.textTransform === "uppercase" ? tag.textContent.toUpperCase() : tag.textContent;
      runs.push({ kind: "tag", text, boxes: boxes([tag.getBoundingClientRect()]), size: parseFloat(style.fontSize),
                  color: hexColour(style.color), background: bandColour(style) });
    }
    const title = root.querySelector(".yg-thumb-title");
    const titleStyle = getComputedStyle(title);
    const size = parseFloat(titleStyle.fontSize);
    title.childNodes.forEach((node) => {
      if (node.nodeType === 3 && node.textContent.trim()) {
        const range = document.createRange();
        range.selectNodeContents(node);
        runs.push({ kind: "title", text: node.textContent, boxes: boxes(range.getClientRects()), size,
                    color: hexColour(titleStyle.color), background: null });
      } else if (node.nodeName === "EM") {
        const style = getComputedStyle(node);
        runs.push({ kind: "accent", text: node.textContent, boxes: boxes(node.getClientRects()), size,
                    color: hexColour(style.color), background: bandColour(style) });
      }
    });
    const image = root.querySelector(".yg-thumb-image");
    const cut = root.querySelector(".yg-thumb-cut");
    let speaker = null;
    if (cut) {
      const origin = String(cut.style.transformOrigin || "").match(/(-?[\d.]+)px\s+(-?[\d.]+)px/);
      const scale = String(cut.style.transform || "").match(/scale\((-?[\d.]+)\)/);
      const shift = String(cut.style.transform || "").match(/translateX\((-?[\d.]+)px\)/);
      speaker = { scale: scale ? parseFloat(scale[1]) : 1, shift: shift ? parseFloat(shift[1]) : 0,
                  originX: origin ? parseFloat(origin[1]) : 960, originY: origin ? parseFloat(origin[2]) : 1080 };
    }
    const bg = root.querySelector(".yg-thumb-bg");
    const frame = !!bg && getComputedStyle(bg).display !== "none" && !/blur/.test(getComputedStyle(bg).filter);
    return { titleSize: size, runs, picture: image ? box(image.getBoundingClientRect()) : null, speaker, frame };
  }

  /**
   * The sounds of a graphic (docs/plans/sound-effects.md): each moment of its motion that
   * has a sound, as `{at, cue}` with `at` in seconds after the graphic starts. Pure: no
   * DOM, so the app runs it in JavaScriptCore. Part 1 gives section cards, title cards and
   * link cards; other kinds have none yet.
   */
  function soundCues(kind, props, length) {
    const p = props || {}, end = Math.max(0, num(length, 0));
    const cues = [];
    const add = (at, cue) => { if (at >= 0 && at < end) cues.push({ at: Math.round(at * 1000) / 1000, cue }); };
    if (kind === "sectionCard" || kind === "titleCard") add(0, "in");
    if(kind === "logoBadge" && p.variant === "walkbyCounter") (p.events||[]).forEach(event=>add(num(event.at,0),"tally"));
    if (kind === "link") {
      const typing = linkTyping(p);
      add(LINK_MOTION.click, "click");
      for (let i = 0; i < typing.letters; i++) add(typing.typeAt + i * LINK_MOTION.letter, "key");
      if (p.image) add(typing.typed + LINK_MOTION.open, "open");
    }
    return cues;
  }

  /** Reads the inline JSON and loads it. Used by page.html. A thumbnail page starts empty
   * and is drawn by `thumbnail(data)`. */
  function boot(options) {
    if (options && options.mode === "thumbnail") return null;
    const data = JSON.parse(document.getElementById("graphics-data").textContent);
    return load(data, options);
  }

  /** Moves the playhead. Events stay on, so count-ups and the route dot update. */
  function seek(seconds) {
    if (current) current.tl.time(Math.max(0, seconds), false);
    showCaption(seconds);
  }

  const api = { VERSION, plan, load, boot, seek, place, bounds, boxes, thumbnail, thumbnailLayout, endLayout, shortLayout, stageSize, captions,
    cursorPosition, smooth, zoneOf, lookOf, soundCues, clearMove, paperColours, weeklyColours, contrast, PAPER_KINDS: Object.keys(PAPER), PANEL_SLIDE, VIDEO_SHIFT, CLEAR_GAP };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.YamGraphics = api;
})(typeof window !== "undefined" ? window : globalThis);
