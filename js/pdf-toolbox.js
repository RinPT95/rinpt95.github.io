/**
 * ScanRinPro v3.0.0 — PDF Toolbox, E-Signature, Password Encryption & Office Converter
 * [LOCKED & VERIFIED] Tier 2 Document Processing & Format Conversion Module
 *
 * Capabilities:
 * 1. Clean Space-Separated Filename Formatter (0% '_' across .pdf, .doc, .xls, .jpg, .png, .txt)
 * 2. Page Range Parser ("1-3, 5") for PDF Split / Extraction & Compression Presets
 * 3. Standard 128-bit PDF Password Protection (/Encrypt userPassword & ownerPassword)
 * 4. Electronic Signature Pad Helper & Automatic Transparent Background Signature Extractor
 * 5. Diagonal Security Watermark Overlay
 * 6. Bi-directional Format Conversion:
 *    - Scan / PDF -> Word (.doc OOXML-HTML), Excel (.xls SpreadsheetML table reconstruction), JPG/PNG, TXT
 *    - Word (.docx), Excel (.xlsx/.csv), TXT -> Paginated High-DPI A4 Canvases -> PDF
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.PdfToolbox = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAMMOTH_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.8.0/mammoth.browser.min.js';
    const XLSX_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';

    /**
     * Strictly removes ALL underscores (_) and illegal chars, normalizes spaces,
     * and attaches the requested clean extension (e.g. 'pdf', 'doc', 'xls', 'jpg', 'txt').
     */
    function formatCleanFilename(rawInput, ext = 'pdf', fallbackBase = 'Tai lieu scan A4') {
        const cleanExt = String(ext || 'pdf').replace(/^\.+/, '').toLowerCase();
        let base = String(rawInput || '').trim();
        base = base.replace(/\.(pdf|docx?|xlsx?|csv|jpe?g|png|txt|scanrin)(\.json)?$/i, '');
        base = base
            .replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, '$1\u2215$2\u2215$3')
            .replace(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/g, (_, h1, m1, s1) => (s1 ? `${h1}\u2236${m1}\u2236${s1}` : `${h1}\u2236${m1}`))
            .replace(/_+/g, ' ')
            .replace(/[\\/:*?"<>|]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

        if (!base) {
            base = String(fallbackBase || 'Tai lieu scan A4')
                .replace(/\.[a-z0-9]+$/i, '')
                .replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, '$1\u2215$2\u2215$3')
                .replace(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/g, (_, h1, m1, s1) => (s1 ? `${h1}\u2236${m1}\u2236${s1}` : `${h1}\u2236${m1}`))
                .replace(/_+/g, ' ')
                .replace(/[\\/:*?"<>|]+/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
        }
        return `${base}.${cleanExt}`;
    }

    /**
     * Parses page range strings like "", "all", "1-3, 5, 8-9" into 0-based page indices.
     */
    function parsePageRange(rangeSpec, totalPages) {
        const total = Math.max(0, Number(totalPages) || 0);
        if (total === 0) return [];
        const raw = String(rangeSpec || '').trim().toLowerCase();
        if (!raw || raw === 'all' || raw === 'tat ca' || raw === '*') {
            return Array.from({ length: total }, (_, i) => i);
        }

        const indices = [];
        const seen = new Set();
        const parts = raw.split(/[,;]+/);
        for (const part of parts) {
            const p = part.trim();
            if (!p) continue;
            const mRange = /^(\d+)\s*-\s*(\d+)$/.exec(p);
            if (mRange) {
                let a = parseInt(mRange[1], 10);
                let b = parseInt(mRange[2], 10);
                if (a > b) { const t = a; a = b; b = t; }
                for (let k = a; k <= b; k++) {
                    const idx = k - 1;
                    if (idx >= 0 && idx < total && !seen.has(idx)) {
                        seen.add(idx);
                        indices.push(idx);
                    }
                }
            } else if (/^\d+$/.test(p)) {
                const idx = parseInt(p, 10) - 1;
                if (idx >= 0 && idx < total && !seen.has(idx)) {
                    seen.add(idx);
                    indices.push(idx);
                }
            }
        }
        return indices.length ? indices : Array.from({ length: total }, (_, i) => i);
    }

    /**
     * Removes white/gray paper background from an uploaded signature or stamp RGBA buffer,
     * leaving crisp transparent ink/stamp strokes.
     * inkTint: 'original' | 'blue' | 'black' | 'red'
     */
    function extractTransparentSignatureBuffer(srcData, w, h, inkTint = 'original') {
        const out = new Uint8ClampedArray(srcData);
        const lumHist = new Int32Array(256);
        let samples = 0;

        for (let i = 0; i < out.length; i += 16) {
            const lum = (0.299 * out[i] + 0.587 * out[i + 1] + 0.114 * out[i + 2]) | 0;
            lumHist[lum]++;
            samples++;
        }

        let acc = 0;
        let paperWhite = 225;
        for (let l = 0; l < 256; l++) {
            acc += lumHist[l];
            if (acc >= samples * 0.80) {
                paperWhite = Math.max(150, l);
                break;
            }
        }

        const cutHigh = paperWhite * 0.88;
        const cutLow = paperWhite * 0.62;

        for (let i = 0; i < out.length; i += 4) {
            if (out[i + 3] < 10) continue;
            const r = out[i], g = out[i + 1], b = out[i + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const sat = Math.max(r, g, b) - Math.min(r, g, b);

            // Preserve colored stamps/blue pen even if medium brightness
            const effectiveLum = lum - sat * 0.55;

            if (effectiveLum >= cutHigh) {
                out[i + 3] = 0;
            } else {
                const alpha = effectiveLum <= cutLow
                    ? 255
                    : Math.round(255 * (1 - (effectiveLum - cutLow) / Math.max(1, cutHigh - cutLow)));
                out[i + 3] = alpha;

                if (inkTint === 'blue') {
                    out[i] = 14; out[i + 1] = 62; out[i + 2] = 168;
                } else if (inkTint === 'black') {
                    out[i] = 17; out[i + 1] = 24; out[i + 2] = 39;
                } else if (inkTint === 'red') {
                    out[i] = 202; out[i + 1] = 30; out[i + 2] = 30;
                }
            }
        }
        return { width: w, height: h, data: out };
    }

    function extractTransparentSignatureCanvas(srcCanvas, inkTint = 'original') {
        const ctx = srcCanvas.getContext('2d');
        const img = ctx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
        const res = extractTransparentSignatureBuffer(img.data, srcCanvas.width, srcCanvas.height, inkTint);
        const out = document.createElement('canvas');
        out.width = srcCanvas.width;
        out.height = srcCanvas.height;
        out.getContext('2d').putImageData(new ImageData(res.data, res.width, res.height), 0, 0);
        return out;
    }

    const RINPDF_COMPRESS_PRESETS = {
        high_quality: { maxDpi: 350, jpegQuality: 0.96, reductionBand: '5–10%', label: 'Studio HD sắc nét (350 DPI)' },
        low:          { maxDpi: 280, jpegQuality: 0.90, reductionBand: '5–10%', label: 'Nén nhẹ chuẩn RinPDF (5–10%)' },
        balanced:     { maxDpi: 220, jpegQuality: 0.80, reductionBand: '20–30%', label: 'Cân bằng chuẩn RinPDF (20–30%)' },
        compact:      { maxDpi: 155, jpegQuality: 0.64, reductionBand: '40–60%', label: 'Nén cao gửi Mail/Zalo (40–60%)' }
    };

    function formatFileSizeAuto(bytes) {
        const b = Math.max(0, Number(bytes) || 0);
        if (b < 1024) return `${b} B`;
        const kb = b / 1024;
        if (kb < 1024) return `${kb.toFixed(1)} KB`;
        return `${(kb / 1024).toFixed(2)} MB`;
    }

    /**
     * Composites diagonal security watermark + placed electronic signatures onto a page canvas
     * at target export DPI, returning a ready JPEG DataURL.
     */
    function composePageForPdfExport(pageCanvas, pageIdx, totalSelected, options = {}) {
        const compression = options.compressionLevel || 'high_quality';
        const preset = RINPDF_COMPRESS_PRESETS[compression] || RINPDF_COMPRESS_PRESETS.high_quality;
        const targetDpi = Math.min(Number(options.dpi) || 300, preset.maxDpi);
        const jpegQuality = preset.jpegQuality;

        const drawWmm = options.drawWmm || 198;
        const drawHmm = options.drawHmm || 285;
        const maxSide = 7016;
        let pxW = Math.max(120, Math.round((drawWmm / 25.4) * targetDpi));
        let pxH = Math.max(120, Math.round((drawHmm / 25.4) * targetDpi));
        if (pxW > maxSide || pxH > maxSide) {
            const r = Math.min(maxSide / pxW, maxSide / pxH);
            pxW = Math.round(pxW * r);
            pxH = Math.round(pxH * r);
        }

        const out = document.createElement('canvas');
        out.width = pxW;
        out.height = pxH;
        const ctx = out.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pxW, pxH);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(pageCanvas, 0, 0, pxW, pxH);

        // 1. Optional Security Watermark (tiled diagonal translucent text)
        const wmText = String(options.watermarkText || '').trim();
        if (wmText) {
            ctx.save();
            const fontPx = Math.max(18, Math.round(Math.min(pxW, pxH) * 0.045));
            ctx.font = `700 ${fontPx}px Inter, Arial, sans-serif`;
            ctx.fillStyle = 'rgba(100, 116, 139, 0.18)';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.translate(pxW * 0.5, pxH * 0.5);
            ctx.rotate((-32 * Math.PI) / 180);

            const stepX = Math.max(fontPx * 7, pxW * 0.55);
            const stepY = Math.max(fontPx * 4.5, pxH * 0.30);
            for (let y = -pxH; y <= pxH; y += stepY) {
                for (let x = -pxW; x <= pxW; x += stepX) {
                    ctx.fillText(wmText, x, y);
                }
            }
            ctx.restore();
        }

        // 2. Electronic Signatures & Stamps
        const sigs = Array.isArray(options.signatures) ? options.signatures : [];
        for (const sig of sigs) {
            if (!sig || !sig.imgElement) continue;
            const isLastPage = typeof options.isLastSelected === 'boolean'
                ? options.isLastSelected
                : (pageIdx === totalSelected - 1);
            const applies =
                sig.targetPage === 'all' ||
                (sig.targetPage === 'last' && isLastPage) ||
                Number(sig.targetPage) === pageIdx;
            if (!applies) continue;

            const wPct = Math.max(5, Math.min(80, Number(sig.widthPct) || 24)) / 100;
            const sigW = Math.round(pxW * wPct);
            const aspect = (sig.imgElement.naturalHeight || sig.imgElement.height || 100) /
                Math.max(1, sig.imgElement.naturalWidth || sig.imgElement.width || 220);
            const sigH = Math.round(sigW * aspect);

            const xPct = Math.max(0, Math.min(95, Number(sig.xPct) ?? 65)) / 100;
            const yPct = Math.max(0, Math.min(95, Number(sig.yPct) ?? 78)) / 100;
            const dx = Math.min(pxW - sigW, Math.round(pxW * xPct));
            const dy = Math.min(pxH - sigH, Math.round(pxH * yPct));

            ctx.drawImage(sig.imgElement, Math.max(0, dx), Math.max(0, dy), sigW, sigH);
        }

        return out.toDataURL('image/jpeg', jpegQuality);
    }

    /**
     * Builds a jsPDF instance with optional 128-bit password encryption (/Encrypt),
     * page range splitting, compression, watermark, and signatures.
     */
    function createConfiguredJsPdf(jsPDFClass, pageOrient = 'portrait', options = {}) {
        const pdfOpts = {
            orientation: pageOrient,
            unit: 'mm',
            format: options.format || 'a4',
            compress: true
        };

        const pwd = String(options.userPassword || '').trim();
        if (pwd) {
            pdfOpts.encryption = {
                userPassword: pwd,
                ownerPassword: String(options.ownerPassword || pwd + '_owner'),
                userPermissions: options.allowPrinting === false ? [] : ['print']
            };
        }
        return new jsPDFClass(pdfOpts);
    }

    /* =========================================================================
       BI-DIRECTIONAL FORMAT CONVERSION (WORD .DOC, EXCEL .XLS, TXT, OFFICE -> PDF)
       ========================================================================= */

    function escapeXml(str) {
        return String(str || '').replace(/[&<>"']/g, m => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
        }[m]));
    }

    /**
     * Builds a Microsoft Word compatible UTF-8 Document (.doc OOXML-HTML)
     * containing recognized editable OCR text paragraphs + optional high-res page scan images.
     */
    function buildWordDocumentHtml(pages, docTitle = 'Tai lieu scan A4', includeImages = true) {
        const bodySections = pages.map((p, idx) => {
            const pageBreak = idx > 0 ? '<br clear="all" style="page-break-before:always" />' : '';
            const ocrParagraphs = p.ocrText
                ? p.ocrText
                    .split(/\r?\n/)
                    .map(line => line.trim())
                    .filter(Boolean)
                    .map(line => `<p style="margin:0 0 8pt 0; font-family:'Times New Roman',serif; font-size:12pt; line-height:1.45;">${escapeXml(line)}</p>`)
                    .join('\n')
                : '';

            const imgBlock = (includeImages && p.dataUrl)
                ? `<div style="text-align:center; margin:6pt 0 12pt 0;"><img src="${p.dataUrl}" width="620" style="max-width:100%; height:auto;" /></div>`
                : '';

            const fallbackNotice = (!ocrParagraphs && !imgBlock)
                ? `<p style="font-family:Arial,sans-serif; font-size:11pt; color:#64748b;">(Trang ${idx + 1})</p>`
                : '';

            return `${pageBreak}\n<div class="WordSection">${ocrParagraphs}${imgBlock}${fallbackNotice}</div>`;
        }).join('\n');

        return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8">
<title>${escapeXml(docTitle)}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>
  @page { size: 21cm 29.7cm; margin: 1.8cm 1.8cm 1.8cm 2.2cm; }
  body { font-family: 'Times New Roman', Times, serif; font-size: 12pt; color: #111827; }
</style>
</head>
<body>
${bodySections}
</body>
</html>`;
    }

    /**
     * Reconstructs table rows and columns from OCR word bounding boxes (or lines)
     * and generates a multi-sheet UTF-8 Excel SpreadsheetML (.xls) file.
     */
    function reconstructTableRowsFromOcr(ocrResult) {
        if (!ocrResult) return [['Chưa chạy OCR cho trang này — Hãy bấm Nhận diện OCR 41 ngôn ngữ để tách bảng dữ liệu.']];

        const words = Array.isArray(ocrResult.words) && ocrResult.words.length
            ? ocrResult.words.slice()
            : null;

        if (!words) {
            const rawLines = String(ocrResult.fullText || '').split(/\r?\n/).filter(s => s.trim());
            return rawLines.map(ln => ln.split(/\t|\s{2,}/).map(c => c.trim()).filter(Boolean));
        }

        // Group words into horizontal rows by vertical center proximity
        words.sort((a, b) => ((a.bbox.y0 + a.bbox.y1) * 0.5) - ((b.bbox.y0 + b.bbox.y1) * 0.5));
        const rowGroups = [];
        for (const wd of words) {
            const cy = (wd.bbox.y0 + wd.bbox.y1) * 0.5;
            const h = Math.max(8, wd.bbox.y1 - wd.bbox.y0);
            let placed = false;
            for (let r = rowGroups.length - 1; r >= 0; r--) {
                if (Math.abs(cy - rowGroups[r].cy) <= Math.max(h, rowGroups[r].avgH) * 0.58) {
                    rowGroups[r].items.push(wd);
                    const n = rowGroups[r].items.length;
                    rowGroups[r].cy = (rowGroups[r].cy * (n - 1) + cy) / n;
                    placed = true;
                    break;
                }
            }
            if (!placed) {
                rowGroups.push({ cy, avgH: h, items: [wd] });
            }
        }

        // Inside each row, merge words separated by small spaces into phrases, and split across wide column gaps
        return rowGroups.map(rg => {
            const sorted = rg.items.sort((a, b) => a.bbox.x0 - b.bbox.x0);
            const cells = [];
            let curText = '';
            let prevX1 = null;
            const gapThreshold = Math.max(22, rg.avgH * 1.45);

            for (const item of sorted) {
                if (prevX1 !== null && (item.bbox.x0 - prevX1) > gapThreshold) {
                    if (curText) cells.push(curText.trim());
                    curText = item.text;
                } else {
                    curText += (curText ? ' ' : '') + item.text;
                }
                prevX1 = item.bbox.x1;
            }
            if (curText) cells.push(curText.trim());
            return cells;
        }).filter(r => r.length > 0);
    }

    function buildExcelSpreadsheetXml(pagesWithOcr) {
        const worksheets = pagesWithOcr.map((p, idx) => {
            const sheetName = `Trang ${idx + 1}`;
            const rows = reconstructTableRowsFromOcr(p.ocrResult);
            const rowsXml = rows.map(cells => {
                const cellsXml = cells.map(val => {
                    const numCheck = /^-?\d+([.,]\d+)?$/.test(val) ? val.replace(',', '.') : null;
                    if (numCheck !== null && !/^0\d+/.test(val)) {
                        return `<Cell><Data ss:Type="Number">${numCheck}</Data></Cell>`;
                    }
                    return `<Cell><Data ss:Type="String">${escapeXml(val)}</Data></Cell>`;
                }).join('');
                return `<Row>${cellsXml}</Row>`;
            }).join('\n');

            return `<Worksheet ss:Name="${escapeXml(sheetName)}"><Table>${rowsXml}</Table></Worksheet>`;
        }).join('\n');

        return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
${worksheets}
</Workbook>`;
    }

    function loadScriptOnce(src, globalKey) {
        if (typeof window !== 'undefined' && window[globalKey]) {
            return Promise.resolve(window[globalKey]);
        }
        return new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src;
            s.async = true;
            s.onload = () => (window[globalKey] ? resolve(window[globalKey]) : reject(new Error(`Không nạp được ${globalKey}`)));
            s.onerror = () => reject(new Error(`Không thể tải thư viện chuyển đổi (${globalKey})`));
            document.head.appendChild(s);
        });
    }

    // Renders structured text lines or table rows onto crisp paginated A4 Canvases (1654 x 2339 px @ 200 DPI)
    function renderTextLinesToA4Canvases(linesOrRows, baseTitle = 'Tai lieu Office') {
        const W = 1654, H = 2339;
        const marginX = 130, marginY = 140;
        const maxW = W - marginX * 2;
        const lineHeight = 42;
        const maxLinesPerPage = Math.floor((H - marginY * 2) / lineHeight);

        const measureCanvas = document.createElement('canvas');
        const mCtx = measureCanvas.getContext('2d');
        mCtx.font = '500 26px Inter, Arial, sans-serif';

        const wrappedLines = [];
        for (const item of linesOrRows) {
            if (Array.isArray(item)) {
                // Table row representation
                wrappedLines.push({ type: 'table_row', cells: item.map(c => String(c ?? '')) });
                continue;
            }
            const raw = String(item || '');
            if (!raw.trim()) {
                wrappedLines.push({ type: 'text', text: '' });
                continue;
            }
            const words = raw.split(/\s+/);
            let cur = '';
            for (const wd of words) {
                const test = cur ? `${cur} ${wd}` : wd;
                if (mCtx.measureText(test).width > maxW && cur) {
                    wrappedLines.push({ type: 'text', text: cur });
                    cur = wd;
                } else {
                    cur = test;
                }
            }
            if (cur) wrappedLines.push({ type: 'text', text: cur });
        }

        if (!wrappedLines.length) {
            wrappedLines.push({ type: 'text', text: '(Tệp trống)' });
        }

        const results = [];
        const totalPages = Math.max(1, Math.ceil(wrappedLines.length / maxLinesPerPage));

        for (let p = 0; p < totalPages; p++) {
            const c = document.createElement('canvas');
            c.width = W;
            c.height = H;
            const ctx = c.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, W, H);

            ctx.fillStyle = '#111827';
            ctx.font = '500 26px Inter, Arial, sans-serif';
            ctx.textBaseline = 'top';

            const slice = wrappedLines.slice(p * maxLinesPerPage, (p + 1) * maxLinesPerPage);
            let y = marginY;

            for (const entry of slice) {
                if (entry.type === 'table_row') {
                    const cols = Math.max(1, Math.min(8, entry.cells.length));
                    const colW = maxW / cols;
                    ctx.strokeStyle = '#cbd5e1';
                    ctx.lineWidth = 1.5;
                    for (let k = 0; k < cols; k++) {
                        const cx = marginX + k * colW;
                        ctx.strokeRect(cx, y - 4, colW, lineHeight);
                        ctx.fillStyle = '#0f172a';
                        ctx.fillText(entry.cells[k].slice(0, 38), cx + 10, y + 4, colW - 20);
                    }
                } else {
                    ctx.fillStyle = '#111827';
                    ctx.fillText(entry.text, marginX, y);
                }
                y += lineHeight;
            }

            results.push({
                canvas: c,
                name: totalPages > 1 ? `${baseTitle} - Trang ${p + 1}` : baseTitle,
                isFromPdf: true
            });
        }
        return results;
    }

    /**
     * Converts Office files (.docx, .xlsx, .xls, .csv, .txt) into paginated A4 Canvases
     * so PC Mode can manage, edit, sign, encrypt, and convert them to PDF!
     */
    async function convertOfficeFileToCanvases(file) {
        const ext = ((file.name || '').split('.').pop() || '').toLowerCase();
        const cleanTitle = (file.name || 'Tai lieu').replace(/\.[^.]+$/, '').replace(/_+/g, ' ');

        if (ext === 'txt') {
            const text = await file.text();
            return renderTextLinesToA4Canvases(text.split(/\r?\n/), cleanTitle);
        }

        if (ext === 'csv') {
            const text = await file.text();
            const rows = text.split(/\r?\n/).filter(Boolean).map(r => r.split(',').map(c => c.replace(/^"|"$/g, '').trim()));
            return renderTextLinesToA4Canvases(rows, cleanTitle);
        }

        if (ext === 'docx') {
            const mammoth = await loadScriptOnce(MAMMOTH_CDN, 'mammoth');
            const buf = await file.arrayBuffer();
            const res = await mammoth.extractRawText({ arrayBuffer: buf });
            const paragraphs = String(res.value || '').split(/\r?\n/);
            return renderTextLinesToA4Canvases(paragraphs, cleanTitle);
        }

        if (ext === 'xlsx' || ext === 'xls') {
            const XLSX = await loadScriptOnce(XLSX_CDN, 'XLSX');
            const buf = await file.arrayBuffer();
            const wb = XLSX.read(buf, { type: 'array' });
            const allPages = [];
            for (const sName of wb.SheetNames) {
                const ws = wb.Sheets[sName];
                const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false });
                const rendered = renderTextLinesToA4Canvases(rows, `${cleanTitle} (${sName})`);
                allPages.push(...rendered);
            }
            return allPages;
        }

        throw new Error(`Định dạng .${ext} chưa được hỗ trợ chuyển đổi trực tiếp.`);
    }

    return {
        RINPDF_COMPRESS_PRESETS,
        formatFileSizeAuto,
        formatCleanFilename,
        parsePageRange,
        extractTransparentSignatureBuffer,
        extractTransparentSignatureCanvas,
        composePageForPdfExport,
        createConfiguredJsPdf,
        buildWordDocumentHtml,
        reconstructTableRowsFromOcr,
        buildExcelSpreadsheetXml,
        convertOfficeFileToCanvases
    };
});
