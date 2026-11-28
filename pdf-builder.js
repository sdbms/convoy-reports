// Zero-Dependency Offline Multi-Page A4 PDF-1.4 Builder

async function buildPdfBlobFromReport(report) {
  const canvases = await window.ReportRenderer.renderReportToCanvases(report);
  return buildPdfFromCanvases(canvases);
}

function buildPdfFromCanvases(canvases) {
  const enc = new TextEncoder();
  const chunks = [];
  let offset = 0;

  function pushBytes(u8) {
    chunks.push(u8);
    offset += u8.byteLength;
  }

  function pushAscii(str) {
    pushBytes(enc.encode(str));
  }

  // Object byte offsets (1-indexed; index 0 is free object)
  const objOffsets = [0];

  // PDF Header + binary marker
  pushAscii('%PDF-1.4\r\n');
  pushBytes(new Uint8Array([0x25, 0xFF, 0xFF, 0xFF, 0xFF, 0x0D, 0x0A]));

  const pageCount = canvases.length;
  // Object IDs:
  // 1 = Catalog
  // 2 = Pages
  // For page i (0..pageCount-1):
  //   pageObjId    = 3 + i * 3
  //   contentObjId = 4 + i * 3
  //   imageObjId   = 5 + i * 3
  const kidsRefs = [];
  for (let i = 0; i < pageCount; i++) {
    kidsRefs.push(`${3 + i * 3} 0 R`);
  }

  // Obj 1: Catalog
  objOffsets[1] = offset;
  pushAscii(`1 0 obj\r\n<< /Type /Catalog /Pages 2 0 R >>\r\nendobj\r\n`);

  // Obj 2: Pages
  objOffsets[2] = offset;
  pushAscii(
    `2 0 obj\r\n<< /Type /Pages /Kids [ ${kidsRefs.join(' ')} ] /Count ${pageCount} >>\r\nendobj\r\n`
  );

  const pageW = '595.28';
  const pageH = '841.89';

  for (let i = 0; i < pageCount; i++) {
    const canvas = canvases[i];
    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.90);
    const jpegBytes = window.ReportRenderer.dataUrlToBytes(jpegDataUrl);

    const pageObjId = 3 + i * 3;
    const contentObjId = 4 + i * 3;
    const imageObjId = 5 + i * 3;

    // Page Object
    objOffsets[pageObjId] = offset;
    pushAscii(
      `${pageObjId} 0 obj\r\n` +
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
      `/Resources << /XObject << /Im0 ${imageObjId} 0 R >> >> ` +
      `/Contents ${contentObjId} 0 R >>\r\n` +
      `endobj\r\n`
    );

    // Content Stream (draw full-page A4 image)
    const contentStream = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
    const contentBytes = enc.encode(contentStream);
    objOffsets[contentObjId] = offset;
    pushAscii(`${contentObjId} 0 obj\r\n<< /Length ${contentBytes.byteLength} >>\r\nstream\r\n`);
    pushBytes(contentBytes);
    pushAscii(`\r\nendstream\r\nendobj\r\n`);

    // Image XObject (DCTDecode raw JPEG)
    objOffsets[imageObjId] = offset;
    pushAscii(
      `${imageObjId} 0 obj\r\n` +
      `<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.byteLength} >>\r\n` +
      `stream\r\n`
    );
    pushBytes(jpegBytes);
    pushAscii(`\r\nendstream\r\nendobj\r\n`);
  }

  // Cross-reference table (strictly 20 bytes per entry: 18 chars + \r\n)
  const totalObjects = objOffsets.length;
  const xrefOffset = offset;
  pushAscii(`xref\r\n0 ${totalObjects}\r\n`);
  pushAscii('0000000000 65535 f\r\n');
  for (let id = 1; id < totalObjects; id++) {
    const padded = String(objOffsets[id]).padStart(10, '0');
    pushAscii(`${padded} 00000 n\r\n`);
  }

  // Trailer
  pushAscii(
    `trailer\r\n<< /Size ${totalObjects} /Root 1 0 R >>\r\nstartxref\r\n${xrefOffset}\r\n%%EOF\r\n`
  );

  return new Blob(chunks, { type: 'application/pdf' });
}

window.PdfBuilder = {
  buildPdfBlobFromReport,
  buildPdfFromCanvases
};
