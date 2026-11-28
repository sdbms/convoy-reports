// Zero-Dependency Offline Arabic RTL Word (.docx) OpenXML Builder

// Precompute CRC-32 lookup table for ZIP archive creation
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function createZipBlob(files, mimeType) {
  const enc = new TextEncoder();
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = enc.encode(file.name);
    const dataBytes =
      file.data instanceof Uint8Array ? file.data : enc.encode(String(file.data));
    const crc = crc32(dataBytes);
    const size = dataBytes.byteLength;

    // Local file header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.byteLength);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Signature
    lv.setUint16(4, 20, true);         // Version needed (2.0)
    lv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
    lv.setUint16(8, 0, true);          // Compression method: 0 (STORE)
    lv.setUint16(10, 0, true);         // Mod time
    lv.setUint16(12, 0x5821, true);    // Mod date
    lv.setUint32(14, crc, true);       // CRC-32
    lv.setUint32(18, size, true);      // Compressed size
    lv.setUint32(22, size, true);      // Uncompressed size
    lv.setUint16(26, nameBytes.byteLength, true);
    lv.setUint16(28, 0, true);         // Extra length
    localHeader.set(nameBytes, 30);

    // Central directory header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.byteLength);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Signature
    cv.setUint16(4, 20, true);         // Version made by
    cv.setUint16(6, 20, true);         // Version needed
    cv.setUint16(8, 0x0800, true);     // UTF-8 flag
    cv.setUint16(10, 0, true);         // Method: STORE
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5821, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.byteLength, true);
    cv.setUint16(30, 0, true);         // Extra length
    cv.setUint16(32, 0, true);         // Comment length
    cv.setUint16(34, 0, true);         // Disk number
    cv.setUint16(36, 0, true);         // Internal attrs
    cv.setUint32(38, 0, true);         // External attrs
    cv.setUint32(42, offset, true);    // Local header offset
    centralHeader.set(nameBytes, 46);

    localChunks.push(localHeader, dataBytes);
    centralChunks.push(centralHeader);
    offset += localHeader.byteLength + size;
  }

  const centralDirOffset = offset;
  let centralDirSize = 0;
  for (const c of centralChunks) centralDirSize += c.byteLength;

  // End of Central Directory record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralDirSize, true);
  ev.setUint32(16, centralDirOffset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localChunks, ...centralChunks, eocd], { type: mimeType });
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function makeRunXml(text, opts = {}) {
  const {
    bold = false,
    underline = false,
    color = '000000',
    sizePt = 14,
    rtl = true
  } = opts;
  const halfPt = Math.round(sizePt * 2);

  return `<w:r>
    <w:rPr>
      <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/>
      ${bold ? '<w:b/><w:bCs/>' : ''}
      <w:color w:val="${color}"/>
      <w:sz w:val="${halfPt}"/>
      <w:szCs w:val="${halfPt}"/>
      ${underline ? '<w:u w:val="single"/>' : ''}
      ${rtl ? '<w:rtl/>' : ''}
    </w:rPr>
    <w:t xml:space="preserve">${escapeXml(text)}</w:t>
  </w:r>`;
}

function makeRtlParagraphXml(runsXml, opts = {}) {
  const {
    center = false,
    spaceBefore = 40,
    spaceAfter = 90,
    line = 276,
    indentStart = 0,
    hanging = 0,
    keepNext = false
  } = opts;

  let indXml = '';
  if (indentStart > 0 || hanging > 0) {
    indXml = `<w:ind w:left="${indentStart}" ${hanging > 0 ? `w:hanging="${hanging}"` : ''}/>`;
  }

  return `<w:p>
    <w:pPr>
      <w:bidi/>
      ${keepNext ? '<w:keepNext/>' : ''}
      <w:spacing w:before="${spaceBefore}" w:after="${spaceAfter}" w:line="${line}" w:lineRule="auto"/>
      ${indXml}
      ${center ? '<w:jc w:val="center"/>' : ''}
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/>
        <w:rtl/>
      </w:rPr>
    </w:pPr>
    ${runsXml}
  </w:p>`;
}

function makeInlineImageDrawingXml(rId, docPrId, cxEmu, cyEmu) {
  return `<w:r>
    <w:drawing>
      <wp:inline distT="0" distB="0" distL="0" distR="0">
        <wp:extent cx="${cxEmu}" cy="${cyEmu}"/>
        <wp:effectExtent l="0" t="0" r="0" b="0"/>
        <wp:docPr id="${docPrId}" name="Photo ${docPrId}"/>
        <wp:cNvGraphicFramePr>
          <a:graphicFrameLocks noChangeAspect="1"/>
        </wp:cNvGraphicFramePr>
        <a:graphic>
          <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
            <pic:pic>
              <pic:nvPicPr>
                <pic:cNvPr id="${docPrId}" name="image${docPrId}.jpg"/>
                <pic:cNvPicPr/>
              </pic:nvPicPr>
              <pic:blipFill>
                <a:blip r:embed="${rId}"/>
                <a:stretch><a:fillRect/></a:stretch>
              </pic:blipFill>
              <pic:spPr>
                <a:xfrm>
                  <a:off x="0" y="0"/>
                  <a:ext cx="${cxEmu}" cy="${cyEmu}"/>
                </a:xfrm>
                <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
              </pic:spPr>
            </pic:pic>
          </a:graphicData>
        </a:graphic>
      </wp:inline>
    </w:drawing>
  </w:r>`;
}

async function buildDocxBlobFromReport(report) {
  const {
    formatCheckupPhrase,
    computeMedicalSummary,
    loadImageElement,
    packPhotoRows,
    renderCroppedCellJpeg
  } = window.ReportRenderer;

  const bodyElements = [];
  const mediaFiles = [];
  const imageRels = [];
  let imgCounter = 0;

  // 1. Main Title (Centered, Bold, Underlined, Dark Red #980000, 18pt)
  const mainTitle = (report.mainTitle || '').trim();
  if (mainTitle) {
    bodyElements.push(
      makeRtlParagraphXml(
        makeRunXml(mainTitle, { bold: true, underline: true, color: '980000', sizePt: 18 }),
        { center: true, spaceBefore: 0, spaceAfter: 180 }
      )
    );
  }

  // 2. Convoy Subtitle / Date (Right-aligned, Bold, Underlined, Black, 15pt)
  const subtitle = (report.convoySubtitle || '').trim();
  if (subtitle) {
    bodyElements.push(
      makeRtlParagraphXml(
        makeRunXml(subtitle, { bold: true, underline: true, color: '000000', sizePt: 15 }),
        { spaceBefore: 40, spaceAfter: 150 }
      )
    );
  }

  // 3. Location Line ("المكان:" in Bold Dark Green + value in Black, 14pt)
  const locationVal = (report.location || '').trim();
  if (locationVal) {
    bodyElements.push(
      makeRtlParagraphXml(
        makeRunXml('المكان: ', { bold: true, color: '2E7D32', sizePt: 14 }) +
          makeRunXml(locationVal, { bold: false, color: '000000', sizePt: 14 }),
        { spaceBefore: 20, spaceAfter: 150 }
      )
    );
  }

  // 4. Spiritual Report Section ("التقرير الروحي:" in Bold Dark Navy #1F4E79)
  const spiritualClean = (report.spiritualPoints || [])
    .map((p) => (p || '').trim())
    .filter(Boolean);

  if (report.includeSpiritual && spiritualClean.length > 0) {
    bodyElements.push(
      makeRtlParagraphXml(
        makeRunXml('التقرير الروحي:', { bold: true, color: '1F4E79', sizePt: 14.5 }),
        { spaceBefore: 60, spaceAfter: 80, keepNext: true }
      )
    );

    spiritualClean.forEach((pt, idx) => {
      const isLast = idx === spiritualClean.length - 1;
      bodyElements.push(
        makeRtlParagraphXml(
          makeRunXml(`-   ${pt}`, { bold: false, color: '000000', sizePt: 14 }),
          {
            spaceBefore: 10,
            spaceAfter: isLast ? 140 : 45,
            indentStart: 420,
            hanging: 240
          }
        )
      );
    });
  }

  // 5. Medical Report Section ("التقرير الطبي:" in Bold Burnt Orange #C55A11)
  const medSummary = computeMedicalSummary(report);
  const hasMedical =
    report.includeMedical &&
    (medSummary.total !== null ||
      medSummary.specialtyLines.length > 0 ||
      medSummary.extraLines.length > 0);

  if (hasMedical) {
    bodyElements.push(
      makeRtlParagraphXml(
        makeRunXml('التقرير الطبي:', { bold: true, color: 'C55A11', sizePt: 14.5 }),
        { spaceBefore: 60, spaceAfter: 80, keepNext: true }
      )
    );

    if (medSummary.total !== null) {
      bodyElements.push(
        makeRtlParagraphXml(
          makeRunXml(`-   عدد الكشوفات: ${formatCheckupPhrase(medSummary.total)}`, {
            bold: false,
            color: '000000',
            sizePt: 14
          }),
          { spaceBefore: 10, spaceAfter: 45, indentStart: 420, hanging: 240 }
        )
      );
    }

    if (report.medicalMode === 'detailed') {
      medSummary.specialtyLines.forEach((line) => {
        bodyElements.push(
          makeRtlParagraphXml(
            makeRunXml(`o   ${line}`, { bold: false, color: '000000', sizePt: 14 }),
            { spaceBefore: 10, spaceAfter: 45, indentStart: 880, hanging: 240 }
          )
        );
      });
    }

    medSummary.extraLines.forEach((note) => {
      bodyElements.push(
        makeRtlParagraphXml(
          makeRunXml(`-   ${note}`, { bold: false, color: '000000', sizePt: 14 }),
          { spaceBefore: 10, spaceAfter: 45, indentStart: 420, hanging: 240 }
        )
      );
    });
  }

  // 6. Optional Custom Free-Form Section
  const customTitle = (report.customSectionTitle || '').trim();
  const customLines = (report.customSectionContent || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (report.includeCustomSection && (customTitle || customLines.length > 0)) {
    if (customTitle) {
      const formattedHeader = customTitle.endsWith(':') ? customTitle : `${customTitle}:`;
      bodyElements.push(
        makeRtlParagraphXml(
          makeRunXml(formattedHeader, { bold: true, color: '1F4E79', sizePt: 14.5 }),
          { spaceBefore: 80, spaceAfter: 80, keepNext: true }
        )
      );
    }

    customLines.forEach((line) => {
      if (report.customSectionStyle === 'paragraph') {
        bodyElements.push(
          makeRtlParagraphXml(
            makeRunXml(line, { bold: false, color: '000000', sizePt: 14 }),
            { spaceBefore: 20, spaceAfter: 70 }
          )
        );
      } else {
        bodyElements.push(
          makeRtlParagraphXml(
            makeRunXml(`-   ${line}`, { bold: false, color: '000000', sizePt: 14 }),
            { spaceBefore: 10, spaceAfter: 45, indentStart: 420, hanging: 240 }
          )
        );
      }
    });
  }

  // 7. Photo Grid Rows (Borderless RTL Tables with exact A4 cell proportions)
  // 1 twip = 635 EMUs. Printable A4 width = 10006 twips.
  const TWIP_TO_EMU = 635;
  const photoRows = packPhotoRows(report.photos || []);

  for (const row of photoRows) {
    const cellsXml = [];

    for (const ph of row.items) {
      let img;
      try {
        img = await loadImageElement(ph.dataUrl);
      } catch (_) {
        continue;
      }

      let imgTwipW, imgTwipH, pixelCropW, pixelCropH;
      if (row.mode === 'small') {
        // 3 per row portrait
        imgTwipW = 3120;
        imgTwipH = 4080;
        pixelCropW = 720;
        pixelCropH = 942;
      } else if (row.mode === 'medium') {
        // 2 per row landscape
        if (row.items.length === 1) {
          imgTwipW = 6300;
          imgTwipH = 4725;
          pixelCropW = 1040;
          pixelCropH = 780;
        } else {
          imgTwipW = 4740;
          imgTwipH = 3600;
          pixelCropW = 960;
          pixelCropH = 729;
        }
      } else {
        // 'full' width photo preserving natural aspect ratio
        const iw = img.naturalWidth || img.width || 1280;
        const ih = img.naturalHeight || img.height || 860;
        const aspect = iw / ih;
        imgTwipW = 9360;
        imgTwipH = Math.round(imgTwipW / aspect);
        if (imgTwipH > 8800) {
          imgTwipH = 8800;
          imgTwipW = Math.round(imgTwipH * aspect);
        }
        pixelCropW = Math.min(1360, iw);
        pixelCropH = Math.max(120, Math.round(pixelCropW / aspect));
      }

      imgCounter += 1;
      const rId = `rIdImg${imgCounter}`;
      const mediaPath = `media/image${imgCounter}.jpg`;
      const jpegBytes = await renderCroppedCellJpeg(img, pixelCropW, pixelCropH);

      mediaFiles.push({ name: `word/${mediaPath}`, data: jpegBytes });
      imageRels.push(
        `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${mediaPath}"/>`
      );

      const cxEmu = imgTwipW * TWIP_TO_EMU;
      const cyEmu = imgTwipH * TWIP_TO_EMU;
      const cellTwipW = imgTwipW + 80;

      cellsXml.push(`<w:tc>
        <w:tcPr>
          <w:tcW w:w="${cellTwipW}" w:type="dxa"/>
          <w:tcMar>
            <w:top w:w="40" w:type="dxa"/>
            <w:bottom w:w="40" w:type="dxa"/>
            <w:left w:w="40" w:type="dxa"/>
            <w:right w:w="40" w:type="dxa"/>
          </w:tcMar>
        </w:tcPr>
        <w:p>
          <w:pPr>
            <w:spacing w:before="0" w:after="0"/>
            <w:jc w:val="center"/>
          </w:pPr>
          ${makeInlineImageDrawingXml(rId, imgCounter, cxEmu, cyEmu)}
        </w:p>
      </w:tc>`);
    }

    if (cellsXml.length > 0) {
      bodyElements.push(`<w:tbl>
        <w:tblPr>
          <w:bidiVisual/>
          <w:jc w:val="center"/>
          <w:tblBorders>
            <w:top w:val="none" w:sz="0" w:space="0" w:color="auto"/>
            <w:left w:val="none" w:sz="0" w:space="0" w:color="auto"/>
            <w:bottom w:val="none" w:sz="0" w:space="0" w:color="auto"/>
            <w:right w:val="none" w:sz="0" w:space="0" w:color="auto"/>
            <w:insideH w:val="none" w:sz="0" w:space="0" w:color="auto"/>
            <w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/>
          </w:tblBorders>
        </w:tblPr>
        <w:tr>
          <w:trPr><w:cantSplit/><w:jc w:val="center"/></w:trPr>
          ${cellsXml.join('\n')}
        </w:tr>
      </w:tbl>`);
    }
  }

  // 8. Coordinator Signature Line
  const coordLabel = (report.coordinatorLabel || '').trim();
  const coordName = (report.coordinatorName || '').trim();
  if (report.includeCoordinator && (coordLabel || coordName)) {
    const fullCoord = [coordLabel, coordName].filter(Boolean).join(' ');
    bodyElements.push(
      makeRtlParagraphXml(
        makeRunXml(fullCoord, { bold: true, color: '000000', sizePt: 14 }),
        { spaceBefore: 200, spaceAfter: 60 }
      )
    );
  }

  // Ensure at least one empty paragraph if report is completely blank
  if (bodyElements.length === 0) {
    bodyElements.push(makeRtlParagraphXml(makeRunXml('', {})));
  }

  // Section Properties: A4 size, margins, black page border frame, centered page number footer, RTL section
  const sectPrXml = `<w:sectPr>
    <w:footerReference w:type="default" r:id="rIdFooter1"/>
    <w:pgSz w:w="11906" w:h="16838"/>
    <w:pgMar w:top="920" w:right="950" w:bottom="980" w:left="950" w:header="480" w:footer="520" w:gutter="0"/>
    <w:pgBorders w:offsetFrom="page">
      <w:top w:val="single" w:sz="18" w:space="24" w:color="000000"/>
      <w:left w:val="single" w:sz="18" w:space="24" w:color="000000"/>
      <w:bottom w:val="single" w:sz="18" w:space="24" w:color="000000"/>
      <w:right w:val="single" w:sz="18" w:space="24" w:color="000000"/>
    </w:pgBorders>
    <w:bidi/>
  </w:sectPr>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document
  xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
    ${bodyElements.join('\n')}
    ${sectPrXml}
  </w:body>
</w:document>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/>
        <w:sz w:val="28"/>
        <w:szCs w:val="28"/>
        <w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="ar-EG"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:bidi/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
</w:styles>`;

  const footer1Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:p>
    <w:pPr>
      <w:jc w:val="center"/>
      <w:spacing w:before="0" w:after="0"/>
    </w:pPr>
    <w:fldSimple w:instr=" PAGE ">
      <w:r>
        <w:rPr>
          <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>
          <w:sz w:val="24"/>
          <w:szCs w:val="24"/>
        </w:rPr>
        <w:t>1</w:t>
      </w:r>
    </w:fldSimple>
  </w:p>
</w:ftr>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Default Extension="jpeg" ContentType="image/jpeg"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rIdFooter1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
  ${imageRels.join('\n  ')}
</Relationships>`;

  const zipEntries = [
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'word/document.xml', data: documentXml },
    { name: 'word/styles.xml', data: stylesXml },
    { name: 'word/footer1.xml', data: footer1Xml },
    { name: 'word/_rels/document.xml.rels', data: docRelsXml },
    ...mediaFiles
  ];

  return createZipBlob(
    zipEntries,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

window.DocxBuilder = {
  buildDocxBlobFromReport
};
