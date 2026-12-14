// Run with Node: node tests/frontend/pptx_importer.test.mjs
import {deflateRawSync} from 'node:zlib';
import {
  isPptxFile,
  isLegacyPptFile,
  readZipEntries,
  parseXml,
  parsePptxArchive,
  convertPptxToPdf,
} from '../../Frontend/pptx_importer.js';
import {PDFDocument} from '../../Frontend/vendor/pdf-lib/pdf-lib.esm.min.js';

const assert = (value, message) => { if (!value) throw new Error(message); };
const results = [];

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function buildZip(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const {name, data, deflate = true, bit3 = false} of entries) {
    const raw = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data);
    const compressed = deflate ? deflateRawSync(raw) : raw;
    const method = deflate ? 8 : 0;
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(raw);
    const flags = bit3 ? 0x0008 : 0x0000;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(flags, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(bit3 ? 0 : crc, 14);
    lfh.writeUInt32LE(bit3 ? 0 : compressed.length, 18);
    lfh.writeUInt32LE(bit3 ? 0 : raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);

    localParts.push(lfh, nameBuf, compressed);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(flags, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(compressed.length, 20);
    cdh.writeUInt32LE(raw.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt32LE(offset, 42);
    cdParts.push(cdh, nameBuf);

    offset += 30 + nameBuf.length + compressed.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return new Uint8Array(Buffer.concat([...localParts, cdBuf, eocd]));
}

// 1x1 PNG sample
const tinyPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

// Build synthetic 2-slide Vietnamese PPTX (with bit-3 DEFLATE streaming entries + STORE PNG)
const pptxBytes = buildZip([
  {
    name: 'ppt/presentation.xml',
    bit3: true,
    data: `<?xml version="1.0" encoding="UTF-8"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst>
    <p:sldId id="256" r:id="rId1"/>
    <p:sldId id="257" r:id="rId2"/>
  </p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000"/>
</p:presentation>`,
  },
  {
    name: 'ppt/_rels/presentation.xml.rels',
    data: `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>
</Relationships>`,
  },
  {
    name: 'ppt/theme/theme1.xml',
    data: `<?xml version="1.0" encoding="UTF-8"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <a:themeElements>
    <a:clrScheme name="Office">
      <a:dk1><a:srgbClr val="111827"/></a:dk1>
      <a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
      <a:accent1><a:srgbClr val="2563EB"/></a:accent1>
    </a:clrScheme>
  </a:themeElements>
</a:theme>`,
  },
  {
    name: 'ppt/slideLayouts/slideLayout1.xml',
    data: `<?xml version="1.0" encoding="UTF-8"?>
<p:sldLayout xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="1" name="Title"/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="609600" y="381000"/><a:ext cx="10972800" cy="1143000"/></a:xfrm></p:spPr>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Body"/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="609600" y="1752600"/><a:ext cx="10972800" cy="4191000"/></a:xfrm></p:spPr>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sldLayout>`,
  },
  {
    name: 'ppt/slides/slide1.xml',
    bit3: true,
    data: `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
        <p:txBody>
          <a:p><a:r><a:t>Giới thiệu Tương tác Cử chỉ &amp; Giọng nói</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Content 2"/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>
        <p:txBody>
          <a:p><a:r><a:t>Lướt 2 ngón mượt mà &amp; Quẹt chuyển Slide tự nhiên</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`,
  },
  {
    name: 'ppt/slides/_rels/slide1.xml.rels',
    data: `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
</Relationships>`,
  },
  {
    name: 'ppt/slides/slide2.xml',
    data: `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    <p:spTree>
      <p:pic>
        <p:blipFill><a:blip r:embed="rImg1"/></p:blipFill>
        <p:spPr><a:xfrm><a:off x="609600" y="609600"/><a:ext cx="3657600" cy="2743200"/></a:xfrm></p:spPr>
      </p:pic>
      <p:graphicFrame>
        <p:xfrm><a:off x="4572000" y="1524000"/><a:ext cx="6858000" cy="2400000"/></p:xfrm>
        <a:graphic><a:graphicData><a:tbl>
          <a:tblGrid><a:gridCol w="3429000"/><a:gridCol w="3429000"/></a:tblGrid>
          <a:tr h="1200000">
            <a:tc><a:txBody><a:p><a:r><a:t>Chỉ số</a:t></a:r></a:p></a:txBody></a:tc>
            <a:tc><a:txBody><a:p><a:r><a:t>Kết quả</a:t></a:r></a:p></a:txBody></a:tc>
          </a:tr>
          <a:tr h="1200000">
            <a:tc><a:txBody><a:p><a:r><a:t>Điểm SUS</a:t></a:r></a:p></a:txBody></a:tc>
            <a:tc><a:txBody><a:p><a:r><a:t>86.5 / 100</a:t></a:r></a:p></a:txBody></a:tc>
          </a:tr>
        </a:tbl></a:graphicData></a:graphic>
      </p:graphicFrame>
    </p:spTree>
  </p:cSld>
</p:sld>`,
  },
  {
    name: 'ppt/slides/_rels/slide2.xml.rels',
    data: `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/img1.png"/>
  <Relationship Id="rNote" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide2.xml"/>
</Relationships>`,
  },
  {
    name: 'ppt/notesSlides/notesSlide2.xml',
    data: `<?xml version="1.0" encoding="UTF-8"?>
<p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Ghi chú thuyết trình trang 2</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>
</p:notes>`,
  },
  {name: 'ppt/media/img1.png', data: tinyPng, deflate: false},
]);

// 1. File type & legacy .ppt detection
assert(isPptxFile('Bai_giang.pptx') && !isPptxFile('Bai_giang.pdf'), 'isPptxFile extension check failed');
assert(isLegacyPptFile('old.ppt') && isLegacyPptFile('', new Uint8Array([0xD0, 0xCF, 0x11, 0xE0, 0x00])), 'isLegacyPptFile check failed');
results.push('isPptxFile & isLegacyPptFile verified');

// 2. Bit-3 ZIP + STORE unpacking & OOXML inheritance parsing
const entries = await readZipEntries(pptxBytes);
assert(entries.has('ppt/slides/slide1.xml') && entries.has('ppt/media/img1.png'), 'ZIP Central Directory unpacking failed');
const parsedXml = parseXml('<a:t>Xin chào &amp; cảm ơn</a:t>');
assert(parsedXml.localName === 't' && parsedXml.text === 'Xin chào & cảm ơn', 'parseXml entity/namespace failed');

const pres = await parsePptxArchive(entries);
assert(pres.widthPt === 960 && pres.heightPt === 540, `Expected 16:9 960x540 pt, got ${pres.widthPt}x${pres.heightPt}`);
assert(pres.slides.length === 2, `Expected 2 slides, got ${pres.slides.length}`);
assert(pres.slides[0].ops.length === 2, 'Slide 1 must inherit layout placeholder geometry for both shapes');
assert(pres.slides[0].plainText.includes('Giới thiệu Tương tác Cử chỉ & Giọng nói'), 'Slide 1 Vietnamese text missing');
assert(pres.slides[1].ops.some(op => op.kind === 'image' && op.mediaPath === 'ppt/media/img1.png'), 'Slide 2 embedded image missing');
assert(pres.slides[1].ops.some(op => op.kind === 'table' && op.rows.length === 2), 'Slide 2 table missing');
assert(pres.slides[1].speakerNotes.includes('Ghi chú thuyết trình trang 2'), 'Slide 2 speaker notes missing');
results.push('ZIP bit-3 DEFLATE, layout placeholder inheritance, table, image & speaker notes verified');

// 3. Full PPTX -> PDF conversion & embedded slide text verification
const progressTicks = [];
const converted = await convertPptxToPdf(pptxBytes, {
  onProgress: info => progressTicks.push(info.current),
});
assert(new TextDecoder().decode(converted.pdfBytes.slice(0, 5)) === '%PDF-', 'Converted PPTX must produce valid %PDF- bytes');
assert(converted.pageCount === 2 && converted.slideTexts.length === 2, 'Converted page count mismatch');
assert(progressTicks.includes(1) && progressTicks.includes(2), 'onProgress ticks missing');

const reloaded = await PDFDocument.load(converted.pdfBytes);
assert(reloaded.getPageCount() === 2, 'pdf-lib reloaded page count mismatch');
const sz0 = reloaded.getPage(0).getSize();
assert(Math.round(sz0.width) === 960 && Math.round(sz0.height) === 540, 'Converted slide page must preserve 960x540 landscape size');

// 4. Reject legacy OLE2 .ppt clearly
let legacyErr = '';
try {
  await convertPptxToPdf(new Uint8Array([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]));
} catch (err) {
  legacyErr = err.message;
}
assert(legacyErr.includes('.ppt'), 'Legacy .ppt must throw helpful Vietnamese message');
results.push('convertPptxToPdf 16:9 landscape PDF output & legacy .ppt rejection verified');

console.log(results);
