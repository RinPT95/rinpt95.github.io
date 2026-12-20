/**
 * ScannerRin v5.0.0 — Interactive Document Editor & App Security Suite
 * [LOCKED & VERIFIED] Tier 2 Annotation, Privacy Redaction & App Passcode/Biometric Engine
 *
 * Implements:
 * 1. Điểm nổi bật (Optical Highlighter): Multiply-tint blending preserving 100% black text sharpness
 * 2. Làm mờ (Sensitive Info Blur): Irreversible Mosaic Pixelation & 3-Pass Gaussian Frosted Blur
 * 3. Ẩn chi tiết (Hide / Redaction): Auto Paper-Match Inpaint Rect, Legal Black Bar & Clean White Box
 * 4. Văn bản (Text Overlay): High-DPI multiline text boxes with glass/note backgrounds
 * 5. Khóa Ứng dụng & Sinh trắc học: Salted SHA-256 Passcode Lock + WebAuthn Face ID / Touch ID / Fingerprint
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.EditorSuite = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const HIGHLIGHT_PALETTE = {
        yellow:  { r: 253, g: 224, b: 71,  alpha: 0.46, hex: '#fde047', label: 'Vàng dạ quang' },
        emerald: { r: 110, g: 231, b: 183, alpha: 0.44, hex: '#6ee7b7', label: 'Xanh ngọc' },
        rose:    { r: 251, g: 113, b: 133, alpha: 0.40, hex: '#fb7185', label: 'Hồng phấn' },
        cyan:    { r: 103, g: 232, b: 249, alpha: 0.44, hex: '#67e8f9', label: 'Xanh lam' }
    };

    function clampRect(rect, w, h) {
        const rx0 = Math.round(Math.min(rect.x0 ?? rect.x ?? 0, rect.x1 ?? ((rect.x ?? 0) + (rect.w ?? 0))));
        const ry0 = Math.round(Math.min(rect.y0 ?? rect.y ?? 0, rect.y1 ?? ((rect.y ?? 0) + (rect.h ?? 0))));
        const rx1 = Math.round(Math.max(rect.x0 ?? rect.x ?? 0, rect.x1 ?? ((rect.x ?? 0) + (rect.w ?? 0))));
        const ry1 = Math.round(Math.max(rect.y0 ?? rect.y ?? 0, rect.y1 ?? ((rect.y ?? 0) + (rect.h ?? 0))));
        return {
            x0: Math.max(0, Math.min(w - 1, rx0)),
            y0: Math.max(0, Math.min(h - 1, ry0)),
            x1: Math.max(0, Math.min(w, rx1)),
            y1: Math.max(0, Math.min(h, ry1))
        };
    }

    /**
     * 1. ĐIỂM NỔI BẬT (HIGHLIGHTER):
     * Optical multiply-tint blend so white paper turns vivid fluorescent while dark ink stays 100% crisp.
     */
    function applyHighlightRectBuffer(rgba, w, h, rect, colorKey = 'yellow') {
        const c = HIGHLIGHT_PALETTE[colorKey] || HIGHLIGHT_PALETTE.yellow;
        const { x0, y0, x1, y1 } = clampRect(rect, w, h);
        if (x1 <= x0 || y1 <= y0) return rgba;

        const mulR = (1 - c.alpha) + c.alpha * (c.r / 255);
        const mulG = (1 - c.alpha) + c.alpha * (c.g / 255);
        const mulB = (1 - c.alpha) + c.alpha * (c.b / 255);

        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                const i = (y * w + x) * 4;
                rgba[i]     = Math.max(0, Math.min(255, Math.round(rgba[i] * mulR)));
                rgba[i + 1] = Math.max(0, Math.min(255, Math.round(rgba[i + 1] * mulG)));
                rgba[i + 2] = Math.max(0, Math.min(255, Math.round(rgba[i + 2] * mulB)));
            }
        }
        return rgba;
    }

    function applyHighlightBrushBuffer(rgba, w, h, cx, cy, radius = 16, colorKey = 'yellow') {
        const c = HIGHLIGHT_PALETTE[colorKey] || HIGHLIGHT_PALETTE.yellow;
        const r = Math.max(3, Math.round(radius));
        const x0 = Math.max(0, Math.floor(cx - r));
        const x1 = Math.min(w - 1, Math.ceil(cx + r));
        const y0 = Math.max(0, Math.floor(cy - r));
        const y1 = Math.min(h - 1, Math.ceil(cy + r));

        const mulR = (1 - c.alpha) + c.alpha * (c.r / 255);
        const mulG = (1 - c.alpha) + c.alpha * (c.g / 255);
        const mulB = (1 - c.alpha) + c.alpha * (c.b / 255);

        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
                if (Math.abs(y - cy) <= r * 0.65 && Math.abs(x - cx) <= r) {
                    const i = (y * w + x) * 4;
                    rgba[i]     = Math.max(0, Math.min(255, Math.round(rgba[i] * mulR)));
                    rgba[i + 1] = Math.max(0, Math.min(255, Math.round(rgba[i + 1] * mulG)));
                    rgba[i + 2] = Math.max(0, Math.min(255, Math.round(rgba[i + 2] * mulB)));
                }
            }
        }
        return rgba;
    }

    /**
     * 2. LÀM MỜ THÔNG TIN NHẠY CẢM (SENSITIVE PRIVACY BLUR / MOSAIC):
     * mode: 'mosaic' (irreversible pixelation) | 'blur' (3-pass Gaussian frosted blur)
     */
    function applyPrivacyBlurRectBuffer(rgba, w, h, rect, mode = 'mosaic', strength = 14) {
        const { x0, y0, x1, y1 } = clampRect(rect, w, h);
        const rw = x1 - x0;
        const rh = y1 - y0;
        if (rw < 2 || rh < 2) return rgba;

        if (mode === 'mosaic') {
            const block = Math.max(4, Math.round(strength));
            for (let by = y0; by < y1; by += block) {
                const byEnd = Math.min(y1, by + block);
                for (let bx = x0; bx < x1; bx += block) {
                    const bxEnd = Math.min(x1, bx + block);
                    let sr = 0, sg = 0, sb = 0, cnt = 0;
                    for (let y = by; y < byEnd; y++) {
                        for (let x = bx; x < bxEnd; x++) {
                            const i = (y * w + x) * 4;
                            sr += rgba[i]; sg += rgba[i + 1]; sb += rgba[i + 2];
                            cnt++;
                        }
                    }
                    const ar = Math.round(sr / Math.max(1, cnt));
                    const ag = Math.round(sg / Math.max(1, cnt));
                    const ab = Math.round(sb / Math.max(1, cnt));
                    for (let y = by; y < byEnd; y++) {
                        for (let x = bx; x < bxEnd; x++) {
                            const i = (y * w + x) * 4;
                            rgba[i] = ar; rgba[i + 1] = ag; rgba[i + 2] = ab;
                        }
                    }
                }
            }
            return rgba;
        }

        // 3-pass separable box blur inside ROI (true Gaussian approximation)
        const rad = Math.max(3, Math.min(40, Math.round(strength)));
        const roiA = new Float32Array(rw * rh * 3);
        const roiB = new Float32Array(rw * rh * 3);

        for (let y = 0; y < rh; y++) {
            for (let x = 0; x < rw; x++) {
                const si = ((y0 + y) * w + (x0 + x)) * 4;
                const di = (y * rw + x) * 3;
                roiA[di] = rgba[si];
                roiA[di + 1] = rgba[si + 1];
                roiA[di + 2] = rgba[si + 2];
            }
        }

        for (let pass = 0; pass < 3; pass++) {
            // Horizontal pass
            for (let y = 0; y < rh; y++) {
                for (let x = 0; x < rw; x++) {
                    let sr = 0, sg = 0, sb = 0, cnt = 0;
                    const k0 = Math.max(0, x - rad), k1 = Math.min(rw - 1, x + rad);
                    for (let k = k0; k <= k1; k++) {
                        const idx = (y * rw + k) * 3;
                        sr += roiA[idx]; sg += roiA[idx + 1]; sb += roiA[idx + 2];
                        cnt++;
                    }
                    const di = (y * rw + x) * 3;
                    roiB[di] = sr / cnt; roiB[di + 1] = sg / cnt; roiB[di + 2] = sb / cnt;
                }
            }
            // Vertical pass
            for (let x = 0; x < rw; x++) {
                for (let y = 0; y < rh; y++) {
                    let sr = 0, sg = 0, sb = 0, cnt = 0;
                    const k0 = Math.max(0, y - rad), k1 = Math.min(rh - 1, y + rad);
                    for (let k = k0; k <= k1; k++) {
                        const idx = (k * rw + x) * 3;
                        sr += roiB[idx]; sg += roiB[idx + 1]; sb += roiB[idx + 2];
                        cnt++;
                    }
                    const di = (y * rw + x) * 3;
                    roiA[di] = sr / cnt; roiA[di + 1] = sg / cnt; roiA[di + 2] = sb / cnt;
                }
            }
        }

        for (let y = 0; y < rh; y++) {
            for (let x = 0; x < rw; x++) {
                const di = ((y0 + y) * w + (x0 + x)) * 4;
                const si = (y * rw + x) * 3;
                rgba[di]     = Math.round(roiA[si]);
                rgba[di + 1] = Math.round(roiA[si + 1]);
                rgba[di + 2] = Math.round(roiA[si + 2]);
            }
        }
        return rgba;
    }

    /**
     * 3. ẨN CHI TIẾT (HIDE / REDACTION BOX):
     * style: 'paper_auto' (matches surrounding paper background seamlessly) | 'black_redact' | 'white_clean'
     */
    function applyHideRedactRectBuffer(rgba, w, h, rect, style = 'paper_auto') {
        const { x0, y0, x1, y1 } = clampRect(rect, w, h);
        if (x1 <= x0 || y1 <= y0) return rgba;

        let fillR = 255, fillG = 255, fillB = 255;
        if (style === 'black_redact') {
            fillR = 17; fillG = 24; fillB = 39;
        } else if (style === 'paper_auto') {
            const samplesR = [], samplesG = [], samplesB = [];
            const pad = 5;
            const sx0 = Math.max(0, x0 - pad), sx1 = Math.min(w - 1, x1 + pad);
            const sy0 = Math.max(0, y0 - pad), sy1 = Math.min(h - 1, y1 + pad);

            for (let x = sx0; x <= sx1; x += 2) {
                for (const py of [sy0, sy1]) {
                    const i = (py * w + x) * 4;
                    samplesR.push(rgba[i]); samplesG.push(rgba[i + 1]); samplesB.push(rgba[i + 2]);
                }
            }
            for (let y = sy0; y <= sy1; y += 2) {
                for (const px of [sx0, sx1]) {
                    const i = (y * w + px) * 4;
                    samplesR.push(rgba[i]); samplesG.push(rgba[i + 1]); samplesB.push(rgba[i + 2]);
                }
            }
            if (samplesR.length >= 4) {
                samplesR.sort((a, b) => a - b);
                samplesG.sort((a, b) => a - b);
                samplesB.sort((a, b) => a - b);
                const idx75 = Math.min(samplesR.length - 1, Math.floor(samplesR.length * 0.75));
                fillR = samplesR[idx75];
                fillG = samplesG[idx75];
                fillB = samplesB[idx75];
            }
        }

        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                const i = (y * w + x) * 4;
                rgba[i] = fillR; rgba[i + 1] = fillG; rgba[i + 2] = fillB; rgba[i + 3] = 255;
            }
        }
        return rgba;
    }

    /**
     * 4. VĂN BẢN (TEXT ANNOTATION OVERLAY):
     */
    function normalizeTextAnnotation(raw = {}) {
        return {
            id: String(raw.id || ('txt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6))),
            text: String(raw.text || '').trim(),
            xPct: Math.max(2, Math.min(94, Number(raw.xPct) ?? 15)),
            yPct: Math.max(2, Math.min(94, Number(raw.yPct) ?? 15)),
            fontSizePct: Math.max(1.2, Math.min(9.5, Number(raw.fontSizePct) || 2.6)),
            color: String(raw.color || '#0f172a'),
            bgStyle: String(raw.bgStyle || 'none'), // 'none' | 'white_tag' | 'yellow_note' | 'blue_badge'
            bold: raw.bold !== false
        };
    }

    function renderTextAnnotationOnCanvas(canvas, rawItem) {
        const item = normalizeTextAnnotation(rawItem);
        if (!item.text || !canvas) return canvas;

        const ctx = canvas.getContext('2d');
        const w = canvas.width;
        const h = canvas.height;
        const fontPx = Math.max(14, Math.round(Math.min(w, h) * (item.fontSizePct / 100)));
        const lines = item.text.split(/\r?\n/);

        ctx.save();
        ctx.font = `${item.bold ? '700' : '500'} ${fontPx}px Inter, Arial, sans-serif`;
        ctx.textBaseline = 'top';

        let maxLineW = 0;
        for (const ln of lines) {
            const m = ctx.measureText(ln).width;
            if (m > maxLineW) maxLineW = m;
        }

        const padX = Math.round(fontPx * 0.48);
        const padY = Math.round(fontPx * 0.34);
        const lineH = Math.round(fontPx * 1.32);
        const boxW = Math.round(maxLineW + padX * 2);
        const boxH = Math.round(lines.length * lineH + padY * 2 - (lineH - fontPx) * 0.4);

        const x = Math.max(4, Math.min(w - boxW - 4, Math.round((item.xPct / 100) * w)));
        const y = Math.max(4, Math.min(h - boxH - 4, Math.round((item.yPct / 100) * h)));

        if (item.bgStyle !== 'none') {
            const r = Math.max(4, Math.round(fontPx * 0.35));
            ctx.beginPath();
            ctx.moveTo(x + r, y);
            ctx.lineTo(x + boxW - r, y);
            ctx.quadraticCurveTo(x + boxW, y, x + boxW, y + r);
            ctx.lineTo(x + boxW, y + boxH - r);
            ctx.quadraticCurveTo(x + boxW, y + boxH, x + boxW - r, y + boxH);
            ctx.lineTo(x + r, y + boxH);
            ctx.quadraticCurveTo(x, y + boxH, x, y + boxH - r);
            ctx.lineTo(x, y + r);
            ctx.quadraticCurveTo(x, y, x + r, y);
            ctx.closePath();

            if (item.bgStyle === 'yellow_note') {
                ctx.fillStyle = 'rgba(254, 249, 195, 0.94)';
                ctx.strokeStyle = 'rgba(234, 179, 8, 0.65)';
            } else if (item.bgStyle === 'blue_badge') {
                ctx.fillStyle = 'rgba(224, 242, 254, 0.94)';
                ctx.strokeStyle = 'rgba(14, 165, 233, 0.65)';
            } else {
                ctx.fillStyle = 'rgba(255, 255, 255, 0.93)';
                ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
            }
            ctx.fill();
            ctx.lineWidth = Math.max(1, Math.round(fontPx * 0.07));
            ctx.stroke();
        }

        ctx.fillStyle = item.color;
        for (let i = 0; i < lines.length; i++) {
            ctx.fillText(lines[i], x + padX, y + padY + i * lineH);
        }
        ctx.restore();
        return canvas;
    }

    /* =========================================================================
       5. KHÓA ỨNG DỤNG (PURE SHA-256 PASSCODE) & SINH TRẮC HỌC (WEBAUTHN)
       ========================================================================= */

    /**
     * Pure deterministic FIPS 180-4 SHA-256 (works identically offline in HTTP, HTTPS, APK, iOS & Node.js)
     */
    function sha256Hex(asciiInput) {
        const K = [
            0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
            0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
            0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
            0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
            0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
            0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
            0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
            0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
        ];

        const utf8 = unescape(encodeURIComponent(String(asciiInput ?? '')));
        const msgLen = utf8.length;
        const bitLenHi = Math.floor((msgLen * 8) / 0x100000000);
        const bitLenLo = (msgLen * 8) >>> 0;

        const totalWords = (((msgLen + 8) >> 6) + 1) * 16;
        const words = new Int32Array(totalWords);
        for (let i = 0; i < msgLen; i++) {
            words[i >> 2] |= (utf8.charCodeAt(i) & 0xff) << (24 - (i % 4) * 8);
        }
        words[msgLen >> 2] |= 0x80 << (24 - (msgLen % 4) * 8);
        words[totalWords - 2] = bitLenHi;
        words[totalWords - 1] = bitLenLo;

        let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
        let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
        const W = new Int32Array(64);
        const rotr = (x, n) => (x >>> n) | (x << (32 - n));

        for (let offset = 0; offset < totalWords; offset += 16) {
            for (let t = 0; t < 16; t++) W[t] = words[offset + t];
            for (let t = 16; t < 64; t++) {
                const s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3);
                const s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
                W[t] = (W[t - 16] + s0 + W[t - 7] + s1) | 0;
            }

            let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
            for (let t = 0; t < 64; t++) {
                const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
                const ch = (e & f) ^ (~e & g);
                const temp1 = (h + S1 + ch + K[t] + W[t]) | 0;
                const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
                const maj = (a & b) ^ (a & c) ^ (b & c);
                const temp2 = (S0 + maj) | 0;

                h = g; g = f; f = e; e = (d + temp1) | 0;
                d = c; c = b; b = a; a = (temp1 + temp2) | 0;
            }
            h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
            h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
        }

        return [h0, h1, h2, h3, h4, h5, h6, h7]
            .map((v) => (v >>> 0).toString(16).padStart(8, '0'))
            .join('');
    }

    function createPasscodeRecord(passcode, customSalt = '') {
        const clean = String(passcode || '').trim();
        if (clean.length < 4) {
            throw new Error('Mật khẩu khóa ứng dụng cần tối thiểu 4 ký tự.');
        }
        const salt = customSalt || ('sr5_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10));
        const hash = sha256Hex(`${salt}::ScannerRin::${clean}`);
        return { salt, hash };
    }

    function verifyPasscodeRecord(inputPasscode, salt, expectedHash) {
        if (!salt || !expectedHash) return false;
        const actual = sha256Hex(`${salt}::ScannerRin::${String(inputPasscode || '').trim()}`);
        if (actual.length !== expectedHash.length) return false;
        let diff = 0;
        for (let i = 0; i < actual.length; i++) {
            diff |= actual.charCodeAt(i) ^ expectedHash.charCodeAt(i);
        }
        return diff === 0;
    }

    async function isPlatformBiometricAvailable() {
        try {
            if (
                typeof window === 'undefined' ||
                !window.isSecureContext ||
                !window.PublicKeyCredential ||
                typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function'
            ) {
                return false;
            }
            return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
        } catch (_) {
            return false;
        }
    }

    function bufferToBase64Url(buf) {
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    function base64UrlToBuffer(b64url) {
        const b64 = String(b64url || '').replace(/-/g, '+').replace(/_/g, '/');
        const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
        const bin = atob(pad);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out.buffer;
    }

    async function registerPlatformBiometric() {
        const avail = await isPlatformBiometricAvailable();
        if (!avail) {
            throw new Error('Thiết bị hoặc trình duyệt hiện tại chưa hỗ trợ Face ID / Vân tay trực tiếp.');
        }
        const challenge = new Uint8Array(32);
        window.crypto.getRandomValues(challenge);
        const userId = new Uint8Array(16);
        window.crypto.getRandomValues(userId);

        const cred = await navigator.credentials.create({
            publicKey: {
                challenge,
                rp: { name: 'ScannerRin' },
                user: {
                    id: userId,
                    name: 'scannerrin-owner',
                    displayName: 'Chủ thiết bị ScannerRin'
                },
                pubKeyCredParams: [
                    { type: 'public-key', alg: -7 },
                    { type: 'public-key', alg: -257 }
                ],
                authenticatorSelection: {
                    authenticatorAttachment: 'platform',
                    userVerification: 'required',
                    residentKey: 'preferred'
                },
                timeout: 45000
            }
        });
        if (!cred || !cred.rawId) {
            throw new Error('Không thể khởi tạo khóa sinh trắc học.');
        }
        return bufferToBase64Url(cred.rawId);
    }

    async function verifyPlatformBiometric(credentialIdB64) {
        if (!credentialIdB64) return false;
        const avail = await isPlatformBiometricAvailable();
        if (!avail) return false;

        const challenge = new Uint8Array(32);
        window.crypto.getRandomValues(challenge);
        const assertion = await navigator.credentials.get({
            publicKey: {
                challenge,
                allowCredentials: [
                    {
                        type: 'public-key',
                        id: base64UrlToBuffer(credentialIdB64),
                        transports: ['internal']
                    }
                ],
                userVerification: 'required',
                timeout: 45000
            }
        });
        return Boolean(assertion);
    }

    return {
        HIGHLIGHT_PALETTE,
        applyHighlightRectBuffer,
        applyHighlightBrushBuffer,
        applyPrivacyBlurRectBuffer,
        applyHideRedactRectBuffer,
        normalizeTextAnnotation,
        renderTextAnnotationOnCanvas,
        sha256Hex,
        createPasscodeRecord,
        verifyPasscodeRecord,
        isPlatformBiometricAvailable,
        registerPlatformBiometric,
        verifyPlatformBiometric
    };
});
