// Pure-browser PowerPoint (.pptx) to Slide-Deck PDF importer with embedded Vietnamese text metadata.
// Zero server dependencies: works identically on Render Cloud, Windows Local, offline, and Node tests.

const EMU_PER_POINT = 12700;
const DEFAULT_WIDTH_EMU = 12192000;  // 16:9 widescreen (960 pt)
const DEFAULT_HEIGHT_EMU = 6858000;  // 16:9 widescreen (540 pt)
const MAX_PPTX_BYTES = 50 * 1024 * 1024;
const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

const utf8Decoder = new TextDecoder("utf-8");
const utf8Encoder = new TextEncoder();

export function isPptxFile(fileOrName) {
  if (!fileOrName) return false;
  if (typeof fileOrName === "string") {
    return fileOrName.trim().toLowerCase().endsWith(".pptx");
  }
  const name = String(fileOrName.name || "").trim().toLowerCase();
  const type = String(fileOrName.type || "").trim().toLowerCase();
  return name.endsWith(".pptx") || type === PPTX_MIME;
}

export function isLegacyPptFile(fileOrName, bytes = null) {
  const name = typeof fileOrName === "string"
    ? fileOrName.trim().toLowerCase()
    : String(fileOrName?.name || "").trim().toLowerCase();
  if (name.endsWith(".ppt")) return true;
  if (bytes && bytes.length >= 4) {
    return bytes[0] === 0xD0 && bytes[1] === 0xCF && bytes[2] === 0x11 && bytes[3] === 0xE0;
  }
  return false;
}

function readU16LE(buf, off) {
  return buf[off] | (buf[off + 1] << 8);
}

function readU32LE(buf, off) {
  return (buf[off] | (buf[off + 1] << 8) | (buf[off + 2] << 16) | (buf[off + 3] << 24)) >>> 0;
}

function normalizeZipPath(path) {
  return String(path || "").replace(/\\/g, "/").replace(/^\/+/, "");
}

function resolveZipPath(baseFile, target) {
  const cleanTarget = normalizeZipPath(target);
  if (!cleanTarget) return "";
  if (target.startsWith("/")) return cleanTarget;
  const dirParts = normalizeZipPath(baseFile).split("/").slice(0, -1);
  for (const part of cleanTarget.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") dirParts.pop();
    else dirParts.push(part);
  }
  return dirParts.join("/");
}

async function inflateRawBytes(compressed) {
  if (typeof DecompressionStream !== "function") {
    throw new Error("Trình duyệt chưa hỗ trợ giải nén file PowerPoint (.pptx). Hãy cập nhật trình duyệt.");
  }
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

export async function readZipEntries(rawBytes) {
  const buf = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
  if (buf.length < 22) throw new Error("Tệp PowerPoint (.pptx) không hợp lệ hoặc bị cắt ngắn.");

  // Locate End of Central Directory (0x06054b50)
  const minOff = Math.max(0, buf.length - 65557);
  let eocdOff = -1;
  for (let i = buf.length - 22; i >= minOff; i--) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4B && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) {
      eocdOff = i;
      break;
    }
  }
  if (eocdOff === -1) {
    throw new Error("Không đọc được cấu trúc tệp .pptx (thiếu mục lục nén ZIP).");
  }

  const totalEntries = readU16LE(buf, eocdOff + 10);
  const cdSize = readU32LE(buf, eocdOff + 12);
  const cdOffset = readU32LE(buf, eocdOff + 16);
  if (cdOffset + cdSize > buf.length) {
    throw new Error("Cấu trúc tệp .pptx bị hỏng.");
  }

  const entries = new Map();
  let ptr = cdOffset;
  for (let idx = 0; idx < totalEntries && ptr + 46 <= buf.length; idx++) {
    if (readU32LE(buf, ptr) !== 0x02014b50) break;
    const method = readU16LE(buf, ptr + 10);
    const compSize = readU32LE(buf, ptr + 20);
    const nameLen = readU16LE(buf, ptr + 28);
    const extraLen = readU16LE(buf, ptr + 30);
    const commentLen = readU16LE(buf, ptr + 32);
    const localOff = readU32LE(buf, ptr + 42);
    const fileName = normalizeZipPath(utf8Decoder.decode(buf.subarray(ptr + 46, ptr + 46 + nameLen)));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (!fileName || fileName.endsWith("/")) continue;
    if (localOff + 30 > buf.length || readU32LE(buf, localOff) !== 0x04034b50) continue;

    const lfnLen = readU16LE(buf, localOff + 26);
    const lExtraLen = readU16LE(buf, localOff + 28);
    const dataStart = localOff + 30 + lfnLen + lExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > buf.length) continue;

    const slice = buf.subarray(dataStart, dataEnd);
    let data;
    if (method === 0) {
      data = new Uint8Array(slice);
    } else if (method === 8) {
      data = await inflateRawBytes(slice);
    } else {
      throw new Error(`Tệp .pptx dùng kiểu nén chưa hỗ trợ (method=${method}).`);
    }
    entries.set(fileName, data);
  }
  return entries;
}

function getEntry(entries, path) {
  const norm = normalizeZipPath(path);
  if (entries.has(norm)) return entries.get(norm);
  const lower = norm.toLowerCase();
  for (const [k, v] of entries.entries()) {
    if (k.toLowerCase() === lower) return v;
  }
  return null;
}

function getEntryText(entries, path) {
  const raw = getEntry(entries, path);
  return raw ? utf8Decoder.decode(raw) : null;
}

// ============================================================================
// Lightweight Pure-JS XML Parser (Browser & Node compatible)
// ============================================================================
function decodeEntities(str) {
  if (!str || !str.includes("&")) return str;
  return str.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (_, ent) => {
    if (ent === "amp") return "&";
    if (ent === "lt") return "<";
    if (ent === "gt") return ">";
    if (ent === "quot") return "\"";
    if (ent === "apos") return "'";
    if (ent.startsWith("#x") || ent.startsWith("#X")) {
      const code = parseInt(ent.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    }
    if (ent.startsWith("#")) {
      const code = parseInt(ent.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    }
    return _;
  });
}

function parseXmlAttrs(raw) {
  const attrs = {};
  const attrRe = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = attrRe.exec(raw))) {
    attrs[m[1]] = decodeEntities(m[2] ?? m[3] ?? "");
  }
  return attrs;
}

export function parseXml(xmlText) {
  const text = String(xmlText || "").replace(/^\uFEFF/, "");
  const root = {tag: "#root", localName: "#root", attrs: {}, children: [], text: ""};
  const stack = [root];
  let i = 0;
  const n = text.length;

  while (i < n) {
    const lt = text.indexOf("<", i);
    if (lt === -1) {
      const tail = decodeEntities(text.slice(i));
      if (tail) stack[stack.length - 1].text += tail;
      break;
    }
    if (lt > i) {
      const chunk = decodeEntities(text.slice(i, lt));
      if (chunk) stack[stack.length - 1].text += chunk;
    }
    if (text.startsWith("<!--", lt)) {
      const end = text.indexOf("-->", lt + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (text.startsWith("<![CDATA[", lt)) {
      const end = text.indexOf("]]>", lt + 9);
      const endPos = end === -1 ? n : end;
      stack[stack.length - 1].text += text.slice(lt + 9, endPos);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (text.startsWith("<?", lt) || text.startsWith("<!", lt)) {
      const end = text.indexOf(">", lt + 2);
      i = end === -1 ? n : end + 1;
      continue;
    }

    // Find tag closing `>` outside attribute quotes
    let j = lt + 1;
    let quote = null;
    while (j < n) {
      const ch = text[j];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        break;
      }
      j++;
    }
    if (j >= n) break;

    const rawTag = text.slice(lt + 1, j).trim();
    i = j + 1;
    if (!rawTag) continue;

    if (rawTag.startsWith("/")) {
      const closeName = rawTag.slice(1).trim();
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].tag === closeName || stack[s].localName === closeName.split(":").pop()) {
          stack.length = s;
          break;
        }
      }
      continue;
    }

    const selfClose = rawTag.endsWith("/");
    const body = selfClose ? rawTag.slice(0, -1).trim() : rawTag;
    const spaceIdx = body.search(/\s/);
    const tag = spaceIdx === -1 ? body : body.slice(0, spaceIdx);
    const localName = tag.includes(":") ? tag.split(":").pop() : tag;
    const attrs = spaceIdx === -1 ? {} : parseXmlAttrs(body.slice(spaceIdx + 1));
    const node = {tag, localName, attrs, children: [], text: ""};
    stack[stack.length - 1].children.push(node);
    if (!selfClose) stack.push(node);
  }
  return root.children[0] || root;
}

function child(node, localName) {
  return node?.children?.find(c => c.localName === localName) || null;
}

function childrenOf(node, localName = null) {
  if (!node?.children) return [];
  return localName ? node.children.filter(c => c.localName === localName) : node.children;
}

function descendant(node, localName) {
  if (!node?.children) return null;
  for (const c of node.children) {
    if (c.localName === localName) return c;
    const found = descendant(c, localName);
    if (found) return found;
  }
  return null;
}

function attrLocal(node, name) {
  if (!node?.attrs) return undefined;
  const suffix = `:${name}`;
  for (const [k, v] of Object.entries(node.attrs)) {
    if (k.endsWith(suffix)) return v;
  }
  return node.attrs[name];
}

// ============================================================================
// OOXML Color, Theme, Geometry & Typography Resolution
// ============================================================================
const PRESET_COLORS = {
  black: "#000000", white: "#FFFFFF", red: "#FF0000", green: "#008000",
  blue: "#0000FF", yellow: "#FFFF00", orange: "#FFA500", purple: "#800080",
  gray: "#808080", grey: "#808080", ltGray: "#D3D3D3", dkGray: "#A9A9A9",
  silver: "#C0C0C0", navy: "#000080", teal: "#008080", cyan: "#00FFFF",
};

const DEFAULT_THEME_COLORS = {
  dk1: "#000000",
  lt1: "#FFFFFF",
  dk2: "#1F2937",
  lt2: "#E5E7EB",
  accent1: "#2563EB",
  accent2: "#EA580C",
  accent3: "#64748B",
  accent4: "#D97706",
  accent5: "#0EA5E9",
  accent6: "#16A34A",
  hlink: "#2563EB",
  folHlink: "#7C3AED",
};

function hexToRgb(hex) {
  const clean = String(hex || "").replace("#", "");
  if (clean.length !== 6) return null;
  const n = parseInt(clean, 16);
  if (!Number.isFinite(n)) return null;
  return {r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1};
}

function rgbToCss({r, g, b, a = 1}) {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  const ca = Math.max(0, Math.min(1, a));
  if (ca >= 0.999) return `rgb(${cr}, ${cg}, ${cb})`;
  return `rgba(${cr}, ${cg}, ${cb}, ${ca.toFixed(3)})`;
}

function applyColorModifiers(rgb, colorNode) {
  let {r, g, b, a} = {...rgb};
  for (const mod of colorNode?.children || []) {
    const val = Number(mod.attrs?.val || 0) / 100000;
    if (!Number.isFinite(val)) continue;
    if (mod.localName === "alpha") {
      a = Math.max(0, Math.min(1, val));
    } else if (mod.localName === "tint") {
      r = r + (255 - r) * (1 - val);
      g = g + (255 - g) * (1 - val);
      b = b + (255 - b) * (1 - val);
    } else if (mod.localName === "shade") {
      r *= val;
      g *= val;
      b *= val;
    } else if (mod.localName === "lumMod") {
      r = r * val;
      g = g * val;
      b = b * val;
    } else if (mod.localName === "lumOff") {
      const delta = val * 255;
      r += delta;
      g += delta;
      b += delta;
    }
  }
  return rgbToCss({r, g, b, a});
}

function resolveColorNode(containerNode, ctx) {
  if (!containerNode) return null;
  const solid = containerNode.localName === "solidFill" ? containerNode : child(containerNode, "solidFill");
  const target = solid || containerNode;

  const srgb = child(target, "srgbClr");
  if (srgb?.attrs?.val) {
    const base = hexToRgb(srgb.attrs.val);
    return base ? applyColorModifiers(base, srgb) : null;
  }
  const scheme = child(target, "schemeClr");
  if (scheme?.attrs?.val) {
    const rawKey = scheme.attrs.val;
    const mapped = ctx.clrMap?.[rawKey] || rawKey;
    const hex = ctx.themeColors?.[mapped] || DEFAULT_THEME_COLORS[mapped] || DEFAULT_THEME_COLORS[rawKey];
    const base = hexToRgb(hex || "#111827");
    return base ? applyColorModifiers(base, scheme) : null;
  }
  const sys = child(target, "sysClr");
  if (sys) {
    const fallback = sys.attrs?.val === "window" ? "FFFFFF" : "111827";
    const base = hexToRgb(sys.attrs?.lastClr || fallback);
    return base ? applyColorModifiers(base, sys) : null;
  }
  const prst = child(target, "prstClr");
  if (prst?.attrs?.val) {
    const base = hexToRgb(PRESET_COLORS[prst.attrs.val] || "#111827");
    return base ? applyColorModifiers(base, prst) : null;
  }
  return null;
}

function resolveFill(spPrOrBgPr, ctx) {
  if (!spPrOrBgPr) return null;
  if (child(spPrOrBgPr, "noFill")) return {type: "none"};
  const solid = child(spPrOrBgPr, "solidFill");
  if (solid) {
    const css = resolveColorNode(solid, ctx);
    return css ? {type: "solid", color: css} : null;
  }
  const grad = child(spPrOrBgPr, "gradFill");
  if (grad) {
    const gsLst = child(grad, "gsLst");
    const stops = childrenOf(gsLst, "gs")
      .map(gs => ({
        pos: Math.max(0, Math.min(1, Number(gs.attrs?.pos || 0) / 100000)),
        color: resolveColorNode(gs, ctx) || "#FFFFFF",
      }))
      .sort((a, b) => a.pos - b.pos);
    const lin = child(grad, "lin");
    const angleDeg = lin?.attrs?.ang ? Number(lin.attrs.ang) / 60000 : 90;
    if (stops.length) return {type: "gradient", angleDeg, stops};
  }
  const blip = child(spPrOrBgPr, "blipFill");
  if (blip) {
    const blipNode = child(blip, "blip");
    const embedId = attrLocal(blipNode, "embed");
    const mediaPath = embedId ? ctx.rels?.[embedId] : null;
    if (mediaPath) {
      const srcRect = child(blip, "srcRect");
      return {
        type: "image",
        mediaPath,
        crop: srcRect ? {
          l: Number(srcRect.attrs?.l || 0) / 100000,
          t: Number(srcRect.attrs?.t || 0) / 100000,
          r: Number(srcRect.attrs?.r || 0) / 100000,
          b: Number(srcRect.attrs?.b || 0) / 100000,
        } : null,
      };
    }
  }
  return null;
}

function parseLineStyle(spPr, styleNode, ctx) {
  const ln = child(spPr, "ln");
  if (ln) {
    if (child(ln, "noFill")) return null;
    const widthEmu = Number(ln.attrs?.w || 12700);
    const color = resolveColorNode(ln, ctx);
    const dash = child(ln, "prstDash")?.attrs?.val || "solid";
    if (color || widthEmu > 0) {
      return {
        color: color || ctx.themeColors?.accent1 || "#334155",
        widthPt: Math.max(0.75, widthEmu / EMU_PER_POINT),
        dash,
      };
    }
  }
  const lnRef = child(styleNode, "lnRef");
  const idx = Number(lnRef?.attrs?.idx || 0);
  if (idx > 0) {
    const color = resolveColorNode(lnRef, ctx);
    if (color) return {color, widthPt: 1.2, dash: "solid"};
  }
  return null;
}

function parseXfrm(xfrmNode) {
  if (!xfrmNode) return null;
  const off = child(xfrmNode, "off");
  const ext = child(xfrmNode, "ext");
  if (!off || !ext) return null;
  const x = Number(off.attrs?.x);
  const y = Number(off.attrs?.y);
  const w = Number(ext.attrs?.cx);
  const h = Number(ext.attrs?.cy);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)) return null;
  const chOff = child(xfrmNode, "chOff");
  const chExt = child(xfrmNode, "chExt");
  return {
    x,
    y,
    w,
    h,
    rotDeg: Number(xfrmNode.attrs?.rot || 0) / 60000,
    flipH: xfrmNode.attrs?.flipH === "1" || xfrmNode.attrs?.flipH === "true",
    flipV: xfrmNode.attrs?.flipV === "1" || xfrmNode.attrs?.flipV === "true",
    chX: chOff ? Number(chOff.attrs?.x || 0) : x,
    chY: chOff ? Number(chOff.attrs?.y || 0) : y,
    chW: chExt ? Math.max(1, Number(chExt.attrs?.cx || w)) : Math.max(1, w),
    chH: chExt ? Math.max(1, Number(chExt.attrs?.cy || h)) : Math.max(1, h),
  };
}

function parseRelsMap(entries, xmlPath) {
  const parts = normalizeZipPath(xmlPath).split("/");
  const file = parts.pop();
  const relsPath = [...parts, "_rels", `${file}.rels`].join("/");
  const xmlText = getEntryText(entries, relsPath);
  const map = {};
  if (!xmlText) return map;
  const root = parseXml(xmlText);
  for (const rel of childrenOf(root, "Relationship")) {
    const id = rel.attrs?.Id;
    const target = rel.attrs?.Target;
    if (!id || !target) continue;
    map[id] = {
      type: rel.attrs?.Type || "",
      target: rel.attrs?.TargetMode === "External" ? target : resolveZipPath(xmlPath, target),
    };
  }
  return map;
}

function parseTheme(entries, themePath) {
  const colors = {...DEFAULT_THEME_COLORS};
  const fonts = {major: "Segoe UI", minor: "Segoe UI"};
  const xmlText = getEntryText(entries, themePath);
  if (!xmlText) return {colors, fonts};
  const root = parseXml(xmlText);
  const clrScheme = descendant(root, "clrScheme");
  if (clrScheme) {
    for (const entry of clrScheme.children || []) {
      const srgb = child(entry, "srgbClr")?.attrs?.val;
      const sys = child(entry, "sysClr")?.attrs?.lastClr;
      const val = srgb || sys;
      if (val && /^[0-9A-Fa-f]{6}$/.test(val)) {
        colors[entry.localName] = `#${val}`;
      }
    }
  }
  const fontScheme = descendant(root, "fontScheme");
  if (fontScheme) {
    const maj = child(child(fontScheme, "majorFont"), "latin")?.attrs?.typeface;
    const min = child(child(fontScheme, "minorFont"), "latin")?.attrs?.typeface;
    if (maj) fonts.major = maj;
    if (min) fonts.minor = min;
  }
  return {colors, fonts};
}

function placeholderDefaults(phType, fonts) {
  if (phType === "ctrTitle") {
    return {fontPt: 38, bold: true, align: "center", fontFamily: fonts.major, bullet: false};
  }
  if (phType === "title") {
    return {fontPt: 28, bold: true, align: "left", fontFamily: fonts.major, bullet: false};
  }
  if (phType === "subTitle") {
    return {fontPt: 20, bold: false, align: "center", fontFamily: fonts.minor, bullet: false};
  }
  if (phType === "dt" || phType === "ftr" || phType === "sldNum") {
    return {fontPt: 11, bold: false, align: "right", fontFamily: fonts.minor, bullet: false};
  }
  return {fontPt: 18, bold: false, align: "left", fontFamily: fonts.minor, bullet: phType === "body"};
}

function extractPlaceholderInfo(spNode) {
  const nv = child(spNode, "nvSpPr");
  const nvPr = child(nv, "nvPr");
  const ph = child(nvPr, "ph");
  if (!ph) return null;
  return {
    type: ph.attrs?.type || "body",
    idx: ph.attrs?.idx || "",
  };
}

function buildPlaceholderMap(rootNode, rels, themeInfo, clrMap) {
  const spTree = descendant(rootNode, "spTree");
  const map = new Map();
  const staticElements = [];
  if (!spTree) return {map, staticElements};

  const ctx = {rels, themeColors: themeInfo.colors, clrMap};
  for (const node of spTree.children || []) {
    if (node.localName === "sp") {
      const ph = extractPlaceholderInfo(node);
      const spPr = child(node, "spPr");
      const box = parseXfrm(child(spPr, "xfrm"));
      const fill = resolveFill(spPr, ctx);
      const line = parseLineStyle(spPr, child(node, "style"), ctx);
      const txBody = child(node, "txBody");
      const lstStyle = child(txBody, "lstStyle");
      const lvl1 = child(lstStyle, "lvl1pPr");
      const defRPr = child(lvl1, "defRPr");
      const phStyle = {
        box,
        fill,
        line,
        fontPt: defRPr?.attrs?.sz ? Number(defRPr.attrs.sz) / 100 : null,
        color: defRPr ? resolveColorNode(defRPr, ctx) : null,
        bold: defRPr?.attrs?.b === "1",
        align: lvl1?.attrs?.algn || null,
      };
      if (ph) {
        if (ph.idx) map.set(`idx:${ph.idx}`, phStyle);
        map.set(`type:${ph.type}`, phStyle);
        if (ph.type === "ctrTitle" && !map.has("type:title")) map.set("type:title", phStyle);
      } else {
        staticElements.push(node);
      }
    } else if (["pic", "cxnSp", "grpSp", "graphicFrame"].includes(node.localName)) {
      staticElements.push(node);
    }
  }
  return {map, staticElements};
}

function parseParagraphs(txBody, phType, inheritedStyle, ctx, fonts) {
  if (!txBody) return {anchor: "t", insets: {l: 91440, r: 91440, t: 45720, b: 45720}, paragraphs: []};
  const bodyPr = child(txBody, "bodyPr");
  const anchor = bodyPr?.attrs?.anchor || (phType === "ctrTitle" ? "ctr" : "t");
  const insets = {
    l: Number(bodyPr?.attrs?.lIns ?? 91440),
    r: Number(bodyPr?.attrs?.rIns ?? 91440),
    t: Number(bodyPr?.attrs?.tIns ?? 45720),
    b: Number(bodyPr?.attrs?.bIns ?? 45720),
  };

  const lstStyle = child(txBody, "lstStyle");
  const phDef = placeholderDefaults(phType, fonts);
  const paragraphs = [];
  let autoNumCounter = 1;

  for (const p of childrenOf(txBody, "p")) {
    const pPr = child(p, "pPr");
    const lvl = Math.min(8, Math.max(0, Number(pPr?.attrs?.lvl || 0)));
    const lstLvl = child(lstStyle, `lvl${lvl + 1}pPr`) || child(lstStyle, "lvl1pPr");
    const algnRaw = pPr?.attrs?.algn || lstLvl?.attrs?.algn || inheritedStyle?.align || phDef.align;
    const align = algnRaw === "ctr" ? "center" : algnRaw === "r" ? "right" : "left";
    const lvlDefRPr = child(pPr, "defRPr") || child(lstLvl, "defRPr");
    const pDefColor = resolveColorNode(lvlDefRPr, ctx) || inheritedStyle?.color || ctx.defaultTextColor || "#111827";
    const pDefPt = lvlDefRPr?.attrs?.sz
      ? Number(lvlDefRPr.attrs.sz) / 100
      : (inheritedStyle?.fontPt || Math.max(11, phDef.fontPt - lvl * 2));

    let bulletPrefix = "";
    const buNone = child(pPr, "buNone") || child(lstLvl, "buNone");
    if (!buNone) {
      const buChar = child(pPr, "buChar") || child(lstLvl, "buChar");
      const buAuto = child(pPr, "buAutoNum") || child(lstLvl, "buAutoNum");
      if (buAuto) {
        bulletPrefix = `${autoNumCounter++}. `;
      } else if (buChar?.attrs?.char) {
        bulletPrefix = `${buChar.attrs.char} `;
      } else if (phDef.bullet && (pPr?.attrs?.lvl != null || phType === "body")) {
        bulletPrefix = "• ";
      }
    } else {
      autoNumCounter = 1;
    }

    const runs = [];
    for (const chNode of p.children || []) {
      if (chNode.localName === "r") {
        const rPr = child(chNode, "rPr");
        const tNode = child(chNode, "t");
        const txt = tNode?.text ?? "";
        if (!txt) continue;
        const latin = child(rPr, "latin")?.attrs?.typeface;
        const ea = child(rPr, "ea")?.attrs?.typeface;
        runs.push({
          text: txt,
          fontPt: rPr?.attrs?.sz ? Number(rPr.attrs.sz) / 100 : pDefPt,
          bold: rPr?.attrs?.b != null ? rPr.attrs.b === "1" : Boolean(inheritedStyle?.bold || phDef.bold),
          italic: rPr?.attrs?.i === "1",
          underline: rPr?.attrs?.u && rPr.attrs.u !== "none",
          color: resolveColorNode(rPr, ctx) || pDefColor,
          fontFamily: latin || ea || phDef.fontFamily,
        });
      } else if (chNode.localName === "br") {
        runs.push({text: "\n", fontPt: pDefPt, bold: false, italic: false, color: pDefColor, fontFamily: phDef.fontFamily});
      } else if (chNode.localName === "fld") {
        const rPr = child(chNode, "rPr");
        const tNode = child(chNode, "t");
        const txt = tNode?.text ?? "";
        if (txt) {
          runs.push({
            text: txt,
            fontPt: rPr?.attrs?.sz ? Number(rPr.attrs.sz) / 100 : pDefPt,
            bold: rPr?.attrs?.b === "1",
            italic: rPr?.attrs?.i === "1",
            color: resolveColorNode(rPr, ctx) || pDefColor,
            fontFamily: phDef.fontFamily,
          });
        }
      }
    }

    const plainLine = runs.map(r => r.text).join("");
    if (bulletPrefix && plainLine.trim()) {
      runs.unshift({
        text: bulletPrefix,
        fontPt: runs[0]?.fontPt || pDefPt,
        bold: runs[0]?.bold || false,
        italic: false,
        color: runs[0]?.color || pDefColor,
        fontFamily: runs[0]?.fontFamily || phDef.fontFamily,
      });
    }
    paragraphs.push({
      align,
      level: lvl,
      fontPt: pDefPt,
      runs,
      text: runs.map(r => r.text).join(""),
    });
  }
  return {anchor, insets, paragraphs};
}

function parseElementsFromNodeList(nodes, ctx, fonts, phLookup, groupTransform = null) {
  const ops = [];
  const mapBox = box => {
    if (!box) return null;
    if (!groupTransform) return box;
    const sx = groupTransform.w / groupTransform.chW;
    const sy = groupTransform.h / groupTransform.chH;
    return {
      ...box,
      x: groupTransform.x + (box.x - groupTransform.chX) * sx,
      y: groupTransform.y + (box.y - groupTransform.chY) * sy,
      w: box.w * sx,
      h: box.h * sy,
    };
  };

  for (const node of nodes || []) {
    if (node.localName === "sp" || node.localName === "cxnSp") {
      const ph = node.localName === "sp" ? extractPlaceholderInfo(node) : null;
      const inherited = ph
        ? (phLookup?.get(`idx:${ph.idx}`) || phLookup?.get(`type:${ph.type}`) || null)
        : null;
      const spPr = child(node, "spPr");
      const rawBox = parseXfrm(child(spPr, "xfrm")) || inherited?.box;
      const box = mapBox(rawBox);
      if (!box || box.w <= 0 || box.h < 0) continue;

      const styleNode = child(node, "style");
      let fill = resolveFill(spPr, ctx) || inherited?.fill || null;
      if (!fill) {
        const fillRef = child(styleNode, "fillRef");
        if (fillRef && Number(fillRef.attrs?.idx || 0) > 0) {
          const c = resolveColorNode(fillRef, ctx);
          if (c) fill = {type: "solid", color: c};
        }
      }
      if (fill?.type === "none") fill = null;
      const line = parseLineStyle(spPr, styleNode, ctx) || inherited?.line || null;
      const geom = child(spPr, "prstGeom")?.attrs?.prst || (node.localName === "cxnSp" ? "line" : "rect");
      const txBody = child(node, "txBody");
      const textData = parseParagraphs(txBody, ph?.type || null, inherited, ctx, fonts);

      ops.push({
        kind: "shape",
        geom,
        box,
        fill,
        line,
        textData,
      });
    } else if (node.localName === "pic") {
      const spPr = child(node, "spPr");
      const box = mapBox(parseXfrm(child(spPr, "xfrm")));
      if (!box || box.w <= 0 || box.h <= 0) continue;
      const blipFill = child(node, "blipFill");
      const blip = child(blipFill, "blip");
      const embedId = attrLocal(blip, "embed");
      const mediaPath = embedId ? ctx.rels?.[embedId] : null;
      if (!mediaPath) continue;
      const srcRect = child(blipFill, "srcRect");
      const line = parseLineStyle(spPr, child(node, "style"), ctx);
      ops.push({
        kind: "image",
        box,
        mediaPath,
        line,
        crop: srcRect ? {
          l: Number(srcRect.attrs?.l || 0) / 100000,
          t: Number(srcRect.attrs?.t || 0) / 100000,
          r: Number(srcRect.attrs?.r || 0) / 100000,
          b: Number(srcRect.attrs?.b || 0) / 100000,
        } : null,
      });
    } else if (node.localName === "grpSp") {
      const grpPr = child(node, "grpSpPr");
      const grpBox = mapBox(parseXfrm(child(grpPr, "xfrm")));
      const innerNodes = childrenOf(node).filter(c => ["sp", "cxnSp", "pic", "grpSp", "graphicFrame"].includes(c.localName));
      ops.push(...parseElementsFromNodeList(innerNodes, ctx, fonts, phLookup, grpBox));
    } else if (node.localName === "graphicFrame") {
      const xfrmNode = child(node, "xfrm");
      const box = mapBox(parseXfrm(xfrmNode));
      const tbl = descendant(node, "tbl");
      if (!box || !tbl) continue;
      const tblGrid = child(tbl, "tblGrid");
      const colWidths = childrenOf(tblGrid, "gridCol").map(g => Math.max(1, Number(g.attrs?.w || 0)));
      const totalGridW = colWidths.reduce((s, v) => s + v, 0) || box.w;
      const normCols = colWidths.map(w => (w / totalGridW) * box.w);

      const rawRows = childrenOf(tbl, "tr");
      const totalRowH = rawRows.reduce((s, r) => s + Math.max(1, Number(r.attrs?.h || 0)), 0) || box.h;
      const rows = rawRows.map((tr, rIdx) => {
        const h = (Math.max(1, Number(tr.attrs?.h || totalRowH / Math.max(1, rawRows.length))) / totalRowH) * box.h;
        const cells = childrenOf(tr, "tc").map(tc => {
          const tcPr = child(tc, "tcPr");
          const cellFill = resolveFill(tcPr, ctx);
          const defaultRowFill = (!cellFill || cellFill.type === "none")
            ? (rIdx === 0 ? {type: "solid", color: ctx.themeColors?.accent1 || "#1D4ED8"} : (rIdx % 2 === 1 ? {type: "solid", color: "rgba(148,163,184,0.12)"} : null))
            : cellFill;
          const cellDefaultColor = (rIdx === 0 && !cellFill) ? "#FFFFFF" : (ctx.defaultTextColor || "#111827");
          const cellCtx = {...ctx, defaultTextColor: cellDefaultColor};
          const txBody = child(tc, "txBody");
          const textData = parseParagraphs(txBody, "tblCell", {fontPt: 13, bold: rIdx === 0}, cellCtx, fonts);
          return {
            gridSpan: Math.max(1, Number(tc.attrs?.gridSpan || 1)),
            rowSpan: Math.max(1, Number(tc.attrs?.rowSpan || 1)),
            hMerge: tc.attrs?.hMerge === "1",
            vMerge: tc.attrs?.vMerge === "1",
            fill: defaultRowFill?.type === "none" ? null : defaultRowFill,
            textData,
          };
        });
        return {h, cells};
      });
      ops.push({kind: "table", box, colWidths: normCols, rows});
    }
  }
  return ops;
}

function resolveSlideBackground(slideRoot, layoutRoot, masterRoot, slideCtx, layoutCtx, masterCtx) {
  for (const [root, ctx] of [[slideRoot, slideCtx], [layoutRoot, layoutCtx], [masterRoot, masterCtx]]) {
    const cSld = child(root, "cSld");
    const bg = child(cSld, "bg");
    if (!bg) continue;
    const bgPr = child(bg, "bgPr");
    if (bgPr) {
      const fill = resolveFill(bgPr, ctx);
      if (fill && fill.type !== "none") return fill;
    }
    const bgRef = child(bg, "bgRef");
    if (bgRef) {
      const color = resolveColorNode(bgRef, ctx);
      if (color) return {type: "solid", color};
    }
  }
  return {type: "solid", color: "#FFFFFF"};
}

export async function parsePptxArchive(entries) {
  const presText = getEntryText(entries, "ppt/presentation.xml");
  if (!presText) {
    throw new Error("Tệp không phải bản trình chiếu PowerPoint (.pptx) hợp lệ.");
  }
  const presRoot = parseXml(presText);
  const presRels = parseRelsMap(entries, "ppt/presentation.xml");

  const sldSz = child(presRoot, "sldSz");
  const widthEmu = Math.max(EMU_PER_POINT * 100, Number(sldSz?.attrs?.cx || DEFAULT_WIDTH_EMU));
  const heightEmu = Math.max(EMU_PER_POINT * 100, Number(sldSz?.attrs?.cy || DEFAULT_HEIGHT_EMU));
  const widthPt = Math.round((widthEmu / EMU_PER_POINT) * 100) / 100;
  const heightPt = Math.round((heightEmu / EMU_PER_POINT) * 100) / 100;

  // Theme discovery
  let defaultTheme = parseTheme(entries, "ppt/theme/theme1.xml");
  for (const rel of Object.values(presRels)) {
    if (rel.type.endsWith("/theme")) {
      defaultTheme = parseTheme(entries, rel.target);
      break;
    }
  }

  const sldIdLst = child(presRoot, "sldIdLst");
  const slideRefs = childrenOf(sldIdLst, "sldId")
    .map(el => attrLocal(el, "id"))
    .filter(Boolean);
  if (!slideRefs.length) {
    throw new Error("File PowerPoint không có slide nào để hiển thị.");
  }

  const slides = [];
  for (let i = 0; i < slideRefs.length; i++) {
    const slideRel = presRels[slideRefs[i]];
    const slidePath = slideRel?.target;
    const slideText = slidePath ? getEntryText(entries, slidePath) : null;
    if (!slideText) continue;

    const slideRoot = parseXml(slideText);
    const slideRelsRaw = parseRelsMap(entries, slidePath);
    const slideRels = Object.fromEntries(Object.entries(slideRelsRaw).map(([k, v]) => [k, v.target]));

    let layoutPath = null;
    let notesPath = null;
    for (const rel of Object.values(slideRelsRaw)) {
      if (rel.type.endsWith("/slideLayout")) layoutPath = rel.target;
      else if (rel.type.endsWith("/notesSlide")) notesPath = rel.target;
    }

    const layoutText = layoutPath ? getEntryText(entries, layoutPath) : null;
    const layoutRoot = layoutText ? parseXml(layoutText) : null;
    const layoutRelsRaw = layoutPath ? parseRelsMap(entries, layoutPath) : {};
    const layoutRels = Object.fromEntries(Object.entries(layoutRelsRaw).map(([k, v]) => [k, v.target]));

    let masterPath = null;
    for (const rel of Object.values(layoutRelsRaw)) {
      if (rel.type.endsWith("/slideMaster")) {
        masterPath = rel.target;
        break;
      }
    }
    const masterText = masterPath ? getEntryText(entries, masterPath) : null;
    const masterRoot = masterText ? parseXml(masterText) : null;
    const masterRelsRaw = masterPath ? parseRelsMap(entries, masterPath) : {};
    const masterRels = Object.fromEntries(Object.entries(masterRelsRaw).map(([k, v]) => [k, v.target]));

    let slideTheme = defaultTheme;
    for (const rel of Object.values(masterRelsRaw)) {
      if (rel.type.endsWith("/theme")) {
        slideTheme = parseTheme(entries, rel.target);
        break;
      }
    }

    const clrMapNode = child(masterRoot, "clrMap");
    const clrMap = clrMapNode ? {...clrMapNode.attrs} : {bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2"};

    const masterCtx = {rels: masterRels, themeColors: slideTheme.colors, clrMap, defaultTextColor: slideTheme.colors.dk1};
    const layoutCtx = {rels: layoutRels, themeColors: slideTheme.colors, clrMap, defaultTextColor: slideTheme.colors.dk1};
    const slideCtx = {rels: slideRels, themeColors: slideTheme.colors, clrMap, defaultTextColor: slideTheme.colors.dk1};

    const background = resolveSlideBackground(slideRoot, layoutRoot, masterRoot, slideCtx, layoutCtx, masterCtx);

    // Master & Layout placeholders + static backdrop elements
    const masterBuilt = masterRoot ? buildPlaceholderMap(masterRoot, masterRels, slideTheme, clrMap) : {map: new Map(), staticElements: []};
    const layoutBuilt = layoutRoot ? buildPlaceholderMap(layoutRoot, layoutRels, slideTheme, clrMap) : {map: new Map(), staticElements: []};
    const mergedPh = new Map([...masterBuilt.map, ...layoutBuilt.map]);

    const showMasterOnSlide = slideRoot.attrs?.showMasterSp !== "0";
    const showMasterOnLayout = layoutRoot?.attrs?.showMasterSp !== "0";
    const ops = [];
    if (showMasterOnSlide && showMasterOnLayout && masterBuilt.staticElements.length) {
      ops.push(...parseElementsFromNodeList(masterBuilt.staticElements, masterCtx, slideTheme.fonts, null));
    }
    if (showMasterOnSlide && layoutBuilt.staticElements.length) {
      ops.push(...parseElementsFromNodeList(layoutBuilt.staticElements, layoutCtx, slideTheme.fonts, null));
    }

    const slideTree = descendant(slideRoot, "spTree");
    ops.push(...parseElementsFromNodeList(childrenOf(slideTree), slideCtx, slideTheme.fonts, mergedPh));

    // Extract plain text for Search, AI Summary, and Speaker Notes
    const textChunks = [];
    for (const op of ops) {
      if (op.kind === "shape") {
        for (const p of op.textData?.paragraphs || []) {
          if (p.text.trim()) textChunks.push(p.text.trim());
        }
      } else if (op.kind === "table") {
        for (const row of op.rows || []) {
          const rowTxt = row.cells.map(c => c.textData?.paragraphs?.map(p => p.text.trim()).filter(Boolean).join(" ")).filter(Boolean).join(" | ");
          if (rowTxt) textChunks.push(rowTxt);
        }
      }
    }
    let speakerNotes = "";
    if (notesPath) {
      const notesXml = getEntryText(entries, notesPath);
      if (notesXml) {
        const notesRoot = parseXml(notesXml);
        const noteSpTree = descendant(notesRoot, "spTree");
        const notePieces = [];
        for (const sp of childrenOf(noteSpTree, "sp")) {
          const ph = extractPlaceholderInfo(sp);
          if (ph?.type === "sldNum") continue;
          const tb = child(sp, "txBody");
          const parsed = parseParagraphs(tb, "body", null, slideCtx, slideTheme.fonts);
          for (const p of parsed.paragraphs) {
            if (p.text.trim()) notePieces.push(p.text.trim());
          }
        }
        speakerNotes = notePieces.join("\n");
      }
    }

    slides.push({
      page: slides.length + 1,
      background,
      ops,
      plainText: textChunks.join("\n"),
      speakerNotes,
    });
  }

  return {widthEmu, heightEmu, widthPt, heightPt, slides};
}

// ============================================================================
// High-Resolution 2D Canvas Slide Renderer (Native Unicode Vietnamese Fonts)
// ============================================================================
function resolveCanvasFontFamily(family) {
  const f = String(family || "").toLowerCase();
  if (/consolas|courier|mono|jetbrains/.test(f)) {
    return '"JetBrains Mono", "Consolas", monospace';
  }
  if (/georgia|times|cambria|serif/.test(f)) {
    return '"Georgia", "Times New Roman", serif';
  }
  return '"Segoe UI", "Inter", "Arial", system-ui, sans-serif';
}

function makeLinearGradient(ctx, angleDeg, stops, x, y, w, h) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const len = Math.abs(w * Math.cos(rad)) + Math.abs(h * Math.sin(rad));
  const dx = Math.cos(rad) * (len / 2);
  const dy = Math.sin(rad) * (len / 2);
  const grad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
  for (const st of stops) {
    grad.addColorStop(st.pos, st.color);
  }
  return grad;
}

function guessMediaMime(path) {
  const lower = String(path || "").toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}

async function decodeMediaAsset(entries, path, cache) {
  if (!path) return null;
  if (cache.has(path)) return cache.get(path);
  const raw = getEntry(entries, path);
  if (!raw) {
    cache.set(path, null);
    return null;
  }
  const mime = guessMediaMime(path);
  let loaded = null;
  try {
    if (typeof createImageBitmap === "function" && mime !== "image/svg+xml") {
      loaded = await createImageBitmap(new Blob([raw], {type: mime}));
    } else if (typeof Image !== "undefined" && typeof URL !== "undefined") {
      const url = URL.createObjectURL(new Blob([raw], {type: mime}));
      loaded = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = err => { URL.revokeObjectURL(url); reject(err); };
        img.src = url;
      });
    }
  } catch {
    loaded = null;
  }
  cache.set(path, loaded);
  return loaded;
}

function tracePresetGeometry(ctx, geom, x, y, w, h) {
  ctx.beginPath();
  if (geom === "ellipse") {
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (geom === "roundRect" || geom === "round1Rect" || geom === "round2SameRect") {
    const r = Math.min(w, h) * 0.12;
    ctx.roundRect(x, y, w, h, r);
  } else if (geom === "triangle" || geom === "isoscelesTriangle") {
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
  } else if (geom === "rtTriangle") {
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
  } else if (geom === "diamond") {
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w / 2, y + h);
    ctx.lineTo(x, y + h / 2);
    ctx.closePath();
  } else if (geom === "rightArrow") {
    const hy = y + h * 0.25;
    const hBot = y + h * 0.75;
    const headX = x + w * 0.65;
    ctx.moveTo(x, hy);
    ctx.lineTo(headX, hy);
    ctx.lineTo(headX, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(headX, y + h);
    ctx.lineTo(headX, hBot);
    ctx.lineTo(x, hBot);
    ctx.closePath();
  } else if (geom === "leftArrow") {
    const hy = y + h * 0.25;
    const hBot = y + h * 0.75;
    const headX = x + w * 0.35;
    ctx.moveTo(x + w, hy);
    ctx.lineTo(headX, hy);
    ctx.lineTo(headX, y);
    ctx.lineTo(x, y + h / 2);
    ctx.lineTo(headX, y + h);
    ctx.lineTo(headX, hBot);
    ctx.lineTo(x + w, hBot);
    ctx.closePath();
  } else if (geom === "chevron") {
    const tip = Math.min(w * 0.28, h * 0.5);
    ctx.moveTo(x, y);
    ctx.lineTo(x + w - tip, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w - tip, y + h);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x + tip, y + h / 2);
    ctx.closePath();
  } else {
    ctx.rect(x, y, w, h);
  }
}

function drawTextBlock(ctx, textData, pxBox, canvasW, canvasH, ptToPx, lineRecords) {
  if (!textData?.paragraphs?.length) return;
  const {x, y, w, h} = pxBox;
  const padL = (textData.insets?.l ?? 91440) / EMU_PER_POINT * ptToPx;
  const padR = (textData.insets?.r ?? 91440) / EMU_PER_POINT * ptToPx;
  const padT = (textData.insets?.t ?? 45720) / EMU_PER_POINT * ptToPx;
  const padB = (textData.insets?.b ?? 45720) / EMU_PER_POINT * ptToPx;
  const innerX = x + padL;
  const innerW = Math.max(12, w - padL - padR);
  const innerY = y + padT;
  const innerH = Math.max(12, h - padT - padB);

  const builtLines = [];
  for (const para of textData.paragraphs) {
    const runs = para.runs || [];
    if (!runs.length) {
      const gapPx = (para.fontPt || 14) * ptToPx * 0.65;
      builtLines.push({segments: [], width: 0, lineH: gapPx, align: para.align, text: ""});
      continue;
    }

    let current = [];
    let curW = 0;
    let maxPt = para.fontPt || 14;
    const flushLine = () => {
      const lineH = Math.max(10, maxPt * ptToPx * 1.24);
      builtLines.push({
        segments: current,
        width: curW,
        lineH,
        align: para.align,
        text: current.map(s => s.text).join("").trim(),
      });
      current = [];
      curW = 0;
      maxPt = para.fontPt || 14;
    };

    for (const run of runs) {
      if (run.text === "\n") {
        flushLine();
        continue;
      }
      const fontPx = Math.max(8, (run.fontPt || 14) * ptToPx);
      const fontStr = `${run.italic ? "italic " : ""}${run.bold ? "700 " : "400 "}${fontPx.toFixed(1)}px ${resolveCanvasFontFamily(run.fontFamily)}`;
      ctx.font = fontStr;

      const tokens = run.text.match(/\S+\s*|\s+/g) || [run.text];
      for (const tok of tokens) {
        const tokW = ctx.measureText(tok).width;
        if (curW > 0 && curW + tokW > innerW && tok.trim()) {
          flushLine();
        }
        current.push({
          text: tok,
          width: tokW,
          fontStr,
          fontPx,
          color: run.color || "#111827",
          underline: Boolean(run.underline),
        });
        curW += tokW;
        maxPt = Math.max(maxPt, run.fontPt || 14);
      }
    }
    if (current.length) flushLine();
  }

  const totalTextH = builtLines.reduce((sum, l) => sum + l.lineH, 0);
  let cursorY = innerY;
  if (textData.anchor === "ctr" && totalTextH < innerH) {
    cursorY = innerY + (innerH - totalTextH) * 0.5;
  } else if (textData.anchor === "b" && totalTextH < innerH) {
    cursorY = innerY + (innerH - totalTextH);
  }

  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  for (const line of builtLines) {
    if (cursorY + line.lineH * 0.2 > y + h + 8) break;
    if (line.segments.length && line.text) {
      let startX = innerX;
      if (line.align === "center") startX = innerX + Math.max(0, (innerW - line.width) * 0.5);
      else if (line.align === "right") startX = innerX + Math.max(0, innerW - line.width);
      const midY = cursorY + line.lineH * 0.5;
      let segX = startX;
      for (const seg of line.segments) {
        ctx.font = seg.fontStr;
        ctx.fillStyle = seg.color;
        ctx.fillText(seg.text, segX, midY);
        if (seg.underline && seg.text.trim()) {
          ctx.fillRect(segX, midY + seg.fontPx * 0.48, seg.width, Math.max(1, seg.fontPx * 0.07));
        }
        segX += seg.width;
      }
      lineRecords.push({
        text: line.text,
        yRatio: Math.max(0.01, Math.min(0.99, midY / canvasH)),
        xMinRatio: Math.max(0.01, Math.min(0.99, startX / canvasW)),
        xMaxRatio: Math.max(0.01, Math.min(0.99, (startX + line.width) / canvasW)),
        heightRatio: Math.max(0.012, line.lineH / canvasH),
      });
    }
    cursorY += line.lineH;
  }
  ctx.restore();
}

export async function renderSlideToCanvas(slide, presentation, entries, mediaCache, opts = {}) {
  const maxDim = opts.maxDim || 1600;
  const aspect = presentation.widthEmu / Math.max(1, presentation.heightEmu);
  const canvasW = aspect >= 1 ? maxDim : Math.max(320, Math.round(maxDim * aspect));
  const canvasH = aspect >= 1 ? Math.max(240, Math.round(maxDim / aspect)) : maxDim;
  const emuToPx = canvasW / presentation.widthEmu;
  const ptToPx = emuToPx * EMU_PER_POINT;

  const canvas = opts.canvasFactory
    ? opts.canvasFactory(canvasW, canvasH)
    : document.createElement("canvas");
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext("2d");

  // 1. Background
  ctx.save();
  const bg = slide.background;
  if (bg?.type === "gradient") {
    ctx.fillStyle = makeLinearGradient(ctx, bg.angleDeg, bg.stops, 0, 0, canvasW, canvasH);
    ctx.fillRect(0, 0, canvasW, canvasH);
  } else if (bg?.type === "image") {
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvasW, canvasH);
    const img = await decodeMediaAsset(entries, bg.mediaPath, mediaCache);
    if (img) ctx.drawImage(img, 0, 0, canvasW, canvasH);
  } else {
    ctx.fillStyle = bg?.color || "#FFFFFF";
    ctx.fillRect(0, 0, canvasW, canvasH);
  }
  ctx.restore();

  const lineRecords = [];

  // 2. Render Ops in Z-order
  for (const op of slide.ops || []) {
    const b = op.box;
    const px = b.x * emuToPx;
    const py = b.y * emuToPx;
    const pw = b.w * emuToPx;
    const ph = b.h * emuToPx;

    if (op.kind === "shape") {
      ctx.save();
      if (b.rotDeg || b.flipH || b.flipV) {
        const cx = px + pw / 2;
        const cy = py + ph / 2;
        ctx.translate(cx, cy);
        if (b.rotDeg) ctx.rotate((b.rotDeg * Math.PI) / 180);
        if (b.flipH || b.flipV) ctx.scale(b.flipH ? -1 : 1, b.flipV ? -1 : 1);
        ctx.translate(-cx, -cy);
      }

      if (op.geom === "line" || op.geom === "straightConnector1") {
        if (op.line) {
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + pw, py + ph);
          ctx.strokeStyle = op.line.color;
          ctx.lineWidth = Math.max(1, op.line.widthPt * ptToPx);
          if (op.line.dash && op.line.dash !== "solid") ctx.setLineDash([6, 4]);
          ctx.stroke();
        }
        ctx.restore();
        continue;
      }

      tracePresetGeometry(ctx, op.geom, px, py, pw, ph);
      if (op.fill?.type === "solid") {
        ctx.fillStyle = op.fill.color;
        ctx.fill();
      } else if (op.fill?.type === "gradient") {
        ctx.fillStyle = makeLinearGradient(ctx, op.fill.angleDeg, op.fill.stops, px, py, pw, ph);
        ctx.fill();
      } else if (op.fill?.type === "image") {
        const img = await decodeMediaAsset(entries, op.fill.mediaPath, mediaCache);
        if (img) {
          ctx.save();
          ctx.clip();
          ctx.drawImage(img, px, py, pw, ph);
          ctx.restore();
        }
      }
      if (op.line) {
        ctx.strokeStyle = op.line.color;
        ctx.lineWidth = Math.max(1, op.line.widthPt * ptToPx);
        if (op.line.dash && op.line.dash !== "solid") ctx.setLineDash([6, 4]);
        ctx.stroke();
      }
      ctx.restore();

      if (op.textData?.paragraphs?.length) {
        drawTextBlock(ctx, op.textData, {x: px, y: py, w: pw, h: ph}, canvasW, canvasH, ptToPx, lineRecords);
      }
    } else if (op.kind === "image") {
      const img = await decodeMediaAsset(entries, op.mediaPath, mediaCache);
      if (!img) continue;
      ctx.save();
      if (b.rotDeg) {
        const cx = px + pw / 2;
        const cy = py + ph / 2;
        ctx.translate(cx, cy);
        ctx.rotate((b.rotDeg * Math.PI) / 180);
        ctx.translate(-cx, -cy);
      }
      const crop = op.crop;
      if (crop && (crop.l || crop.t || crop.r || crop.b) && img.width && img.height) {
        const sx = Math.max(0, crop.l * img.width);
        const sy = Math.max(0, crop.t * img.height);
        const sw = Math.max(1, img.width * (1 - crop.l - crop.r));
        const sh = Math.max(1, img.height * (1 - crop.t - crop.b));
        ctx.drawImage(img, sx, sy, sw, sh, px, py, pw, ph);
      } else {
        ctx.drawImage(img, px, py, pw, ph);
      }
      if (op.line) {
        ctx.strokeStyle = op.line.color;
        ctx.lineWidth = Math.max(1, op.line.widthPt * ptToPx);
        ctx.strokeRect(px, py, pw, ph);
      }
      ctx.restore();
    } else if (op.kind === "table") {
      const colWidthsPx = op.colWidths.map(w => w * emuToPx);
      let rowY = py;
      for (const row of op.rows || []) {
        const rowH = row.h * emuToPx;
        let colX = px;
        let colCursor = 0;
        for (const cell of row.cells || []) {
          const span = Math.max(1, cell.gridSpan || 1);
          let cw = 0;
          for (let s = 0; s < span && colCursor + s < colWidthsPx.length; s++) {
            cw += colWidthsPx[colCursor + s];
          }
          if (!cw) cw = pw / Math.max(1, row.cells.length);
          colCursor += span;
          if (!cell.hMerge && !cell.vMerge) {
            if (cell.fill?.type === "solid") {
              ctx.fillStyle = cell.fill.color;
              ctx.fillRect(colX, rowY, cw, rowH);
            }
            ctx.strokeStyle = "rgba(100, 116, 139, 0.36)";
            ctx.lineWidth = Math.max(1, ptToPx * 0.75);
            ctx.strokeRect(colX, rowY, cw, rowH);
            if (cell.textData?.paragraphs?.length) {
              drawTextBlock(ctx, cell.textData, {x: colX, y: rowY, w: cw, h: rowH}, canvasW, canvasH, ptToPx, lineRecords);
            }
          }
          colX += cw;
        }
        rowY += rowH;
      }
    }
  }

  let jpegBytes;
  if (typeof canvas.toBlob === "function") {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.90));
    jpegBytes = new Uint8Array(await blob.arrayBuffer());
  } else {
    const dataUrl = canvas.toDataURL("image/jpeg", 0.90);
    const bin = atob(dataUrl.split(",")[1]);
    jpegBytes = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) jpegBytes[k] = bin.charCodeAt(k);
  }

  const fallbackLines = lineRecords.length
    ? lineRecords
    : (slide.plainText ? slide.plainText.split(/\r?\n/).filter(Boolean).map((txt, idx) => ({
      text: txt,
      yRatio: Math.min(0.92, 0.14 + idx * 0.08),
      xMinRatio: 0.08,
      xMaxRatio: 0.90,
      heightRatio: 0.05,
    })) : []);

  return {
    jpegBytes,
    lines: fallbackLines,
    fullText: [slide.plainText, slide.speakerNotes].filter(Boolean).join("\n"),
  };
}

export async function convertPptxToPdf(rawBytes, opts = {}) {
  const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
  if (!bytes.length || bytes.byteLength > MAX_PPTX_BYTES) {
    throw new Error("File PowerPoint phải có dữ liệu và không lớn hơn 50 MB.");
  }
  if (isLegacyPptFile("", bytes)) {
    throw new Error("Định dạng .ppt đời cũ chưa hỗ trợ trực tiếp. Hãy mở trong PowerPoint và lưu thành .pptx hoặc .pdf.");
  }

  opts.onProgress?.({current: 0, total: 0, message: "Đang giải nén file PowerPoint…"});
  const entries = await readZipEntries(bytes);
  const presentation = await parsePptxArchive(entries);

  const {PDFDocument, rgb} = await import("./vendor/pdf-lib/pdf-lib.esm.min.js");
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle("Gesture Slide Presentation");
  pdfDoc.setCreator("Gesture Slide HCI (.pptx importer)");

  const hasCanvas = typeof opts.canvasFactory === "function" || (typeof document !== "undefined" && typeof document.createElement === "function");
  const mediaCache = new Map();
  const slideTexts = [];

  for (let idx = 0; idx < presentation.slides.length; idx++) {
    const slide = presentation.slides[idx];
    opts.onProgress?.({
      current: idx + 1,
      total: presentation.slides.length,
      message: `Đang dựng slide ${idx + 1}/${presentation.slides.length}…`,
    });

    const page = pdfDoc.addPage([presentation.widthPt, presentation.heightPt]);
    if (hasCanvas) {
      const rendered = await renderSlideToCanvas(slide, presentation, entries, mediaCache, opts);
      const jpg = await pdfDoc.embedJpg(rendered.jpegBytes);
      page.drawImage(jpg, {x: 0, y: 0, width: presentation.widthPt, height: presentation.heightPt});
      slideTexts.push({
        page: idx + 1,
        fullText: rendered.fullText,
        lines: rendered.lines,
      });
    } else {
      // Headless Node unit-test fallback: valid landscape slide page + normalized line coordinates
      page.drawRectangle({
        x: 0, y: 0, width: presentation.widthPt, height: presentation.heightPt,
        color: rgb(0.98, 0.98, 0.99),
      });
      const fallbackLines = (slide.plainText || "").split(/\r?\n/).filter(Boolean).map((txt, li) => ({
        text: txt,
        yRatio: Math.min(0.92, 0.14 + li * 0.08),
        xMinRatio: 0.08,
        xMaxRatio: 0.88,
        heightRatio: 0.045,
      }));
      slideTexts.push({
        page: idx + 1,
        fullText: [slide.plainText, slide.speakerNotes].filter(Boolean).join("\n"),
        lines: fallbackLines,
      });
    }
  }

  const metadataBytes = utf8Encoder.encode(JSON.stringify({version: 1, slides: slideTexts}));
  await pdfDoc.attach(metadataBytes, "gesture_slide_text.json", {
    mimeType: "application/json",
    description: "Gesture Slide extracted PowerPoint slide text & line coordinates",
  });

  const pdfBytes = await pdfDoc.save();
  return {
    pdfBytes: pdfBytes instanceof Uint8Array ? pdfBytes : new Uint8Array(pdfBytes),
    pageCount: presentation.slides.length,
    widthPt: presentation.widthPt,
    heightPt: presentation.heightPt,
    slideTexts,
  };
}
