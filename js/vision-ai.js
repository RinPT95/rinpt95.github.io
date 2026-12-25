/**
 * ScanRinPro v2.0.0 — Hybrid Local Vision AI & Geometric Document Engine
 * [LOCKED & VERIFIED] Tier 2 Core Computer Vision Module
 *
 * Capabilities:
 * 1. Hybrid CIE-LAB Saliency + Multi-Scale Sobel Edge + Convex Hull Max-Area Quad
 *    + Gradient-Weighted 4-Side Line Intersection (True Perspective 4-Corner Detection)
 * 2. 3D Physical Aspect Ratio Recovery (Foreshortening Rectification + ISO A4 1:sqrt(2) Snap)
 * 3. 8x8 Homography Solver + Catmull-Rom Bicubic / Bilinear Perspective Rectification
 * 4. 2D Local Illumination Field Flattening (Integral Image / Max-Pool Shadow Removal)
 * 5. Sub-degree (0.05°) Text-Line Baseline Deskew & Anti-Aliased Unsharp Masking
 * 6. ID Card / CCCD Front vs Back Smart Classifier
 *
 * Isomorphic: Runs natively in Browser (PC, iOS Safari, Android Chrome) and Node.js (--selftest).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.VisionAI = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const ISO_A4_RATIO_PORTRAIT = 210 / 297;   // ~0.70707
    const ISO_A4_RATIO_LANDSCAPE = 297 / 210;  // ~1.41429
    const ID_CARD_RATIO = 85.6 / 53.98;        // ~1.58577

    /* =========================================================================
       1. LINEAR ALGEBRA & HOMOGRAPHY 8x8 SOLVER
       ========================================================================= */

    function solveLinearSystem(A, b) {
        const n = b.length;
        const M = new Array(n);
        for (let i = 0; i < n; i++) {
            const row = new Float64Array(n + 1);
            for (let j = 0; j < n; j++) row[j] = A[i][j];
            row[n] = b[i];
            M[i] = row;
        }

        for (let col = 0; col < n; col++) {
            let maxRow = col;
            let maxVal = Math.abs(M[col][col]);
            for (let row = col + 1; row < n; row++) {
                const val = Math.abs(M[row][col]);
                if (val > maxVal) {
                    maxVal = val;
                    maxRow = row;
                }
            }
            if (maxVal < 1e-11) return null;

            if (maxRow !== col) {
                const tmp = M[col];
                M[col] = M[maxRow];
                M[maxRow] = tmp;
            }

            const pivot = M[col][col];
            for (let row = col + 1; row < n; row++) {
                const factor = M[row][col] / pivot;
                const rRow = M[row];
                const cRow = M[col];
                for (let j = col; j <= n; j++) {
                    rRow[j] -= factor * cRow[j];
                }
            }
        }

        const x = new Float64Array(n);
        for (let i = n - 1; i >= 0; i--) {
            let sum = M[i][n];
            for (let j = i + 1; j < n; j++) {
                sum -= M[i][j] * x[j];
            }
            x[i] = sum / M[i][i];
        }
        return x;
    }

    function computeHomographyDstToSrc(outW, outH, corners) {
        const w1 = Math.max(1, outW - 1);
        const h1 = Math.max(1, outH - 1);
        const dstPts = [
            { x: 0,  y: 0  },
            { x: w1, y: 0  },
            { x: w1, y: h1 },
            { x: 0,  y: h1 }
        ];
        const A = [];
        const b = [];
        for (let i = 0; i < 4; i++) {
            const u = dstPts[i].x, v = dstPts[i].y;
            const X = corners[i].x, Y = corners[i].y;
            A.push([u, v, 1, 0, 0, 0, -u * X, -v * X]);
            b.push(X);
            A.push([0, 0, 0, u, v, 1, -u * Y, -v * Y]);
            b.push(Y);
        }
        const h = solveLinearSystem(A, b);
        if (!h) return null;
        return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
    }

    /* =========================================================================
       2. GEOMETRIC HELPERS (CONVEX HULL, QUAD ORDERING, LINE INTERSECTION)
       ========================================================================= */

    function polygonSignedArea(pts) {
        let area = 0;
        const n = pts.length;
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n;
            area += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
        }
        return area * 0.5;
    }

    function quadArea(p0, p1, p2, p3) {
        return Math.abs(
            (p0.x * p1.y - p1.x * p0.y) +
            (p1.x * p2.y - p2.x * p1.y) +
            (p2.x * p3.y - p3.x * p2.y) +
            (p3.x * p0.y - p0.x * p3.y)
        ) * 0.5;
    }

    function isConvexQuad(q) {
        if (!q || q.length !== 4) return false;
        let sign = 0;
        for (let i = 0; i < 4; i++) {
            const a = q[i];
            const b = q[(i + 1) % 4];
            const c = q[(i + 2) % 4];
            const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
            if (Math.abs(cross) < 1e-3) return false;
            const s = cross > 0 ? 1 : -1;
            if (sign === 0) sign = s;
            else if (sign !== s) return false;
        }
        return true;
    }

    function quadAnglesValid(q, minDeg = 32, maxDeg = 148) {
        for (let i = 0; i < 4; i++) {
            const prev = q[(i + 3) % 4];
            const curr = q[i];
            const next = q[(i + 1) % 4];
            const v1x = prev.x - curr.x, v1y = prev.y - curr.y;
            const v2x = next.x - curr.x, v2y = next.y - curr.y;
            const len1 = Math.hypot(v1x, v1y);
            const len2 = Math.hypot(v2x, v2y);
            if (len1 < 4 || len2 < 4) return false;
            const cosA = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (len1 * len2)));
            const deg = (Math.acos(cosA) * 180) / Math.PI;
            if (deg < minDeg || deg > maxDeg) return false;
        }
        return true;
    }

    // Order 4 arbitrary points into strict [Top-Left, Top-Right, Bottom-Right, Bottom-Left]
    function orderQuadCornersClockwise(pts) {
        const cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) * 0.25;
        const cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) * 0.25;

        const sorted = pts.slice().sort((a, b) => {
            return Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx);
        });

        // Find Top-Left: smallest (x + y) weighted, or topmost among left-ish corners
        let tlIdx = 0;
        let bestScore = Infinity;
        for (let i = 0; i < 4; i++) {
            const score = sorted[i].x + sorted[i].y * 1.08;
            if (score < bestScore) {
                bestScore = score;
                tlIdx = i;
            }
        }

        const ordered = [
            { x: sorted[tlIdx].x, y: sorted[tlIdx].y },
            { x: sorted[(tlIdx + 1) % 4].x, y: sorted[(tlIdx + 1) % 4].y },
            { x: sorted[(tlIdx + 2) % 4].x, y: sorted[(tlIdx + 2) % 4].y },
            { x: sorted[(tlIdx + 3) % 4].x, y: sorted[(tlIdx + 3) % 4].y }
        ];

        // Ensure clockwise winding in screen coordinates (positive signed area)
        if (polygonSignedArea(ordered) < 0) {
            const tmp = ordered[1];
            ordered[1] = ordered[3];
            ordered[3] = tmp;
        }
        return ordered;
    }

    // Monotone Chain Convex Hull O(N log N)
    function computeConvexHull(points) {
        if (points.length <= 3) return points.slice();
        const pts = points.slice().sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
        const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

        const lower = [];
        for (let i = 0; i < pts.length; i++) {
            while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], pts[i]) <= 0) {
                lower.pop();
            }
            lower.push(pts[i]);
        }

        const upper = [];
        for (let i = pts.length - 1; i >= 0; i--) {
            while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], pts[i]) <= 0) {
                upper.pop();
            }
            upper.push(pts[i]);
        }

        upper.pop();
        lower.pop();
        return lower.concat(upper);
    }

    // Find the 4 vertices on a convex hull maximizing inscribed quadrilateral area
    function findMaxAreaQuadOnHull(hull) {
        const n = hull.length;
        if (n < 4) return null;
        if (n === 4) return orderQuadCornersClockwise(hull);

        // Subsample hull if huge (>80 vertices) for instant O(1) speed
        let H = hull;
        if (n > 72) {
            H = [];
            const step = n / 72;
            for (let i = 0; i < 72; i++) H.push(hull[Math.floor(i * step)]);
        }
        const m = H.length;

        // Seed with 4 diagonal extremal points
        let idx = [0, Math.floor(m / 4), Math.floor(m / 2), Math.floor((3 * m) / 4)];
        let bestA = quadArea(H[idx[0]], H[idx[1]], H[idx[2]], H[idx[3]]);

        // Coordinate ascent + multi-start rotation to guarantee global max on convex polygon
        for (let start = 0; start < m; start += Math.max(1, Math.floor(m / 12))) {
            let cur = [
                start % m,
                (start + Math.floor(m / 4)) % m,
                (start + Math.floor(m / 2)) % m,
                (start + Math.floor((3 * m) / 4)) % m
            ];
            let improved = true;
            let guard = 0;
            while (improved && guard++ < 30) {
                improved = false;
                for (let k = 0; k < 4; k++) {
                    const prevIdx = cur[(k + 3) % 4];
                    const nextIdx = cur[(k + 1) % 4];
                    let bestVertex = cur[k];
                    let maxLocal = quadArea(H[cur[0]], H[cur[1]], H[cur[2]], H[cur[3]]);

                    let v = (prevIdx + 1) % m;
                    while (v !== nextIdx) {
                        const test = cur.slice();
                        test[k] = v;
                        const a = quadArea(H[test[0]], H[test[1]], H[test[2]], H[test[3]]);
                        if (a > maxLocal) {
                            maxLocal = a;
                            bestVertex = v;
                            improved = true;
                        }
                        v = (v + 1) % m;
                    }
                    cur[k] = bestVertex;
                }
            }
            const curArea = quadArea(H[cur[0]], H[cur[1]], H[cur[2]], H[cur[3]]);
            if (curArea > bestA) {
                bestA = curArea;
                idx = cur;
            }
        }

        return orderQuadCornersClockwise([H[idx[0]], H[idx[1]], H[idx[2]], H[idx[3]]]);
    }

    // Weighted Total Least Squares line fit: a*x + b*y + c = 0 (with a^2 + b^2 = 1)
    function fitLineWeightedTLS(pts) {
        if (pts.length < 2) return null;
        let sumW = 0, mx = 0, my = 0;
        for (let i = 0; i < pts.length; i++) {
            const w = pts[i].w || 1;
            sumW += w;
            mx += pts[i].x * w;
            my += pts[i].y * w;
        }
        if (sumW <= 0) return null;
        mx /= sumW;
        my /= sumW;

        let sxx = 0, syy = 0, sxy = 0;
        for (let i = 0; i < pts.length; i++) {
            const w = pts[i].w || 1;
            const dx = pts[i].x - mx;
            const dy = pts[i].y - my;
            sxx += w * dx * dx;
            syy += w * dy * dy;
            sxy += w * dx * dy;
        }

        // Normal angle of minimum variance eigenvector
        const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
        // Direction of line is (cos(theta), sin(theta)), so normal is (-sin(theta), cos(theta))
        const a = -Math.sin(theta);
        const b = Math.cos(theta);
        const c = -(a * mx + b * my);
        return { a, b, c };
    }

    function intersectLines(L1, L2) {
        if (!L1 || !L2) return null;
        const det = L1.a * L2.b - L2.a * L1.b;
        if (Math.abs(det) < 1e-7) return null;
        const x = (L1.b * L2.c - L2.b * L1.c) / det;
        const y = (L2.a * L1.c - L1.a * L2.c) / det;
        return { x, y };
    }

    // Refine 4 corners to sub-pixel accuracy by fitting straight lines along the 4 edges
    function refineQuadByEdgeLines(seedQuad, boundaryPts, gradMag, sw, sh) {
        const refinedLines = [];
        for (let side = 0; side < 4; side++) {
            const pA = seedQuad[side];
            const pB = seedQuad[(side + 1) % 4];
            const vx = pB.x - pA.x;
            const vy = pB.y - pA.y;
            const segLen = Math.hypot(vx, vy);
            if (segLen < 12) return seedQuad;

            const ux = vx / segLen;
            const uy = vy / segLen;
            const nx = -uy;
            const ny = ux;
            const maxDist = Math.max(3.5, segLen * 0.045);

            // Collect boundary points belonging to middle 76% of segment (ignore rounded/dog-eared corners)
            let inliers = [];
            for (let i = 0; i < boundaryPts.length; i++) {
                const pt = boundaryPts[i];
                const dx = pt.x - pA.x;
                const dy = pt.y - pA.y;
                const proj = dx * ux + dy * uy;
                if (proj < segLen * 0.12 || proj > segLen * 0.88) continue;
                const perp = Math.abs(dx * nx + dy * ny);
                if (perp <= maxDist) {
                    const gx = Math.min(sw - 1, Math.max(0, Math.round(pt.x)));
                    const gy = Math.min(sh - 1, Math.max(0, Math.round(pt.y)));
                    const gWeight = 1 + (gradMag ? gradMag[gy * sw + gx] * 0.15 : 1);
                    inliers.push({ x: pt.x, y: pt.y, w: gWeight / (1 + perp) });
                }
            }

            if (inliers.length < 6) {
                // Fallback to exact line passing through pA -> pB
                const a = nx, b = ny, c = -(a * pA.x + b * pA.y);
                refinedLines.push({ a, b, c });
                continue;
            }

            // 2-pass Huber / Iterative Reweighted TLS to reject outlier bumps (e.g. finger holding edge)
            let line = fitLineWeightedTLS(inliers);
            if (line) {
                const pass2 = [];
                for (let i = 0; i < inliers.length; i++) {
                    const d = Math.abs(line.a * inliers[i].x + line.b * inliers[i].y + line.c);
                    if (d <= 2.4) {
                        pass2.push({ x: inliers[i].x, y: inliers[i].y, w: inliers[i].w / (0.4 + d) });
                    }
                }
                if (pass2.length >= 5) {
                    line = fitLineWeightedTLS(pass2) || line;
                }
            }
            refinedLines.push(line || { a: nx, b: ny, c: -(nx * pA.x + ny * pA.y) });
        }

        // Intersect Top(0)xLeft(3), Top(0)xRight(1), Right(1)xBottom(2), Bottom(2)xLeft(3)
        const tl = intersectLines(refinedLines[3], refinedLines[0]);
        const tr = intersectLines(refinedLines[0], refinedLines[1]);
        const br = intersectLines(refinedLines[1], refinedLines[2]);
        const bl = intersectLines(refinedLines[2], refinedLines[3]);

        if (!tl || !tr || !br || !bl) return seedQuad;
        const candidate = [tl, tr, br, bl];

        // Sanity check: intersections must stay within reasonable margin of frame and stay convex
        const margin = Math.max(sw, sh) * 0.08;
        for (let i = 0; i < 4; i++) {
            if (
                candidate[i].x < -margin || candidate[i].x > sw - 1 + margin ||
                candidate[i].y < -margin || candidate[i].y > sh - 1 + margin
            ) {
                return seedQuad;
            }
        }
        if (!isConvexQuad(candidate) || !quadAnglesValid(candidate)) return seedQuad;
        return orderQuadCornersClockwise(candidate);
    }

    function applyOutwardCornerPadding(quad, padPct, maxW, maxH) {
        if (!padPct) {
            return quad.map(p => ({
                x: Math.max(0, Math.min(maxW - 1, p.x)),
                y: Math.max(0, Math.min(maxH - 1, p.y))
            }));
        }
        const cx = (quad[0].x + quad[1].x + quad[2].x + quad[3].x) * 0.25;
        const cy = (quad[0].y + quad[1].y + quad[2].y + quad[3].y) * 0.25;
        const factor = 1 + (padPct / 100) * 1.4;

        return quad.map(p => ({
            x: Math.max(0, Math.min(maxW - 1, cx + (p.x - cx) * factor)),
            y: Math.max(0, Math.min(maxH - 1, cy + (p.y - cy) * factor))
        }));
    }

    /* =========================================================================
       3. HYBRID AI 4-CORNER DOCUMENT DETECTION ENGINE
       ========================================================================= */

    // Fast RGB to perceptual Lightness + Opponent Chroma (approx CIE-LAB)
    function rgbToPerceptualLab(r, g, b) {
        const L = 0.299 * r + 0.587 * g + 0.114 * b;
        const A = (r - g) * 0.5;
        const B = (0.5 * (r + g) - b) * 0.5;
        return [L, A, B];
    }

    function downsampleRgba(srcData, srcW, srcH, targetMaxDim = 360) {
        const scale = Math.min(1, targetMaxDim / Math.max(srcW, srcH));
        const sw = Math.max(48, Math.round(srcW * scale));
        const sh = Math.max(48, Math.round(srcH * scale));
        const out = new Uint8ClampedArray(sw * sh * 4);

        const xRatio = srcW / sw;
        const yRatio = srcH / sh;

        for (let y = 0; y < sh; y++) {
            const sy = Math.min(srcH - 1, Math.floor((y + 0.5) * yRatio));
            for (let x = 0; x < sw; x++) {
                const sx = Math.min(srcW - 1, Math.floor((x + 0.5) * xRatio));
                const si = (sy * srcW + sx) * 4;
                const di = (y * sw + x) * 4;
                out[di]     = srcData[si];
                out[di + 1] = srcData[si + 1];
                out[di + 2] = srcData[si + 2];
                out[di + 3] = 255;
            }
        }
        return { data: out, sw, sh };
    }

    // Smooth 3x3 Gaussian blur on L, A, B channels + compute Sobel gradients (Zero-Allocation Fast Path)
    function buildVisionFeatureMaps(rgba, sw, sh) {
        const N = sw * sh;
        const L = new Float32Array(N);
        const A = new Float32Array(N);
        const B = new Float32Array(N);

        for (let i = 0, idx = 0; i < N; i++, idx += 4) {
            const r = rgba[idx];
            const g = rgba[idx + 1];
            const b = rgba[idx + 2];
            L[i] = 0.299 * r + 0.587 * g + 0.114 * b;
            A[i] = (r - g) * 0.5;
            B[i] = ((r + g) * 0.5 - b) * 0.5;
        }

        // 3x3 separable Gaussian [1, 2, 1] / 4 on L
        const Lblur = new Float32Array(N);
        const tmp = new Float32Array(N);
        for (let y = 0; y < sh; y++) {
            const row = y * sw;
            tmp[row] = L[row];
            tmp[row + sw - 1] = L[row + sw - 1];
            for (let x = 1; x < sw - 1; x++) {
                tmp[row + x] = (L[row + x - 1] + 2 * L[row + x] + L[row + x + 1]) * 0.25;
            }
        }
        for (let x = 0; x < sw; x++) {
            Lblur[x] = tmp[x];
            Lblur[(sh - 1) * sw + x] = tmp[(sh - 1) * sw + x];
            for (let y = 1; y < sh - 1; y++) {
                Lblur[y * sw + x] = (tmp[(y - 1) * sw + x] + 2 * tmp[y * sw + x] + tmp[(y + 1) * sw + x]) * 0.25;
            }
        }

        const gradMag = new Float32Array(N);
        const gxArr = new Float32Array(N);
        const gyArr = new Float32Array(N);

        for (let y = 1; y < sh - 1; y++) {
            const row = y * sw;
            for (let x = 1; x < sw - 1; x++) {
                const i = row + x;
                const gx = (
                    -Lblur[i - sw - 1] + Lblur[i - sw + 1] +
                    -2 * Lblur[i - 1]  + 2 * Lblur[i + 1] +
                    -Lblur[i + sw - 1] + Lblur[i + sw + 1]
                ) * 0.25;
                const gy = (
                    -Lblur[i - sw - 1] - 2 * Lblur[i - sw] - Lblur[i - sw + 1] +
                     Lblur[i + sw - 1] + 2 * Lblur[i + sw] + Lblur[i + sw + 1]
                ) * 0.25;
                gxArr[i] = gx;
                gyArr[i] = gy;
                gradMag[i] = Math.sqrt(gx * gx + gy * gy);
            }
        }

        return { L: Lblur, A, B, gradMag, gxArr, gyArr };
    }

    // Morphological 3x3 Close (Dilate -> Erode) + Largest Central Connected Component
    function extractMainDocumentComponent(mask, sw, sh) {
        const N = sw * sh;
        const dil = new Uint8Array(N);
        const closed = new Uint8Array(N);

        for (let y = 1; y < sh - 1; y++) {
            const r = y * sw;
            for (let x = 1; x < sw - 1; x++) {
                const i = r + x;
                if (
                    mask[i] || mask[i - 1] || mask[i + 1] ||
                    mask[i - sw] || mask[i + sw] ||
                    mask[i - sw - 1] || mask[i - sw + 1] ||
                    mask[i + sw - 1] || mask[i + sw + 1]
                ) {
                    dil[i] = 1;
                }
            }
        }
        for (let y = 1; y < sh - 1; y++) {
            const r = y * sw;
            for (let x = 1; x < sw - 1; x++) {
                const i = r + x;
                if (
                    dil[i] && dil[i - 1] && dil[i + 1] &&
                    dil[i - sw] && dil[i + sw]
                ) {
                    closed[i] = 1;
                }
            }
        }

        // Connected components BFS — pick component with highest (area * centralityWeight)
        const visited = new Uint8Array(N);
        const queue = new Int32Array(N);
        let bestPixels = null;
        let bestScore = 0;
        const cx0 = sw * 0.5, cy0 = sh * 0.5;
        const maxDist = Math.hypot(cx0, cy0);

        for (let y = 2; y < sh - 2; y++) {
            for (let x = 2; x < sw - 2; x++) {
                const start = y * sw + x;
                if (!closed[start] || visited[start]) continue;

                let head = 0, tail = 0;
                queue[tail++] = start;
                visited[start] = 1;
                let sumX = 0, sumY = 0;

                while (head < tail) {
                    const curr = queue[head++];
                    const cy = (curr / sw) | 0;
                    const cx = curr - cy * sw;
                    sumX += cx;
                    sumY += cy;

                    const nbs = [curr - 1, curr + 1, curr - sw, curr + sw];
                    for (let k = 0; k < 4; k++) {
                        const nb = nbs[k];
                        if (nb >= 0 && nb < N && closed[nb] && !visited[nb]) {
                            visited[nb] = 1;
                            queue[tail++] = nb;
                        }
                    }
                }

                const area = tail;
                if (area < N * 0.06) continue;
                const meanX = sumX / area;
                const meanY = sumY / area;
                const centrality = 1 - 0.55 * (Math.hypot(meanX - cx0, meanY - cy0) / maxDist);
                const score = area * centrality;
                if (score > bestScore) {
                    bestScore = score;
                    bestPixels = queue.slice(0, tail);
                }
            }
        }

        if (!bestPixels) return null;

        const cleanMask = new Uint8Array(N);
        for (let i = 0; i < bestPixels.length; i++) cleanMask[bestPixels[i]] = 1;

        // Collect boundary contour pixels of cleanMask
        const boundary = [];
        for (let i = 0; i < bestPixels.length; i++) {
            const idx = bestPixels[i];
            const y = (idx / sw) | 0;
            const x = idx - y * sw;
            if (x <= 1 || x >= sw - 2 || y <= 1 || y >= sh - 2) {
                boundary.push({ x, y });
            } else if (!cleanMask[idx - 1] || !cleanMask[idx + 1] || !cleanMask[idx - sw] || !cleanMask[idx + sw]) {
                boundary.push({ x, y });
            }
        }

        return { mask: cleanMask, area: bestPixels.length, boundary };
    }

    // Snap an initial quad's 4 edges directly onto the sharpest normal-aligned gradient peak
    function snapQuadEdgesToGradientPeaks(seedQuad, features, sw, sh) {
        if (!seedQuad || !isConvexQuad(seedQuad)) return seedQuad;
        const { L, gradMag, gxArr, gyArr } = features;
        const snappedLines = [];

        for (let side = 0; side < 4; side++) {
            const pA = seedQuad[side];
            const pB = seedQuad[(side + 1) % 4];
            const vx = pB.x - pA.x;
            const vy = pB.y - pA.y;
            const segLen = Math.hypot(vx, vy);
            if (segLen < 14) return seedQuad;

            const ux = vx / segLen;
            const uy = vy / segLen;
            // Clockwise quad in screen coords: inward normal is (-uy, ux)
            const nx = -uy;
            const ny = ux;

            const peakPts = [];
            const stations = 26;
            const searchRadius = Math.min(6, Math.max(3, Math.round(segLen * 0.035)));

            for (let k = 3; k < stations - 3; k++) {
                const t = k / stations;
                const bx = pA.x + vx * t;
                const by = pA.y + vy * t;

                let bestOff = 0;
                let bestScore = 0;

                for (let off = -searchRadius; off <= searchRadius; off++) {
                    const px = Math.round(bx + nx * off);
                    const py = Math.round(by + ny * off);
                    if (px < 2 || px >= sw - 2 || py < 2 || py >= sh - 2) continue;
                    const idx = py * sw + px;
                    const gm = gradMag[idx];
                    if (gm < 7.5) continue;

                    const normalProj = Math.abs(gxArr[idx] * nx + gyArr[idx] * ny);
                    const align = normalProj / (gm + 1e-4);
                    if (align < 0.65) continue;

                    // Prefer nearby peak + brighter interior paper transition
                    const ix = Math.min(sw - 1, Math.max(0, Math.round(px + nx * 2.5)));
                    const iy = Math.min(sh - 1, Math.max(0, Math.round(py + ny * 2.5)));
                    const ox = Math.min(sw - 1, Math.max(0, Math.round(px - nx * 2.5)));
                    const oy = Math.min(sh - 1, Math.max(0, Math.round(py - ny * 2.5)));
                    const stepBonus = L[iy * sw + ix] >= L[oy * sw + ox] ? 1.15 : 0.9;
                    const distWeight = 1 / (1 + Math.abs(off) * 0.18);
                    const score = normalProj * stepBonus * distWeight;

                    if (score > bestScore) {
                        bestScore = score;
                        bestOff = off;
                    }
                }

                if (bestScore > 7.5) {
                    peakPts.push({
                        x: bx + nx * bestOff,
                        y: by + ny * bestOff,
                        w: bestScore
                    });
                }
            }

            if (peakPts.length < 6) {
                const a = nx, b = ny, c = -(a * pA.x + b * pA.y);
                snappedLines.push({ a, b, c });
                continue;
            }

            let line = fitLineWeightedTLS(peakPts);
            if (line) {
                const inliers = [];
                for (let i = 0; i < peakPts.length; i++) {
                    const d = Math.abs(line.a * peakPts[i].x + line.b * peakPts[i].y + line.c);
                    if (d <= 2.0) {
                        inliers.push({ x: peakPts[i].x, y: peakPts[i].y, w: peakPts[i].w / (0.35 + d) });
                    }
                }
                if (inliers.length >= 5) {
                    line = fitLineWeightedTLS(inliers) || line;
                }
            }
            snappedLines.push(line || { a: nx, b: ny, c: -(nx * pA.x + ny * pA.y) });
        }

        const tl = intersectLines(snappedLines[3], snappedLines[0]);
        const tr = intersectLines(snappedLines[0], snappedLines[1]);
        const br = intersectLines(snappedLines[1], snappedLines[2]);
        const bl = intersectLines(snappedLines[2], snappedLines[3]);
        if (!tl || !tr || !br || !bl) return seedQuad;

        const candidate = [tl, tr, br, bl];
        const margin = Math.max(sw, sh) * 0.05;
        for (let i = 0; i < 4; i++) {
            if (
                candidate[i].x < -margin || candidate[i].x > sw - 1 + margin ||
                candidate[i].y < -margin || candidate[i].y > sh - 1 + margin
            ) {
                return seedQuad;
            }
        }
        if (!isConvexQuad(candidate) || !quadAnglesValid(candidate, 34, 146)) return seedQuad;
        return orderQuadCornersClockwise(candidate);
    }

    // Fallback Cue B: Directional Gradient Ray Scanner (for white paper on white/light table)
    function detectQuadByGradientRays(features, sw, sh) {
        const { L, gradMag, gxArr, gyArr } = features;
        const cx = sw * 0.5;
        const cy = sh * 0.5;

        const sortedG = Array.from(gradMag).sort((a, b) => a - b);
        const gThresh = Math.max(12.5, sortedG[Math.floor(sortedG.length * 0.90)]);

        const rayPts = [];
        const numRays = 72;
        const maxR = Math.hypot(sw, sh) * 0.50;
        const borderMargin = Math.max(4, Math.round(Math.min(sw, sh) * 0.022));

        for (let rIdx = 0; rIdx < numRays; rIdx++) {
            const angle = (rIdx / numRays) * Math.PI * 2;
            const dx = Math.cos(angle);
            const dy = Math.sin(angle);
            // Tangent perpendicular to ray
            const tx = -dy;
            const ty = dx;

            let bestR = -1;
            let bestVal = 0;
            const minStart = Math.min(sw, sh) * 0.14;

            for (let r = minStart; r < maxR; r += 1.0) {
                const px = Math.round(cx + dx * r);
                const py = Math.round(cy + dy * r);
                if (px < borderMargin || px >= sw - borderMargin || py < borderMargin || py >= sh - borderMargin) break;
                const idx = py * sw + px;
                const gm = gradMag[idx];
                if (gm < gThresh) continue;

                const align = Math.abs(gxArr[idx] * dx + gyArr[idx] * dy) / (gm + 1e-4);
                if (align < 0.68) continue;

                // Require tangential edge continuity so isolated floor speckles are ignored
                const t1x = Math.min(sw - 2, Math.max(1, Math.round(px + tx * 2)));
                const t1y = Math.min(sh - 2, Math.max(1, Math.round(py + ty * 2)));
                const t2x = Math.min(sw - 2, Math.max(1, Math.round(px - tx * 2)));
                const t2y = Math.min(sh - 2, Math.max(1, Math.round(py - ty * 2)));
                const tangSupport = (gradMag[t1y * sw + t1x] + gradMag[t2y * sw + t2x]) * 0.5;
                if (tangSupport < gThresh * 0.45) continue;

                // Check inside-vs-outside lightness step along ray
                const inX = Math.min(sw - 1, Math.max(0, Math.round(px - dx * 3)));
                const inY = Math.min(sh - 1, Math.max(0, Math.round(py - dy * 3)));
                const outX = Math.min(sw - 1, Math.max(0, Math.round(px + dx * 3)));
                const outY = Math.min(sh - 1, Math.max(0, Math.round(py + dy * 3)));
                const stepL = Math.abs(L[inY * sw + inX] - L[outY * sw + outX]);
                if (stepL < 5.5) continue;

                const radialBonus = 0.70 + 0.40 * (r / Math.min(sw, sh));
                const score = gm * align * radialBonus * (1 + Math.min(0.6, stepL / 40));
                if (score > bestVal) {
                    bestVal = score;
                    bestR = r;
                }
            }

            if (bestR > 0) {
                rayPts.push({ x: cx + dx * bestR, y: cy + dy * bestR });
            }
        }

        if (rayPts.length < 26) return null;
        const hull = computeConvexHull(rayPts);
        const quad = findMaxAreaQuadOnHull(hull);
        if (!quad || !isConvexQuad(quad) || !quadAnglesValid(quad, 34, 146)) return null;
        const refined = refineQuadByEdgeLines(quad, rayPts, gradMag, sw, sh);
        return snapQuadEdgesToGradientPeaks(refined, features, sw, sh);
    }

    /**
     * Multi-Cue Physical Document Quad Confidence Evaluator (0.0 -> 0.99)
     * Rejects non-document textured floors, furniture, and viewport-border hulls by verifying:
     *  1. Zero multi-side viewport frame hugging
     *  2. Normal-aligned gradient support on individual sides (at least 3-4 sides)
     *  3. Coherent Inside-vs-Outside CIE-LAB step contrast across paper boundaries
     *  4. Interior paper substrate planarity & chroma uniformity (robust to dark printed text/stamps)
     */
    function evaluateQuadDocumentConfidence(quad, features, sw, sh, isCardHint = false) {
        if (!quad || !isConvexQuad(quad) || !quadAnglesValid(quad, 34, 146)) return 0;
        const areaRatio = quadArea(quad[0], quad[1], quad[2], quad[3]) / (sw * sh);
        if (areaRatio < 0.065 || areaRatio > 0.945) return 0;

        const { L, A, B, gradMag, gxArr, gyArr } = features;

        // 1. Reject quads hugging >= 2 outer camera borders (prevents locking onto camera frame over textured floor)
        const borderTol = Math.max(2.5, Math.min(sw, sh) * 0.018);
        let borderHugSides = 0;
        for (let s = 0; s < 4; s++) {
            const pA = quad[s];
            const pB = quad[(s + 1) % 4];
            const hugLeft = pA.x <= borderTol && pB.x <= borderTol;
            const hugRight = pA.x >= sw - 1 - borderTol && pB.x >= sw - 1 - borderTol;
            const hugTop = pA.y <= borderTol && pB.y <= borderTol;
            const hugBot = pA.y >= sh - 1 - borderTol && pB.y >= sh - 1 - borderTol;
            if (hugLeft || hugRight || hugTop || hugBot) borderHugSides++;
        }
        if (borderHugSides >= 2) return 0;

        // 2. Per-side normal-aligned gradient & inside/outside step contrast verification
        const sideScores = new Float32Array(4);
        let signedBrightInsideVotes = 0;
        let totalBoundarySamples = 0;

        for (let s = 0; s < 4; s++) {
            const pA = quad[s];
            const pB = quad[(s + 1) % 4];
            const vx = pB.x - pA.x;
            const vy = pB.y - pA.y;
            const segLen = Math.hypot(vx, vy);
            if (segLen < 12) return 0;

            const ux = vx / segLen;
            const uy = vy / segLen;
            const nx = -uy; // inward normal
            const ny = ux;

            let alignedHits = 0;
            let stepHits = 0;
            let posPolarity = 0;
            let negPolarity = 0;
            let samples = 0;
            const steps = 30;

            for (let k = 3; k < steps - 3; k++) {
                const t = k / steps;
                const cx = pA.x + vx * t;
                const cy = pA.y + vy * t;
                const rx = Math.round(cx);
                const ry = Math.round(cy);
                if (rx < 2 || rx >= sw - 2 || ry < 2 || ry >= sh - 2) continue;
                samples++;
                totalBoundarySamples++;

                // Best normal-aligned gradient within +-2px along normal
                let bestNormalG = 0;
                for (let off = -2; off <= 2; off++) {
                    const gxP = Math.min(sw - 2, Math.max(1, Math.round(cx + nx * off)));
                    const gyP = Math.min(sh - 2, Math.max(1, Math.round(cy + ny * off)));
                    const idx = gyP * sw + gxP;
                    const gm = gradMag[idx];
                    if (gm < 6.0) continue;
                    const nProj = Math.abs(gxArr[idx] * nx + gyArr[idx] * ny);
                    const align = nProj / (gm + 1e-4);
                    if (align >= 0.66 && nProj > bestNormalG) {
                        bestNormalG = nProj;
                    }
                }
                if (bestNormalG >= 8.0) {
                    alignedHits += Math.min(1.25, bestNormalG / 20);
                }

                // Inside (+3.5px inward) vs Outside (-3.5px outward) CIE-LAB step contrast
                const inX = Math.min(sw - 1, Math.max(0, Math.round(cx + nx * 3.5)));
                const inY = Math.min(sh - 1, Math.max(0, Math.round(cy + ny * 3.5)));
                const outX = Math.min(sw - 1, Math.max(0, Math.round(cx - nx * 3.5)));
                const outY = Math.min(sh - 1, Math.max(0, Math.round(cy - ny * 3.5)));
                const inIdx = inY * sw + inX;
                const outIdx = outY * sw + outX;

                const dLSigned = L[inIdx] - L[outIdx];
                const dChroma = Math.hypot(A[inIdx] - A[outIdx], B[inIdx] - B[outIdx]);
                const dLab = Math.abs(dLSigned) + 1.45 * dChroma;

                if (dLab >= 9.5) {
                    stepHits += Math.min(1.2, dLab / 26);
                    if (dLSigned >= 5) {
                        posPolarity++;
                        signedBrightInsideVotes++;
                    } else if (dLSigned <= -5) {
                        negPolarity++;
                    }
                }
            }

            if (samples < 8) {
                sideScores[s] = 0;
                continue;
            }
            const edgeRatio = Math.min(1, alignedHits / samples);
            const stepRatio = Math.min(1, stepHits / samples);
            const polarityCoherence = (posPolarity + negPolarity) > 0
                ? Math.max(posPolarity, negPolarity) / (posPolarity + negPolarity)
                : 0.5;
            sideScores[s] = (0.58 * edgeRatio + 0.42 * stepRatio) * (0.72 + 0.28 * polarityCoherence);
        }

        const sortedSides = Array.from(sideScores).sort((a, b) => a - b);
        const meanSide = (sortedSides[0] + sortedSides[1] + sortedSides[2] + sortedSides[3]) * 0.25;

        // Require genuine straight-edge support on at least 3-4 sides (eliminates single chair leg + 3 floor hull lines)
        if (sortedSides[1] < 0.27 || sortedSides[2] < 0.36 || meanSide < 0.38) {
            return 0;
        }
        if (borderHugSides === 1 && sortedSides[0] < 0.12 && sortedSides[1] < 0.42) {
            return 0;
        }

        // 3. Interior Paper Substrate Planarity & Chroma Homogeneity (4x4 bilinear grid inside quad)
        const gridCoords = [0.22, 0.40, 0.60, 0.78];
        const patchL = [];
        const patchA = [];
        const patchB = [];
        const patchU = [];
        const patchV = [];

        for (let gi = 0; gi < 4; gi++) {
            const v = gridCoords[gi];
            for (let gj = 0; gj < 4; gj++) {
                const u = gridCoords[gj];
                // Bilinear interpolation of clockwise quad [TL, TR, BR, BL]
                const px =
                    (1 - u) * (1 - v) * quad[0].x +
                    u * (1 - v) * quad[1].x +
                    u * v * quad[2].x +
                    (1 - u) * v * quad[3].x;
                const py =
                    (1 - u) * (1 - v) * quad[0].y +
                    u * (1 - v) * quad[1].y +
                    u * v * quad[2].y +
                    (1 - u) * v * quad[3].y;

                const localSamples = [];
                for (let dy = -2; dy <= 2; dy++) {
                    for (let dx = -2; dx <= 2; dx++) {
                        const sx = Math.min(sw - 1, Math.max(0, Math.round(px + dx)));
                        const sy = Math.min(sh - 1, Math.max(0, Math.round(py + dy)));
                        const idx = sy * sw + sx;
                        localSamples.push({ l: L[idx], a: A[idx], b: B[idx] });
                    }
                }
                // 80th percentile lightness samples underlying paper substrate while ignoring dark printed text
                localSamples.sort((p, q) => p.l - q.l);
                const pick = localSamples[Math.floor(localSamples.length * 0.80)];
                patchL.push(pick.l);
                patchA.push(pick.a);
                patchB.push(pick.b);
                patchU.push(u - 0.5);
                patchV.push(v - 0.5);
            }
        }

        // Fit linear illumination plane L(u,v) = c0 + cU*(u-0.5) + cV*(v-0.5) using median-anchored substrate inliers
        // so embedded ID portrait photos (blue backdrop / face / hair), QR matrices, or red stamps (3-5 of 16 patches)
        // never masquerade as multi-object floor clutter!
        const nP = patchL.length;
        const sortedPL = patchL.slice().sort((x, y) => x - y);
        const sortedPA = patchA.slice().sort((x, y) => x - y);
        const sortedPB = patchB.slice().sort((x, y) => x - y);
        const medPL = sortedPL[nP >> 1];
        const medPA = sortedPA[nP >> 1];
        const medPB = sortedPB[nP >> 1];

        let meanPL = 0;
        for (let i = 0; i < nP; i++) meanPL += patchL[i];
        meanPL /= nP;

        let suu = 0, svv = 0, sul = 0, svl = 0;
        for (let i = 0; i < nP; i++) {
            // Weight down extreme dark/colored portrait patches when fitting substrate illumination plane
            const dC0 = Math.hypot(patchA[i] - medPA, patchB[i] - medPB);
            const w = (Math.abs(patchL[i] - medPL) > 45 || dC0 > 18) ? 0.15 : 1.0;
            suu += w * patchU[i] * patchU[i];
            svv += w * patchV[i] * patchV[i];
            sul += w * patchU[i] * (patchL[i] - medPL);
            svl += w * patchV[i] * (patchL[i] - medPL);
        }
        const slopeU = suu > 1e-4 ? sul / suu : 0;
        const slopeV = svv > 1e-4 ? svl / svv : 0;

        const patchResiduals = [];
        for (let i = 0; i < nP; i++) {
            const predL = medPL + slopeU * patchU[i] + slopeV * patchV[i];
            const errL = Math.abs(patchL[i] - predL);
            const errC = Math.hypot(patchA[i] - medPA, patchB[i] - medPB);
            patchResiduals.push({ errL, errC, combined: errL + 1.5 * errC });
        }
        patchResiduals.sort((p, q) => p.combined - q.combined);

        // Cards/Passports have portrait + QR + emblem (~30% area -> keep 11/16 substrate patches);
        // A4 sheets allow a stamp/diagram (~12% area -> keep 14/16 substrate patches, unless all 4 edges are razor-sharp >= 0.55)
        const hasFourStrongEdges = (sortedSides[0] >= 0.54 && meanSide >= 0.68);
        const inlierCount = (isCardHint || hasFourStrongEdges) ? Math.min(nP, 11) : Math.min(nP, 14);

        let planarMadL = 0;
        let chromaSpread = 0;
        for (let i = 0; i < inlierCount; i++) {
            planarMadL += patchResiduals[i].errL;
            chromaSpread += patchResiduals[i].errC;
        }
        planarMadL /= Math.max(1, inlierCount);
        chromaSpread /= Math.max(1, inlierCount);

        // Multi-object clutter (e.g. slate stone + sandal + wooden chair) has high non-planar L residual & high chroma spread
        if (planarMadL > 22.0 || chromaSpread > 13.5) {
            return 0;
        }
        const surfaceQuality = Math.max(
            0,
            Math.min(1, 1 - (planarMadL / 28) * 0.55 - (chromaSpread / 18) * 0.45)
        );

        // 4. Physical 3D aspect ratio plausibility check
        const aspect3D = recover3DAspectRatio(quad, sw, sh, 'free_3d', 600);
        if (aspect3D.aspectWH < 0.36 || aspect3D.aspectWH > 2.75) {
            return 0;
        }
        const ratioNorm = aspect3D.aspectWH <= 1 ? aspect3D.aspectWH : 1 / aspect3D.aspectWH;
        // Standard A4 (0.707), Letter (0.773), ID Card (0.631) all fall in [0.56, 0.84]
        const docAspectBonus = (ratioNorm >= 0.55 && ratioNorm <= 0.85) ? 0.06 : 0;
        const brightPaperBonus = (medPL >= 145 && signedBrightInsideVotes > totalBoundarySamples * 0.35) ? 0.05 : 0;

        const rawConf = meanSide * 0.72 + surfaceQuality * 0.22 + docAspectBonus + brightPaperBonus;
        if (rawConf < 0.45) return 0;
        return Math.min(0.99, rawConf);
    }

    /**
     * Primary AI Document 4-Corner Detector on raw RGBA pixels
     * @param {Uint8ClampedArray} srcData
     * @param {number} srcW
     * @param {number} srcH
     * @param {object} options { padPct: 0, modeHint: 'a4' | 'card' }
     */
    function detectDocumentQuadFromPixels(srcData, srcW, srcH, options = {}) {
        const padPct = typeof options.padPct === 'number' ? options.padPct : 0;
        const { data, sw, sh } = downsampleRgba(srcData, srcW, srcH, 360);
        const features = buildVisionFeatureMaps(data, sw, sh);
        const { L, A, B, gradMag } = features;
        const N = sw * sh;

        // 1. Model outer border background ring
        const bgL = [], bgA = [], bgB = [];
        const bThick = Math.max(2, Math.round(Math.min(sw, sh) * 0.025));
        for (let x = 0; x < sw; x += 2) {
            for (let t = 0; t < bThick; t++) {
                const iTop = t * sw + x;
                const iBot = (sh - 1 - t) * sw + x;
                bgL.push(L[iTop], L[iBot]);
                bgA.push(A[iTop], A[iBot]);
                bgB.push(B[iTop], B[iBot]);
            }
        }
        for (let y = bThick; y < sh - bThick; y += 2) {
            for (let t = 0; t < bThick; t++) {
                const iL = y * sw + t;
                const iR = y * sw + (sw - 1 - t);
                bgL.push(L[iL], L[iR]);
                bgA.push(A[iL], A[iR]);
                bgB.push(B[iL], B[iR]);
            }
        }

        const med = (arr) => {
            const s = arr.slice().sort((x, y) => x - y);
            return s[s.length >> 1];
        };
        const mBgL = med(bgL);
        const mBgA = med(bgA);
        const mBgB = med(bgB);

        let madBg = 0;
        for (let i = 0; i < bgL.length; i++) {
            madBg += Math.abs(bgL[i] - mBgL) + 1.3 * (Math.abs(bgA[i] - mBgA) + Math.abs(bgB[i] - mBgB));
        }
        madBg /= Math.max(1, bgL.length);

        // 2. Model interior paper core lightness (upper 75th percentile of central region)
        const coreL = [];
        for (let y = Math.floor(sh * 0.28); y < Math.floor(sh * 0.72); y += 2) {
            for (let x = Math.floor(sw * 0.28); x < Math.floor(sw * 0.72); x += 2) {
                coreL.push(L[y * sw + x]);
            }
        }
        coreL.sort((x, y) => x - y);
        const paperL = coreL.length ? coreL[Math.floor(coreL.length * 0.75)] : 210;

        let bestQuadSmall = null;
        let bestConf = 0;

        const isCardHint = (
            options.modeHint === 'card' ||
            options.modeHint === 'id_card' ||
            options.modeHint === 'passport'
        );
        const minAreaFrac = isCardHint ? 0.024 : 0.065;
        const maxAreaFrac = isCardHint ? 0.968 : 0.945;

        const tryMaskCandidate = (mask) => {
            const comp = extractMainDocumentComponent(mask, sw, sh);
            if (!comp || comp.area < N * minAreaFrac || comp.area > N * maxAreaFrac || comp.boundary.length < 24) return;
            const hull = computeConvexHull(comp.boundary);
            const seedQuad = findMaxAreaQuadOnHull(hull);
            if (!seedQuad || !isConvexQuad(seedQuad)) return;
            const lineRefined = refineQuadByEdgeLines(seedQuad, comp.boundary, gradMag, sw, sh);
            const peakSnapped = snapQuadEdgesToGradientPeaks(lineRefined, features, sw, sh);

            for (const cand of [peakSnapped, lineRefined]) {
                const conf = evaluateQuadDocumentConfidence(cand, features, sw, sh, isCardHint);
                if (conf > bestConf) {
                    bestConf = conf;
                    bestQuadSmall = cand;
                }
            }
        };

        // 3A. Cue A1: Adaptive CIE-LAB Saliency against outer perimeter
        const fgMask = new Uint8Array(N);
        const adaptiveThresh = Math.max(16, Math.min(58, madBg * 2.0 + 14));
        const paperBrighterThanBg = (paperL - mBgL) > 12;

        for (let i = 0; i < N; i++) {
            const dL = Math.abs(L[i] - mBgL);
            const dC = Math.hypot(A[i] - mBgA, B[i] - mBgB);
            let diffScore = dL + dC * 1.65;
            if (paperBrighterThanBg && L[i] > mBgL + 10) {
                diffScore += (L[i] - mBgL) * 0.45;
            }
            if (diffScore > adaptiveThresh) {
                fgMask[i] = 1;
            }
        }
        tryMaskCandidate(fgMask);

        // 3B. Cue A2: Bright Low-Chroma Paper / Guilloche ID Card Mask
        const maxSheetChroma = isCardHint ? 48 : 26;
        if (bestConf < 0.78 && paperL >= (isCardHint ? 126 : 145)) {
            const paperMask = new Uint8Array(N);
            const minSheetL = Math.max(mBgL + 12, Math.min(paperL - (isCardHint ? 44 : 36), 175));
            for (let i = 0; i < N; i++) {
                const chroma = Math.hypot(A[i], B[i]);
                if (L[i] >= minSheetL && chroma <= maxSheetChroma) {
                    paperMask[i] = 1;
                }
            }
            tryMaskCandidate(paperMask);
        }

        // 4. Cue B: Normal-Aligned Gradient Ray Detector (for white paper on white/light table)
        if (!bestQuadSmall || bestConf < 0.68) {
            const rayQuad = detectQuadByGradientRays(features, sw, sh);
            if (rayQuad) {
                const rayConf = evaluateQuadDocumentConfidence(rayQuad, features, sw, sh, isCardHint);
                if (rayConf > bestConf && rayConf >= 0.48) {
                    bestQuadSmall = rayQuad;
                    bestConf = rayConf;
                }
            }
        }

        // 5. Cue C: Text-Stroke Content Island & Paper-Substrate Flood-Fill (for imported photos on low-contrast or complex backgrounds)
        if (!bestQuadSmall || bestConf < 0.56) {
            const CELL = 8;
            const cw = Math.floor(sw / CELL);
            const ch = Math.floor(sh / CELL);
            if (cw >= 8 && ch >= 8) {
                const cCount = cw * ch;
                const cellMaxL = new Float32Array(cCount);
                const cellChroma = new Float32Array(cCount);
                const cellEdgeMax = new Float32Array(cCount);
                const isTextCell = new Uint8Array(cCount);
                const subLs = [];
                const subCs = [];
                let totalTextCells = 0;
                let borderTextCells = 0;
                let borderTotal = 0;

                for (let cy = 0; cy < ch; cy++) {
                    const y0 = cy * CELL;
                    for (let cx = 0; cx < cw; cx++) {
                        const x0 = cx * CELL;
                        const ci = cy * cw + cx;
                        let maxL = 0, minL = 255, sumC = 0, maxG = 0;
                        for (let dy = 0; dy < CELL; dy++) {
                            const rOff = (y0 + dy) * sw + x0;
                            for (let dx = 0; dx < CELL; dx++) {
                                const p = rOff + dx;
                                const lv = L[p];
                                if (lv > maxL) maxL = lv;
                                if (lv < minL) minL = lv;
                                sumC += Math.sqrt(A[p] * A[p] + B[p] * B[p]);
                                if (gradMag[p] > maxG) maxG = gradMag[p];
                            }
                        }
                        const avgC = sumC / (CELL * CELL);
                        cellMaxL[ci] = maxL;
                        cellChroma[ci] = avgC;
                        cellEdgeMax[ci] = maxG;

                        let strokeHits = 0;
                        if (maxL >= 88 && (maxL - minL) >= 30 && avgC <= (isCardHint ? 42 : 26)) {
                            for (let dy = 0; dy < CELL; dy++) {
                                const rOff = (y0 + dy) * sw + x0;
                                for (let dx = 0; dx < CELL; dx++) {
                                    const p = rOff + dx;
                                    if (gradMag[p] > 15 && (maxL - L[p]) > 22) strokeHits++;
                                }
                            }
                        }
                        const isBorder = (cx === 0 || cy === 0 || cx === cw - 1 || cy === ch - 1);
                        if (isBorder) borderTotal++;
                        if (strokeHits >= 4) {
                            isTextCell[ci] = 1;
                            totalTextCells++;
                            if (isBorder) borderTextCells++;
                            else {
                                subLs.push(maxL);
                                subCs.push(avgC);
                            }
                        }
                    }
                }

                if (totalTextCells >= 8 && subLs.length >= 6 && (borderTextCells / Math.max(1, borderTotal)) < 0.22) {
                    subLs.sort((a, b) => a - b);
                    subCs.sort((a, b) => a - b);
                    const medSubL = subLs[subLs.length >> 1];
                    const medSubC = subCs[subCs.length >> 1];

                    const visited = new Uint8Array(cCount);
                    const queue = new Int32Array(cCount);
                    let qHead = 0, qTail = 0;
                    for (let ci = 0; ci < cCount; ci++) {
                        if (isTextCell[ci] && Math.abs(cellMaxL[ci] - medSubL) <= 32) {
                            visited[ci] = 1;
                            queue[qTail++] = ci;
                        }
                    }
                    while (qHead < qTail) {
                        const cur = queue[qHead++];
                        const cx = cur % cw;
                        const cy = (cur / cw) | 0;
                        const nbrs = [
                            cy > 0 ? cur - cw : -1,
                            cy < ch - 1 ? cur + cw : -1,
                            cx > 0 ? cur - 1 : -1,
                            cx < cw - 1 ? cur + 1 : -1
                        ];
                        for (let k = 0; k < 4; k++) {
                            const nb = nbrs[k];
                            if (nb < 0 || visited[nb]) continue;
                            if (
                                Math.abs(cellMaxL[nb] - medSubL) <= 24 &&
                                cellChroma[nb] <= medSubC + 14 &&
                                (isTextCell[nb] || cellEdgeMax[nb] < 38)
                            ) {
                                visited[nb] = 1;
                                queue[qTail++] = nb;
                            }
                        }
                    }

                    const textIslandMask = new Uint8Array(N);
                    for (let cy = 0; cy < ch; cy++) {
                        for (let cx = 0; cx < cw; cx++) {
                            if (!visited[cy * cw + cx]) continue;
                            const y0 = cy * CELL;
                            const x0 = cx * CELL;
                            for (let dy = 0; dy < CELL; dy++) {
                                const rOff = (y0 + dy) * sw + x0;
                                for (let dx = 0; dx < CELL; dx++) {
                                    textIslandMask[rOff + dx] = 1;
                                }
                            }
                        }
                    }
                    tryMaskCandidate(textIslandMask);
                }
            }
        }

        const scaleX = srcW / sw;
        const scaleY = srcH / sh;

        let finalCorners;
        let detected = false;

        if (bestQuadSmall && bestConf >= 0.48) {
            detected = true;
            const unpadded = bestQuadSmall.map(p => ({
                x: p.x * scaleX,
                y: p.y * scaleY
            }));
            finalCorners = applyOutwardCornerPadding(unpadded, padPct, srcW, srcH);
        } else {
            // Safe full-frame fallback (never crops off document content when already pre-cropped!)
            bestConf = 0.0;
            finalCorners = [
                { x: 0, y: 0 },
                { x: srcW - 1, y: 0 },
                { x: srcW - 1, y: srcH - 1 },
                { x: 0, y: srcH - 1 }
            ];
        }

        const aspectInfo = recover3DAspectRatio(finalCorners, srcW, srcH, options.modeHint || 'a4_auto');

        return {
            detected,
            corners: finalCorners.map(p => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 })),
            confidence: Math.round(bestConf * 100) / 100,
            detectedPaperType: aspectInfo.paperType,
            estimatedAspect3D: aspectInfo.aspectWH,
            targetWidthPx: aspectInfo.targetW,
            targetHeightPx: aspectInfo.targetH
        };
    }

    /* =========================================================================
       4. 3D PERSPECTIVE ASPECT-RATIO RECOVERY (ZERO CONTENT DISTORTION)
       ========================================================================= */

    /**
     * Recovers physical 3D width/height aspect ratio of a perspective-projected rectangle
     * using Zhang's projective cross-ratio formulation regularized by camera FOV.
     */
    function recover3DAspectRatio(corners, imgW, imgH, modeHint = 'a4_auto', maxLongEdgePx = 2480) {
        const ordered = orderQuadCornersClockwise(corners);
        const [p0, p1, p2, p3] = ordered; // TL, TR, BR, BL

        const topW = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        const botW = Math.hypot(p2.x - p3.x, p2.y - p3.y);
        const lftH = Math.hypot(p3.x - p0.x, p3.y - p0.y);
        const rgtH = Math.hypot(p2.x - p1.x, p2.y - p1.y);

        const avgW2D = (topW + botW) * 0.5;
        const avgH2D = (lftH + rgtH) * 0.5;
        let aspectWH = avgW2D / Math.max(1, avgH2D);

        // Projective 3D foreshortening rectification around principal point (u0, v0)
        const u0 = imgW * 0.5;
        const v0 = imgH * 0.5;
        const m1 = [p0.x - u0, p0.y - v0, 1]; // TL
        const m2 = [p1.x - u0, p1.y - v0, 1]; // TR
        const m3 = [p3.x - u0, p3.y - v0, 1]; // BL
        const m4 = [p2.x - u0, p2.y - v0, 1]; // BR

        const cross3 = (a, b) => [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0]
        ];
        const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

        const m1xm4 = cross3(m1, m4);
        const denom2 = dot3(cross3(m2, m4), m3);
        const denom3 = dot3(cross3(m3, m4), m2);

        if (Math.abs(denom2) > 1e-5 && Math.abs(denom3) > 1e-5) {
            const k2 = dot3(m1xm4, m3) / denom2;
            const k3 = dot3(m1xm4, m2) / denom3;

            if (k2 > 0.25 && k2 < 4.0 && k3 > 0.25 && k3 < 4.0) {
                // Estimate focal length f; damp when only 1 vanishing point is active so height is never over-stretched
                let f = 0.62 * Math.max(imgW, imgH);
                const fDenom = (k2 - 1) * (k3 - 1);
                if (Math.abs(fDenom) > 2e-3) {
                    const fNum = -(
                        (k2 * m2[0] - m1[0]) * (k3 * m3[0] - m1[0]) +
                        (k2 * m2[1] - m1[1]) * (k3 * m3[1] - m1[1])
                    );
                    const f2 = fNum / fDenom;
                    const diag = Math.hypot(imgW, imgH);
                    if (f2 > (0.35 * diag) * (0.35 * diag) && f2 < (2.6 * diag) * (2.6 * diag)) {
                        f = 0.60 * Math.sqrt(f2) + 0.40 * f;
                    }
                }

                const n2x = k2 * m2[0] - m1[0];
                const n2y = k2 * m2[1] - m1[1];
                const n2z = (k2 - 1) * f;

                const n3x = k3 * m3[0] - m1[0];
                const n3y = k3 * m3[1] - m1[1];
                const n3z = (k3 - 1) * f;

                const lenW3D = Math.hypot(n2x, n2y, n2z);
                const lenH3D = Math.hypot(n3x, n3y, n3z);
                if (lenW3D > 1 && lenH3D > 1) {
                    const ratio3D = lenW3D / lenH3D;
                    if (ratio3D > 0.2 && ratio3D < 5.0) {
                        aspectWH = ratio3D;
                    }
                }
            }
        }

        // Classify physical paper geometry & apply distortion-free ISO A4 / ID-1 lock when appropriate
        const PASSPORT_RATIO = 125.0 / 88.0;
        let paperType = 'freeform';
        if (modeHint === 'a4_portrait') {
            aspectWH = ISO_A4_RATIO_PORTRAIT;
            paperType = 'a4';
        } else if (modeHint === 'a4_landscape') {
            aspectWH = ISO_A4_RATIO_LANDSCAPE;
            paperType = 'a4';
        } else if (modeHint === 'id_card') {
            aspectWH = aspectWH >= 1 ? ID_CARD_RATIO : (1 / ID_CARD_RATIO);
            paperType = 'id_card';
        } else if (modeHint === 'passport') {
            aspectWH = aspectWH >= 1 ? PASSPORT_RATIO : (1 / PASSPORT_RATIO);
            paperType = 'passport';
        } else if (modeHint === 'a4_auto') {
            if (Math.abs(aspectWH - ISO_A4_RATIO_PORTRAIT) / ISO_A4_RATIO_PORTRAIT <= 0.26) {
                aspectWH = ISO_A4_RATIO_PORTRAIT;
                paperType = 'a4';
            } else if (Math.abs(aspectWH - ISO_A4_RATIO_LANDSCAPE) / ISO_A4_RATIO_LANDSCAPE <= 0.26) {
                aspectWH = ISO_A4_RATIO_LANDSCAPE;
                paperType = 'a4';
            } else if (Math.abs(aspectWH - ID_CARD_RATIO) / ID_CARD_RATIO <= 0.10) {
                aspectWH = ID_CARD_RATIO;
                paperType = 'id_card';
            }
        }

        // Compute optimal high-resolution target pixel dimensions without downscaling crisp details
        const naturalLong = Math.max(topW, botW, lftH, rgtH);
        const minLong = Math.min(maxLongEdgePx, 2360);
        const longEdge = Math.round(Math.max(minLong, Math.min(maxLongEdgePx, naturalLong * 1.24)));

        let targetW, targetH;
        if (aspectWH >= 1) {
            targetW = longEdge;
            targetH = Math.max(240, Math.round(longEdge / aspectWH));
        } else {
            targetH = longEdge;
            targetW = Math.max(240, Math.round(longEdge * aspectWH));
        }

        return { aspectWH, paperType, targetW, targetH };
    }

    /* =========================================================================
       5. HIGH-PRECISION PERSPECTIVE WARP (CATMULL-ROM BICUBIC & BILINEAR)
       ========================================================================= */

    // Precomputed 1024-subdivision Catmull-Rom Bicubic Spline LUT (0 heap allocations per pixel vs ~7.88M arrays/page)
    const _CATMULL_SUBDIV = 1024;
    const _CATMULL_LUT = new Float32Array((_CATMULL_SUBDIV + 1) * 4);
    (function initCatmullLut() {
        for (let i = 0; i <= _CATMULL_SUBDIV; i++) {
            const t = i / _CATMULL_SUBDIV;
            const t2 = t * t;
            const t3 = t2 * t;
            const base = i * 4;
            _CATMULL_LUT[base]     = -0.5 * t3 + t2 - 0.5 * t;
            _CATMULL_LUT[base + 1] =  1.5 * t3 - 2.5 * t2 + 1.0;
            _CATMULL_LUT[base + 2] = -1.5 * t3 + 2.0 * t2 + 0.5 * t;
            _CATMULL_LUT[base + 3] =  0.5 * t3 - 0.5 * t2;
        }
    })();

    function warpPerspectiveBuffer(srcData, srcW, srcH, corners, outW, outH, useBicubic = true) {
        const dstData = new Uint8ClampedArray(outW * outH * 4);
        const H = computeHomographyDstToSrc(outW, outH, corners);

        if (!H) {
            for (let y = 0; y < outH; y++) {
                const sy = Math.min(srcH - 1, Math.floor((y / outH) * srcH));
                for (let x = 0; x < outW; x++) {
                    const sx = Math.min(srcW - 1, Math.floor((x / outW) * srcW));
                    const si = (sy * srcW + sx) * 4;
                    const di = (y * outW + x) * 4;
                    dstData[di] = srcData[si];
                    dstData[di + 1] = srcData[si + 1];
                    dstData[di + 2] = srcData[si + 2];
                    dstData[di + 3] = 255;
                }
            }
            return { width: outW, height: outH, data: dstData };
        }

        const [h0, h1, h2, h3, h4, h5, h6, h7] = H;
        const srcW4 = srcW * 4;
        const maxBicubicX = srcW - 2;
        const maxBicubicY = srcH - 2;
        const maxBilinearX = srcW - 1;
        const maxBilinearY = srcH - 1;
        const lut = _CATMULL_LUT;
        const isAffine = Math.abs(h6) < 1e-11;

        for (let y = 0; y < outH; y++) {
            let numX = h1 * y + h2;
            let numY = h4 * y + h5;
            let den  = h7 * y + 1;
            const invDenAffine = isAffine ? (1 / den) : 0;
            let dstIdx = y * outW * 4;

            for (let x = 0; x < outW; x++, dstIdx += 4, numX += h0, numY += h3, den += h6) {
                const invD = isAffine ? invDenAffine : (1 / den);
                const sx = numX * invD;
                const sy = numY * invD;

                if (useBicubic && sx >= 1 && sy >= 1 && sx < maxBicubicX && sy < maxBicubicY) {
                    const x0 = sx | 0;
                    const y0 = sy | 0;
                    const lx = (((sx - x0) * _CATMULL_SUBDIV + 0.5) | 0) * 4;
                    const ly = (((sy - y0) * _CATMULL_SUBDIV + 0.5) | 0) * 4;

                    const wx0 = lut[lx], wx1 = lut[lx + 1], wx2 = lut[lx + 2], wx3 = lut[lx + 3];
                    const wy0 = lut[ly], wy1 = lut[ly + 1], wy2 = lut[ly + 2], wy3 = lut[ly + 3];

                    let rowPtr = ((y0 - 1) * srcW + (x0 - 1)) * 4;

                    // Unrolled Row 0 (m = -1)
                    let rRow = srcData[rowPtr] * wx0 + srcData[rowPtr + 4] * wx1 + srcData[rowPtr + 8] * wx2 + srcData[rowPtr + 12] * wx3;
                    let gRow = srcData[rowPtr + 1] * wx0 + srcData[rowPtr + 5] * wx1 + srcData[rowPtr + 9] * wx2 + srcData[rowPtr + 13] * wx3;
                    let bRow = srcData[rowPtr + 2] * wx0 + srcData[rowPtr + 6] * wx1 + srcData[rowPtr + 10] * wx2 + srcData[rowPtr + 14] * wx3;
                    let r = rRow * wy0;
                    let g = gRow * wy0;
                    let b = bRow * wy0;

                    // Unrolled Row 1 (m = 0)
                    rowPtr += srcW4;
                    rRow = srcData[rowPtr] * wx0 + srcData[rowPtr + 4] * wx1 + srcData[rowPtr + 8] * wx2 + srcData[rowPtr + 12] * wx3;
                    gRow = srcData[rowPtr + 1] * wx0 + srcData[rowPtr + 5] * wx1 + srcData[rowPtr + 9] * wx2 + srcData[rowPtr + 13] * wx3;
                    bRow = srcData[rowPtr + 2] * wx0 + srcData[rowPtr + 6] * wx1 + srcData[rowPtr + 10] * wx2 + srcData[rowPtr + 14] * wx3;
                    r += rRow * wy1;
                    g += gRow * wy1;
                    b += bRow * wy1;

                    // Unrolled Row 2 (m = 1)
                    rowPtr += srcW4;
                    rRow = srcData[rowPtr] * wx0 + srcData[rowPtr + 4] * wx1 + srcData[rowPtr + 8] * wx2 + srcData[rowPtr + 12] * wx3;
                    gRow = srcData[rowPtr + 1] * wx0 + srcData[rowPtr + 5] * wx1 + srcData[rowPtr + 9] * wx2 + srcData[rowPtr + 13] * wx3;
                    bRow = srcData[rowPtr + 2] * wx0 + srcData[rowPtr + 6] * wx1 + srcData[rowPtr + 10] * wx2 + srcData[rowPtr + 14] * wx3;
                    r += rRow * wy2;
                    g += gRow * wy2;
                    b += bRow * wy2;

                    // Unrolled Row 3 (m = 2)
                    rowPtr += srcW4;
                    rRow = srcData[rowPtr] * wx0 + srcData[rowPtr + 4] * wx1 + srcData[rowPtr + 8] * wx2 + srcData[rowPtr + 12] * wx3;
                    gRow = srcData[rowPtr + 1] * wx0 + srcData[rowPtr + 5] * wx1 + srcData[rowPtr + 9] * wx2 + srcData[rowPtr + 13] * wx3;
                    bRow = srcData[rowPtr + 2] * wx0 + srcData[rowPtr + 6] * wx1 + srcData[rowPtr + 10] * wx2 + srcData[rowPtr + 14] * wx3;
                    r += rRow * wy3;
                    g += gRow * wy3;
                    b += bRow * wy3;

                    dstData[dstIdx]     = r;
                    dstData[dstIdx + 1] = g;
                    dstData[dstIdx + 2] = b;
                    dstData[dstIdx + 3] = 255;
                    continue;
                }

                // Bilinear boundary / fast preview path
                if (sx < 0 || sy < 0 || sx >= maxBilinearX || sy >= maxBilinearY) {
                    const cx = sx <= 0 ? 0 : (sx >= maxBilinearX ? maxBilinearX : ((sx + 0.5) | 0));
                    const cy = sy <= 0 ? 0 : (sy >= maxBilinearY ? maxBilinearY : ((sy + 0.5) | 0));
                    const si = (cy * srcW + cx) * 4;
                    dstData[dstIdx]     = srcData[si];
                    dstData[dstIdx + 1] = srcData[si + 1];
                    dstData[dstIdx + 2] = srcData[si + 2];
                    dstData[dstIdx + 3] = 255;
                    continue;
                }

                const x0 = sx | 0;
                const y0 = sy | 0;
                const dx = sx - x0;
                const dy = sy - y0;
                const w00 = (1 - dx) * (1 - dy);
                const w10 = dx * (1 - dy);
                const w01 = (1 - dx) * dy;
                const w11 = dx * dy;

                const i00 = (y0 * srcW + x0) * 4;
                const i10 = i00 + 4;
                const i01 = i00 + srcW4;
                const i11 = i01 + 4;

                dstData[dstIdx]     = srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
                dstData[dstIdx + 1] = srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11;
                dstData[dstIdx + 2] = srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11;
                dstData[dstIdx + 3] = 255;
            }
        }

        return { width: outW, height: outH, data: dstData };
    }

    /* =========================================================================
       6. SUB-DEGREE (0.05°) CONTENT BASELINE DESKEW ENGINE
       ========================================================================= */

    function detectTextDeskewAngleFromPixels(srcData, srcW, srcH, maxAbsDeg = 8.0) {
        const w = 300;
        const h = Math.max(100, Math.round((srcH / Math.max(1, srcW)) * w));
        const { data, sw, sh } = downsampleRgba(srcData, srcW, srcH, Math.max(w, h));

        // Sample ONLY inner 82% content region so outer frame edge doesn't override crooked text lines
        const xMin = Math.max(2, Math.floor(sw * 0.09));
        const xMax = Math.min(sw - 3, Math.floor(sw * 0.91));
        const yMin = Math.max(2, Math.floor(sh * 0.09));
        const yMax = Math.min(sh - 3, Math.floor(sh * 0.91));

        const edges = [];
        for (let y = yMin; y <= yMax; y++) {
            for (let x = xMin; x <= xMax; x++) {
                const idxUp = ((y - 1) * sw + x) * 4;
                const idxDn = ((y + 1) * sw + x) * 4;
                const idxLf = (y * sw + (x - 1)) * 4;
                const idxRt = (y * sw + (x + 1)) * 4;

                const lumUp = 0.299 * data[idxUp] + 0.587 * data[idxUp + 1] + 0.114 * data[idxUp + 2];
                const lumDn = 0.299 * data[idxDn] + 0.587 * data[idxDn + 1] + 0.114 * data[idxDn + 2];
                const lumLf = 0.299 * data[idxLf] + 0.587 * data[idxLf + 1] + 0.114 * data[idxLf + 2];
                const lumRt = 0.299 * data[idxRt] + 0.587 * data[idxRt + 1] + 0.114 * data[idxRt + 2];

                const gy = Math.abs(lumDn - lumUp);
                const gx = Math.abs(lumRt - lumLf);
                // Emphasize horizontal text baselines (gy dominant over gx)
                if (gy > 24 && gy > gx * 0.75) {
                    edges.push(x - sw * 0.5, y - sh * 0.5, gy);
                }
            }
        }

        if (edges.length < 180) return 0;

        const binsLen = sh + 48;
        const offset = binsLen >> 1;
        const bins = new Float32Array(binsLen);

        const scoreAngle = (deg) => {
            // Note: To straighten lines tilted by +alpha, we rotate image by -alpha
            // A point rotated by deg has new y' = x*sin(deg) + y*cos(deg)
            const rad = (deg * Math.PI) / 180;
            const sinA = Math.sin(rad);
            const cosA = Math.cos(rad);
            bins.fill(0);

            for (let i = 0; i < edges.length; i += 3) {
                const ry = Math.round(edges[i] * sinA + edges[i + 1] * cosA) + offset;
                if (ry >= 0 && ry < binsLen) {
                    bins[ry] += edges[i + 2];
                }
            }

            let energy = 0;
            for (let b = 1; b < binsLen; b++) {
                const diff = bins[b] - bins[b - 1];
                energy += bins[b] * bins[b] + 0.35 * diff * diff;
            }
            return energy;
        };

        const zeroScore = scoreAngle(0);
        let bestAngle = 0;
        let bestScore = zeroScore;

        for (let a = -maxAbsDeg; a <= maxAbsDeg; a += 0.4) {
            const s = scoreAngle(a);
            if (s > bestScore) {
                bestScore = s;
                bestAngle = a;
            }
        }

        const fineStart = Math.max(-maxAbsDeg, bestAngle - 0.5);
        const fineEnd   = Math.min(maxAbsDeg, bestAngle + 0.5);
        for (let a = fineStart; a <= fineEnd; a += 0.05) {
            const s = scoreAngle(a);
            if (s > bestScore) {
                bestScore = s;
                bestAngle = a;
            }
        }

        // Only rotate if peak alignment energy is meaningfully sharper than 0° (prevents false tilt on photos)
        if (bestScore < zeroScore * 1.035 || Math.abs(bestAngle) < 0.15) return 0;
        return Math.round(bestAngle * 20) / 20;
    }

    /* =========================================================================
       7. 2D LOCAL ILLUMINATION FLATTENING & DOCUMENT ENHANCEMENT
       ========================================================================= */

    // Estimates smooth 2D paper background illumination surface (ignores dark text/stamps via block max-percentile + separable box blur)
    function estimate2DIlluminationGrid(rgba, w, h) {
        const block = Math.max(8, Math.round(Math.min(w, h) / 48));
        const gw = Math.max(4, Math.ceil(w / block));
        const gh = Math.max(4, Math.ceil(h / block));
        const grid = new Float32Array(gw * gh);

        // Step 1: 84th-percentile luminance in each block (Uint32Array prevents uint8 overflow on large uniform blocks)
        const samples = new Uint32Array(256);
        for (let gy = 0; gy < gh; gy++) {
            const y0 = gy * block;
            const y1 = Math.min(h, y0 + block);
            for (let gx = 0; gx < gw; gx++) {
                const x0 = gx * block;
                const x1 = Math.min(w, x0 + block);

                samples.fill(0);
                let count = 0;
                const step = Math.max(1, Math.floor(block / 8));
                for (let y = y0; y < y1; y += step) {
                    for (let x = x0; x < x1; x += step) {
                        const i = (y * w + x) * 4;
                        const lum = (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) | 0;
                        samples[lum]++;
                        count++;
                    }
                }

                const target = count * 0.84;
                let acc = 0;
                let p84 = 225;
                for (let l = 0; l < 256; l++) {
                    acc += samples[l];
                    if (acc >= target) {
                        p84 = l;
                        break;
                    }
                }
                grid[gy * gw + gx] = Math.max(42, p84);
            }
        }

        // Step 2: 3x3 Morphological Dilation on grid so large dark photos/stamps don't create bright halos
        const dilated = new Float32Array(gw * gh);
        for (let gy = 0; gy < gh; gy++) {
            for (let gx = 0; gx < gw; gx++) {
                let maxV = 0;
                for (let dy = -1; dy <= 1; dy++) {
                    const ny = Math.min(gh - 1, Math.max(0, gy + dy));
                    for (let dx = -1; dx <= 1; dx++) {
                        const nx = Math.min(gw - 1, Math.max(0, gx + dx));
                        const v = grid[ny * gw + nx];
                        if (v > maxV) maxV = v;
                    }
                }
                dilated[gy * gw + gx] = maxV;
            }
        }

        // Step 3: Two passes of fast 1D separable 5x5 smooth box filter for seamless shadow gradient field
        let src = dilated;
        const horiz = new Float32Array(gw * gh);
        for (let pass = 0; pass < 2; pass++) {
            for (let gy = 0; gy < gh; gy++) {
                const row = gy * gw;
                for (let gx = 0; gx < gw; gx++) {
                    const x0 = gx > 1 ? gx - 2 : 0;
                    const x1 = gx > 0 ? gx - 1 : 0;
                    const x3 = gx + 1 < gw ? gx + 1 : gw - 1;
                    const x4 = gx + 2 < gw ? gx + 2 : gw - 1;
                    horiz[row + gx] = (src[row + x0] + src[row + x1] + src[row + gx] + src[row + x3] + src[row + x4]) * 0.2;
                }
            }
            const dst = new Float32Array(gw * gh);
            for (let gy = 0; gy < gh; gy++) {
                const y0 = (gy > 1 ? gy - 2 : 0) * gw;
                const y1 = (gy > 0 ? gy - 1 : 0) * gw;
                const y2 = gy * gw;
                const y3 = (gy + 1 < gh ? gy + 1 : gh - 1) * gw;
                const y4 = (gy + 2 < gh ? gy + 2 : gh - 1) * gw;
                for (let gx = 0; gx < gw; gx++) {
                    dst[y2 + gx] = (horiz[y0 + gx] + horiz[y1 + gx] + horiz[y2 + gx] + horiz[y3 + gx] + horiz[y4 + gx]) * 0.2;
                }
            }
            src = dst;
        }

        return { grid: src, gw, gh, block };
    }

    function applyLightUnsharpMask(rgba, w, h, amount = 0.32, threshold = 3.5, maxDelta = 26) {
        if (amount <= 0 || w < 8 || h < 8) return;
        const lum = new Float32Array(w * h);
        for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
            lum[p] = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
        }

        for (let y = 1; y < h - 1; y++) {
            const row = y * w;
            for (let x = 1; x < w - 1; x++) {
                const p = row + x;
                // 3x3 9-tap isotropic Gaussian kernel for smooth, jaggy-free stroke sharpening
                const blur = (
                    lum[p - w - 1] + 2 * lum[p - w] + lum[p - w + 1] +
                    2 * lum[p - 1] + 4 * lum[p]     + 2 * lum[p + 1] +
                    lum[p + w - 1] + 2 * lum[p + w] + lum[p + w + 1]
                ) * 0.0625;
                const diff = lum[p] - blur;
                if (Math.abs(diff) > threshold) {
                    let delta = diff * amount;
                    // Anti-halo asymmetric clamp: sharpen dark ink deeply without creating bright glare rings on paper
                    const posCap = lum[p] > 212 ? Math.min(9, maxDelta * 0.4) : maxDelta;
                    if (delta > posCap) delta = posCap;
                    else if (delta < -maxDelta) delta = -maxDelta;

                    const idx = p * 4;
                    rgba[idx]     = Math.max(0, Math.min(255, rgba[idx] + delta));
                    rgba[idx + 1] = Math.max(0, Math.min(255, rgba[idx + 1] + delta));
                    rgba[idx + 2] = Math.max(0, Math.min(255, rgba[idx + 2] + delta));
                }
            }
        }
    }

    /**
     * Flattens 2D uneven shadows, auto-balances dark/overexposed exposure for optimal readability,
     * preserves red stamps / blue signatures / portraits / SIM chips, and sharpens text strokes.
     * Supports modes:
     *  - 'clear_natural' (DEFAULT v5.3: 2-way auto exposure readability normalizer, zero glare, crisp deep ink)
     *  - 'print_crisp' (NEW v5.3: Chuẩn In sắc nét — pure #FFFFFF zero-toner background + anti-fade dark stroke boost + vivid seals)
     *  - 'white_bg' (alias 'magic_flat_white')
     *  - 'auto_bright' ('office_color')
     *  - 'bw_clean' ('bw_sharp')
     *  - 'grayscale' ('grayscale_laser')
     *  - 'original'
     */
    function flattenAndEnhanceBuffer(srcData, w, h, options = {}) {
        const rawMode = options.bgMode || 'clear_natural';
        const brightness = Number(options.brightness) || 0;
        const contrast = Number(options.contrast) || 0;

        const out = new Uint8ClampedArray(srcData);
        if (rawMode === 'original' && brightness === 0 && contrast === 0) {
            return { width: w, height: h, data: out };
        }

        const isClearNatural = (rawMode === 'clear_natural' || rawMode === 'natural_sharp');
        const isPrintCrisp = (rawMode === 'print_crisp' || rawMode === 'print_optimal');
        const isMagicWhite = (rawMode === 'white_bg' || rawMode === 'magic_flat_white');
        const isOfficeColor = (rawMode === 'auto_bright' || rawMode === 'office_color');
        const isBwSharp = (rawMode === 'bw_clean' || rawMode === 'bw_sharp');
        const isGrayLaser = (rawMode === 'grayscale' || rawMode === 'grayscale_laser');
        const isCardSurface = options.surfaceHint === 'card';

        const { grid, gw, gh, block } = estimate2DIlluminationGrid(out, w, h);

        // Fast foreground ink black-point probe (recovers washed-out / hazy / overexposed gray text without affecting crisp scans)
        let fgDehazePull = 0;
        if (isClearNatural || isPrintCrisp) {
            const fgHist = new Uint32Array(256);
            let fgCount = 0;
            const totalPx = w * h;
            const pxStep = Math.max(1, (totalPx / 6500) | 0);
            for (let p = 0; p < totalPx; p += pxStep) {
                const py = (p / w) | 0;
                const px = p - py * w;
                const gx = Math.min(gw - 1, (px / block) | 0);
                const gy = Math.min(gh - 1, (py / block) | 0);
                const cellBg = grid[gy * gw + gx];
                const idx = p * 4;
                const lum = (0.299 * out[idx] + 0.587 * out[idx + 1] + 0.114 * out[idx + 2]) | 0;
                if (lum < cellBg * 0.86) {
                    fgHist[lum]++;
                    fgCount++;
                }
            }
            if (fgCount >= 14) {
                const targetFg = fgCount * 0.15;
                let accFg = 0;
                let fgBlackPt = 40;
                for (let l = 0; l < 256; l++) {
                    accFg += fgHist[l];
                    if (accFg >= targetFg) {
                        fgBlackPt = l;
                        break;
                    }
                }
                const thresh = isPrintCrisp ? 64 : 76;
                if (fgBlackPt > thresh) {
                    fgDehazePull = Math.min(142, (fgBlackPt - (thresh - 8)) * 0.82);
                }
            }
        }

        let manualContrast = contrast;
        let manualBright = brightness;
        if (isMagicWhite) manualContrast += 11;
        else if (isOfficeColor) manualContrast += 7;
        else if (isBwSharp) manualContrast += 26;
        else if (isGrayLaser) manualContrast += 14;
        // Note: isClearNatural & isPrintCrisp control local curve directly so paper never blows out or muddies

        const cClamped = Math.max(-85, Math.min(95, manualContrast));
        const cFactor = (259 * (cClamped * 2.1 + 255)) / (255 * (259 - cClamped * 2.1));
        const bOffset = manualBright * 2.0;

        for (let y = 0; y < h; y++) {
            const fy = Math.max(0, Math.min(gh - 1.001, (y + 0.5) / block - 0.5));
            const gy0 = fy | 0;
            const gy1 = Math.min(gh - 1, gy0 + 1);
            const ty = fy - gy0;

            for (let x = 0; x < w; x++) {
                const fx = Math.max(0, Math.min(gw - 1.001, (x + 0.5) / block - 0.5));
                const gx0 = fx | 0;
                const gx1 = Math.min(gw - 1, gx0 + 1);
                const tx = fx - gx0;

                // Bilinear local paper illumination Bg(x,y)
                const b00 = grid[gy0 * gw + gx0];
                const b10 = grid[gy0 * gw + gx1];
                const b01 = grid[gy1 * gw + gx0];
                const b11 = grid[gy1 * gw + gx1];
                const localBg =
                    (b00 * (1 - tx) + b10 * tx) * (1 - ty) +
                    (b01 * (1 - tx) + b11 * tx) * ty;

                const i = (y * w + x) * 4;
                let r = out[i], g = out[i + 1], b = out[i + 2];

                if (isClearNatural) {
                    const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
                    const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
                    const sat = maxC - minC;
                    let lum = 0.299 * r + 0.587 * g + 0.114 * b;

                    // Dehaze washed-out / overexposed gray foreground text before gain curve
                    if (fgDehazePull > 0 && lum < localBg * 0.91 && sat < 32) {
                        const pull = fgDehazePull * (1 - Math.min(1, sat / 32)) * Math.min(1, (localBg * 0.91 - lum) / Math.max(12, localBg * 0.18));
                        const dehazeScale = localBg / Math.max(36, localBg - pull);
                        r = Math.max(0, (r - pull) * dehazeScale);
                        g = Math.max(0, (g - pull) * dehazeScale);
                        b = Math.max(0, (b - pull) * dehazeScale);
                        lum = 0.299 * r + 0.587 * g + 0.114 * b;
                    }

                    if (isCardSurface) {
                        // Two-way balanced natural tone for plastic ID / CCCD cards (~226..234, lifts dark cards & tames glare)
                        const safeBg = Math.max(58, localBg);
                        const cardMaxGain = safeBg < 118 ? (1.15 + Math.min(1.55, ((118 - safeBg) / 60) * 1.55)) : 1.15;
                        const cardMinGain = safeBg > 238 ? 0.93 : 0.99;
                        const paperGain = Math.min(cardMaxGain, Math.max(cardMinGain, Math.pow(230 / safeBg, safeBg < 118 ? 0.82 : 0.48)));
                        const inkRatio = lum / safeBg;
                        const inkFloor = 0.86;
                        const t = Math.max(0, Math.min(1, (inkRatio - 0.34) / 0.56));
                        const s = t * t * (3 - 2 * t);
                        let effGain = inkFloor + (paperGain - inkFloor) * s;

                        if (sat > 14) {
                            const chromaW = Math.min(1, (sat - 14) / 34);
                            const colorGain = 0.99 + (paperGain - 0.99) * 0.48;
                            effGain = effGain + (colorGain - effGain) * chromaW;
                        }
                        r *= effGain;
                        g *= effGain;
                        b *= effGain;

                        const rollKnee = 236;
                        if (r > rollKnee) r = rollKnee + (r - rollKnee) * 0.38;
                        if (g > rollKnee) g = rollKnee + (g - rollKnee) * 0.38;
                        if (b > rollKnee) b = rollKnee + (b - rollKnee) * 0.38;
                    } else {
                        // Studio HD A4 Document Mode + Two-Way Auto Exposure Normalizer:
                        // - Normal indoor (145..238): exact verified natural studio curve (~237..242)
                        // - Dark/underexposed (< 145): dynamic gain lift up to 3.7x so dark photos become bright & crisp
                        // - Overexposed glare (> 238): gentle < 1.0 tone-down to ~237 comfortable anti-glare paper
                        const safeBg = Math.max(46, localBg);
                        let paperGain;
                        if (safeBg < 145) {
                            const darkCap = 1.62 + Math.min(2.25, ((145 - safeBg) / 95) * 2.25);
                            paperGain = Math.min(darkCap, Math.max(1.0, Math.pow(238 / safeBg, 0.94)));
                        } else if (safeBg > 238) {
                            paperGain = Math.max(0.92, Math.pow(237 / safeBg, 0.95));
                        } else {
                            paperGain = Math.min(1.62, Math.max(1.0, Math.pow(242 / safeBg, 0.92)));
                        }
                        const inkRatio = lum / safeBg;

                        // Deepen dark text & fine math/Vietnamese diacritic strokes while lifting shadowed paper uniformly
                        const inkFloor = 0.74;
                        const t = Math.max(0, Math.min(1, (inkRatio - 0.38) / 0.48));
                        const s = t * t * (3 - 2 * t);
                        let effGain = inkFloor + (paperGain - inkFloor) * s;

                        if (sat > 20) {
                            const chromaW = Math.min(1, (sat - 20) / 34);
                            const colorGain = 0.98 + (paperGain - 0.98) * 0.72;
                            effGain = effGain + (colorGain - effGain) * chromaW;
                        }

                        r *= effGain;
                        g *= effGain;
                        b *= effGain;

                        // Neutralize indoor warm/gray color cast & faint reverse-side bleed-through on clean paper regions
                        if (inkRatio > 0.87 && sat < 18) {
                            const pLum = 0.299 * r + 0.587 * g + 0.114 * b;
                            const castClean = (1 - sat / 18) * Math.min(1, (inkRatio - 0.87) / 0.08) * 0.62;
                            r = r + (pLum - r) * castClean;
                            g = g + (pLum - g) * castClean;
                            b = b + (pLum - b) * castClean;

                            if (inkRatio > 0.90) {
                                const targetPaper = Math.min(241, safeBg * paperGain);
                                const bleedClean = Math.min(1, (inkRatio - 0.90) / 0.08) * (1 - sat / 18) * 0.55;
                                r = r + (targetPaper - r) * bleedClean;
                                g = g + (targetPaper - g) * bleedClean;
                                b = b + (targetPaper - b) * bleedClean;
                            }
                        } else if (sat >= 22) {
                            // Keep blue ballpoint signatures & red seals crisp and vivid
                            const cLum = 0.299 * r + 0.587 * g + 0.114 * b;
                            r = cLum + (r - cLum) * 1.08;
                            g = cLum + (g - cLum) * 1.08;
                            b = cLum + (b - cLum) * 1.08;
                        }

                        // Anti-glare highlight roll-off so paper stays natural crisp studio white (<= 244) without blowing out fine strokes
                        const rollKnee = 236;
                        if (r > rollKnee) r = rollKnee + (r - rollKnee) * 0.40;
                        if (g > rollKnee) g = rollKnee + (g - rollKnee) * 0.40;
                        if (b > rollKnee) b = rollKnee + (b - rollKnee) * 0.40;
                    }
                } else if (isPrintCrisp) {
                    // Dedicated Printer Clarity Mode ("Chuẩn In sắc nét"):
                    // 1. Pure #FFFFFF paper background (0% gray toner dither / never prints dark or muddy)
                    // 2. Anti-fade stroke reinforcement (faded gray text & fine 1px diacritics deepen cleanly so prints are never blurry/faint)
                    // 3. Rich color stamp & blue ballpoint signature preservation
                    const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
                    const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
                    const sat = maxC - minC;
                    const safeBg = Math.max(46, localBg);
                    let lum = 0.299 * r + 0.587 * g + 0.114 * b;

                    if (fgDehazePull > 0 && lum < safeBg * 0.90 && sat < 30) {
                        const pull = fgDehazePull * (1 - Math.min(1, sat / 30)) * Math.min(1, (safeBg * 0.90 - lum) / Math.max(12, safeBg * 0.18));
                        const dehazeScale = safeBg / Math.max(34, safeBg - pull);
                        r = Math.max(0, (r - pull) * dehazeScale);
                        g = Math.max(0, (g - pull) * dehazeScale);
                        b = Math.max(0, (b - pull) * dehazeScale);
                        lum = 0.299 * r + 0.587 * g + 0.114 * b;
                    }

                    const inkRatio = lum / safeBg;

                    if (sat >= 24 && inkRatio < 0.92) {
                        // Colored stamp or blue signature: lift illumination while keeping strong ink density & vivid chroma
                        const colorNorm = Math.min(3.2, 236 / safeBg);
                        r *= colorNorm;
                        g *= colorNorm;
                        b *= colorNorm;
                        const cLum = 0.299 * r + 0.587 * g + 0.114 * b;
                        const darkAnchor = cLum > 165 ? 0.90 : 0.86;
                        const targetLum = cLum * darkAnchor;
                        r = targetLum + (r - cLum) * 1.22;
                        g = targetLum + (g - cLum) * 1.22;
                        b = targetLum + (b - cLum) * 1.22;
                    } else if (inkRatio >= 0.88 && sat < 22) {
                        // Pure #FFFFFF zero-toner background
                        r = 255;
                        g = 255;
                        b = 255;
                    } else if (inkRatio >= 0.82 && sat < 24) {
                        // Smooth anti-aliased edge transition into pure #FFFFFF paper
                        const t = (inkRatio - 0.82) / 0.06;
                        const gray = 188 + t * t * (255 - 188);
                        const wNeutral = 1 - sat / 24;
                        const baseGain = 255 / safeBg;
                        r = (r * baseGain) * (1 - wNeutral) + gray * wNeutral;
                        g = (g * baseGain) * (1 - wNeutral) + gray * wNeutral;
                        b = (b * baseGain) * (1 - wNeutral) + gray * wNeutral;
                    } else {
                        // Foreground text, fine Vietnamese diacritics, math formulas & table lines -> high-density anti-fade ink
                        let targetGray;
                        if (inkRatio <= 0.54) {
                            targetGray = Math.max(0, (inkRatio / 0.54) * 38);
                        } else {
                            const t = (inkRatio - 0.54) / 0.28; // 0..1 across 0.54..0.82
                            targetGray = 38 + Math.pow(t, 1.75) * 150;
                        }
                        if (sat <= 12) {
                            r = g = b = targetGray;
                        } else {
                            const wChroma = Math.min(1, (sat - 12) / 14);
                            const normGain = Math.min(3.2, 240 / safeBg) * 0.82;
                            r = targetGray * (1 - wChroma) + (r * normGain) * wChroma;
                            g = targetGray * (1 - wChroma) + (g * normGain) * wChroma;
                            b = targetGray * (1 - wChroma) + (b * normGain) * wChroma;
                        }
                    }
                } else if (isMagicWhite) {
                    const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
                    const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
                    const sat = maxC - minC;

                    // Divide out uneven 2D shadow field!
                    const gain = 255 / Math.max(64, localBg);
                    r *= gain;
                    g *= gain;
                    b *= gain;

                    const normLum = 0.299 * r + 0.587 * g + 0.114 * b;
                    // Smoothly push neutral paper background (low saturation, high normalized luminance) to pure #FFFFFF
                    // while protecting colored stamps (sat >= 36) and dark ink strokes
                    if (normLum > 188 && sat < 44) {
                        const t = Math.min(1, (normLum - 188) / 62);
                        const satWeight = 1 - Math.min(1, sat / 44);
                        const push = t * t * satWeight;
                        r = r + (255 - r) * push;
                        g = g + (255 - g) * push;
                        b = b + (255 - b) * push;
                    }
                } else if (isOfficeColor) {
                    // Gentle 70% local shadow lift preserving natural paper warmth & photos
                    const gain = Math.pow(250 / Math.max(72, localBg), 0.78);
                    r *= gain;
                    g *= gain;
                    b *= gain;
                } else if (isBwSharp || isGrayLaser) {
                    const gain = 255 / Math.max(60, localBg);
                    r *= gain;
                    g *= gain;
                    b *= gain;
                }

                // Apply fine contrast & brightness
                if (manualContrast !== 0 || manualBright !== 0) {
                    r = cFactor * (r - 128) + 128 + bOffset;
                    g = cFactor * (g - 128) + 128 + bOffset;
                    b = cFactor * (b - 128) + 128 + bOffset;
                }

                if (isBwSharp) {
                    // Anti-aliased adaptive document thresholding (smooth transition 150..215 -> crisp print without jagged edges)
                    let gray = 0.299 * r + 0.587 * g + 0.114 * b;
                    if (gray >= 210) gray = 255;
                    else if (gray <= 125) gray = Math.max(0, (gray - 55) * 0.45);
                    else {
                        const t = (gray - 125) / (210 - 125);
                        gray = 31 + t * t * (255 - 31);
                    }
                    r = g = b = gray;
                } else if (isGrayLaser) {
                    let gray = 0.299 * r + 0.587 * g + 0.114 * b;
                    if (gray > 236) gray = 255;
                    r = g = b = gray;
                }

                out[i]     = r < 0 ? 0 : (r > 255 ? 255 : r);
                out[i + 1] = g < 0 ? 0 : (g > 255 ? 255 : g);
                out[i + 2] = b < 0 ? 0 : (b > 255 ? 255 : b);
                out[i + 3] = 255;
            }
        }

        if (isClearNatural) {
            if (isCardSurface) {
                applyLightUnsharpMask(out, w, h, 0.52, 2.3, 24);
            } else {
                applyLightUnsharpMask(out, w, h, 0.64, 2.2, 26);
            }
        } else if (isPrintCrisp) {
            applyLightUnsharpMask(out, w, h, 0.78, 2.0, 30);
        } else if (isMagicWhite || isOfficeColor || isGrayLaser) {
            applyLightUnsharpMask(out, w, h, 0.30, 3.5, 24);
        }

        return { width: w, height: h, data: out };
    }

    /* =========================================================================
       8. SMART CCCD FRONT VS BACK CLASSIFIER (PORTRAIT/QR VS SIM CHIP/STAMP)
       ========================================================================= */

    function rotateRgbaBuffer(src, w, h, deg) {
        if (deg === 180) {
            const dst = new Uint8ClampedArray(w * h * 4);
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const si = (y * w + x) * 4;
                    const di = ((h - 1 - y) * w + (w - 1 - x)) * 4;
                    dst[di] = src[si]; dst[di + 1] = src[si + 1]; dst[di + 2] = src[si + 2]; dst[di + 3] = 255;
                }
            }
            return { data: dst, sw: w, sh: h };
        }
        if (deg === 90) {
            // 90 deg CW: newW = h, newH = w
            const newW = h, newH = w;
            const dst = new Uint8ClampedArray(newW * newH * 4);
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const si = (y * w + x) * 4;
                    const di = (x * newW + (h - 1 - y)) * 4;
                    dst[di] = src[si]; dst[di + 1] = src[si + 1]; dst[di + 2] = src[si + 2]; dst[di + 3] = 255;
                }
            }
            return { data: dst, sw: newW, sh: newH };
        }
        if (deg === 270) {
            // 90 deg CCW: newW = h, newH = w
            const newW = h, newH = w;
            const dst = new Uint8ClampedArray(newW * newH * 4);
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const si = (y * w + x) * 4;
                    const di = ((w - 1 - x) * newW + y) * 4;
                    dst[di] = src[si]; dst[di + 1] = src[si + 1]; dst[di + 2] = src[si + 2]; dst[di + 3] = 255;
                }
            }
            return { data: dst, sw: newW, sh: newH };
        }
        return { data: src, sw: w, sh: h };
    }

    function evaluateLandscapeCccdLandmarks(data, sw, sh) {
        const totalPx = sw * sh;
        const lumArr = new Float32Array(totalPx);
        const satArr = new Uint8Array(totalPx);
        let globalLumSum = 0;

        for (let p = 0, i = 0; p < totalPx; p++, i += 4) {
            const r = data[i], g = data[i + 1], b = data[i + 2];
            const l = 0.299 * r + 0.587 * g + 0.114 * b;
            lumArr[p] = l;
            globalLumSum += l;
            const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
            const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
            satArr[p] = maxC - minC;
        }
        const cardBgLum = Math.max(120, globalLumSum / Math.max(1, totalPx));

        // 1. FRONT FEATURE A: Left Portrait Photo (x: 0.05..0.34, y: 0.30..0.88)
        // Supports dark shirts, light/white shirts, blue/solid ID backdrops, and portrait face+hair structure
        const px0 = Math.floor(sw * 0.05), px1 = Math.floor(sw * 0.34);
        const py0 = Math.floor(sh * 0.30), py1 = Math.floor(sh * 0.88);
        const pyMid = Math.floor(sh * 0.56);
        const pyFaceBot = Math.floor(sh * 0.78);
        let skinUpper = 0, skinLower = 0, skinFaceCore = 0, hairDarkPx = 0, torsoContrastPx = 0, blueBackdropPx = 0;
        const portraitZonePx = Math.max(1, (px1 - px0) * (py1 - py0));

        for (let y = py0; y < py1; y++) {
            for (let x = px0; x < px1; x++) {
                const p = y * sw + x;
                const i = p * 4;
                const r = data[i], g = data[i + 1], b = data[i + 2];
                const l = lumArr[p];
                // Distinguish human skin (peach/pink/tan: R > G, warm R-B) from yellow-gold brass SIM chip (G-B >> R-G)
                const rg = r - g;
                const gb = g - b;
                const isSkin = (
                    r >= 84 && g >= 45 && b >= 28 &&
                    rg >= 9 && rg <= 84 && r > b + 15 &&
                    !(gb > rg * 1.28 && r > 130 && b < 118)
                );
                if (isSkin) {
                    if (y < pyMid) skinUpper++;
                    else skinLower++;
                    if (y >= Math.floor(sh * 0.34) && y <= pyFaceBot && x >= Math.floor(sw * 0.08) && x <= Math.floor(sw * 0.31)) {
                        skinFaceCore++;
                    }
                }
                // Official blue/cyan ID portrait backdrop inside portrait rectangle
                if (b >= 96 && (b - r) >= 18 && (b - g) >= 5 && satArr[p] >= 22) {
                    blueBackdropPx++;
                }
                if (y < Math.floor(sh * 0.50) && x > Math.floor(sw * 0.09) && x < Math.floor(sw * 0.30) && l < cardBgLum * 0.54) {
                    hairDarkPx++;
                }
                if (y >= Math.floor(sh * 0.64) && (l < cardBgLum * 0.75 || l > Math.min(248, cardBgLum + 16))) {
                    torsoContrastPx++;
                }
            }
        }
        const skinRatio = (skinUpper + skinLower) / portraitZonePx;
        const faceCoreRatio = skinFaceCore / portraitZonePx;
        const blueBgRatio = blueBackdropPx / portraitZonePx;
        const hairRatio = hairDarkPx / portraitZonePx;
        const lowerPresence = (skinLower + torsoContrastPx * 0.55 + blueBackdropPx * 0.35) / Math.max(1, (px1 - px0) * (py1 - pyMid));
        const bwPortraitStructure = (hairRatio > 0.042 && torsoContrastPx > portraitZonePx * 0.075);
        const whiteShirtPortrait = (faceCoreRatio >= 0.048 && (hairRatio >= 0.018 || blueBgRatio >= 0.045 || skinLower >= portraitZonePx * 0.014));
        let portraitScore = 0;
        if (skinRatio >= 0.065 && lowerPresence >= 0.075) {
            portraitScore = Math.min(50, skinRatio * 190 + lowerPresence * 44);
        } else if (whiteShirtPortrait) {
            portraitScore = Math.min(46, 20 + faceCoreRatio * 210 + blueBgRatio * 85 + hairRatio * 90);
        }
        if (bwPortraitStructure && lowerPresence >= 0.10) {
            portraitScore = Math.min(52, portraitScore + 16);
        }
        const hasPortrait = portraitScore >= 18;

        // 2. FRONT FEATURE B: Top-Right 2D QR Code Matrix (x: 0.69..0.96, y: 0.04..0.45)
        const qx0 = Math.floor(sw * 0.69), qx1 = Math.min(sw - 2, Math.floor(sw * 0.96));
        const qy0 = Math.floor(sh * 0.04), qy1 = Math.min(sh - 2, Math.floor(sh * 0.45));
        const qArea = Math.max(1, (qx1 - qx0) * (qy1 - qy0));
        let qLumSum = 0, qSatSum = 0;
        for (let y = qy0; y < qy1; y++) {
            for (let x = qx0; x < qx1; x++) {
                const p = y * sw + x;
                qLumSum += lumArr[p];
                qSatSum += satArr[p];
            }
        }
        const qMean = qLumSum / qArea;
        const qAvgSat = qSatSum / qArea;
        const qThresh = Math.min(qMean - 12, cardBgLum * 0.79);
        let qDark = 0, qHTrans = 0, qVTrans = 0, qGxEdges = 0, qGyEdges = 0;
        let qrMinX = qx1, qrMaxX = qx0, qrMinY = qy1, qrMaxY = qy0;
        for (let y = qy0; y < qy1; y++) {
            for (let x = qx0; x < qx1; x++) {
                const p = y * sw + x;
                const d0 = lumArr[p] < qThresh;
                if (d0) {
                    qDark++;
                    if (x < qrMinX) qrMinX = x;
                    if (x > qrMaxX) qrMaxX = x;
                    if (y < qrMinY) qrMinY = y;
                    if (y > qrMaxY) qrMaxY = y;
                }
                if ((lumArr[p + 1] < qThresh) !== d0) qHTrans++;
                if ((lumArr[p + sw] < qThresh) !== d0) qVTrans++;
                if (Math.abs(lumArr[p + 1] - lumArr[p]) >= 13) qGxEdges++;
                if (Math.abs(lumArr[p + sw] - lumArr[p]) >= 13) qGyEdges++;
            }
        }
        const qrBoxW = qDark > 0 ? (qrMaxX - qrMinX + 1) : 0;
        const qrBoxH = qDark > 0 ? (qrMaxY - qrMinY + 1) : 0;
        const qrInnerArea = Math.max(64, qrBoxW * qrBoxH);
        const qrBoxAspect = qrBoxH > 0 ? (qrBoxW / qrBoxH) : 0;
        const isSquareishQr = (qrBoxW >= sw * 0.08 && qrBoxH >= sh * 0.11 && qrBoxAspect >= 0.55 && qrBoxAspect <= 1.75);
        const qrInnerDarkRatio = qDark / qrInnerArea;
        const qIso = Math.min(qHTrans, qVTrans) / Math.max(1, Math.max(qHTrans, qVTrans));
        const qrInnerTransDensity = (qHTrans + qVTrans) / (2 * qrInnerArea);
        const qGradIso = Math.min(qGxEdges, qGyEdges) / Math.max(1, Math.max(qGxEdges, qGyEdges));
        const qrInnerGradDensity = (qGxEdges + qGyEdges) / (2 * qrInnerArea);
        let qrScore = 0;
        if (isSquareishQr && qrInnerDarkRatio >= 0.14 && qrInnerDarkRatio <= 0.82 && qIso >= 0.54 && qrInnerTransDensity >= 0.095 && qAvgSat < 52) {
            qrScore = Math.min(54, 24 + qrInnerTransDensity * 145 * qIso);
        } else if (isSquareishQr && qrInnerDarkRatio >= 0.10 && qGradIso >= 0.56 && qrInnerGradDensity >= 0.14 && qAvgSat < 54) {
            qrScore = Math.min(50, 22 + qrInnerGradDensity * 95 * qGradIso);
        }
        const hasQrCode = qrScore >= 22;

        // 3. FRONT FEATURE C: Top-Left Red/Gold National Emblem (x: 0.05..0.29, y: 0.04..0.32)
        let emblemRedPx = 0;
        const ex0 = Math.floor(sw * 0.05), ex1 = Math.floor(sw * 0.29);
        const ey0 = Math.floor(sh * 0.04), ey1 = Math.floor(sh * 0.32);
        const eArea = Math.max(1, (ex1 - ex0) * (ey1 - ey0));
        for (let y = ey0; y < ey1; y++) {
            for (let x = ex0; x < ex1; x++) {
                const i = (y * sw + x) * 4;
                const r = data[i], g = data[i + 1], b = data[i + 2];
                if (r > 122 && r - g >= 22 && r - b >= 22 && r > g * 1.20) emblemRedPx++;
            }
        }
        const emblemScore = (emblemRedPx / eArea) >= 0.022 ? Math.min(18, (emblemRedPx / eArea) * 230) : 0;

        // 4. BACK FEATURE A: Copper / Brass / Gold SIM Chip Contact Pad (x: 0.06..0.35, y: 0.16..0.57)
        const cx0 = Math.floor(sw * 0.06), cx1 = Math.min(sw - 2, Math.floor(sw * 0.35));
        const cy0 = Math.floor(sh * 0.16), cy1 = Math.min(sh - 2, Math.floor(sh * 0.57));
        const cArea = Math.max(1, (cx1 - cx0) * (cy1 - cy0));
        let goldChipPx = 0, chipGrooveH = 0, chipGrooveV = 0, silverPadPx = 0;
        for (let y = cy0; y < cy1; y++) {
            for (let x = cx0; x < cx1; x++) {
                const p = y * sw + x;
                const i = p * 4;
                const r = data[i], g = data[i + 1], b = data[i + 2];
                const l = lumArr[p];
                const rg = r - g;
                const gb = g - b;
                // Copper, champagne-brass, or warm yellow-gold metallic IC contact pad
                const isGold = (
                    r >= 96 && g >= 74 && (r - b) >= 16 && gb >= 8 &&
                    rg >= -4 && rg <= 82 && (gb >= rg * 0.45 || (r >= 135 && g >= 110 && b <= 115))
                );
                if (isGold) goldChipPx++;
                else if (l >= 88 && l <= cardBgLum * 0.91 && satArr[p] <= 26) silverPadPx++;

                const gx = Math.abs(lumArr[p + 1] - l);
                const gy = Math.abs(lumArr[p + sw] - l);
                if (gx > 13 && (isGold || l < cardBgLum * 0.89)) chipGrooveV++;
                if (gy > 13 && (isGold || l < cardBgLum * 0.89)) chipGrooveH++;
            }
        }
        // On Back side, directly below the SIM chip (y: 0.58..0.70, x: 0.08..0.32) is clean card surface (not portrait face/neck)
        let belowChipSkin = 0;
        const by0 = Math.floor(sh * 0.58), by1 = Math.floor(sh * 0.70);
        const bArea = Math.max(1, (cx1 - cx0) * (by1 - by0));
        for (let y = by0; y < by1; y++) {
            for (let x = cx0; x < cx1; x++) {
                const i = (y * sw + x) * 4;
                const r = data[i], g = data[i + 1], b = data[i + 2];
                if (r > 95 && r - g >= 15 && (r - g) > (g - b) * 1.15 && r - b >= 22) belowChipSkin++;
            }
        }
        const goldRatio = goldChipPx / cArea;
        const grooveIso = Math.min(chipGrooveH, chipGrooveV) / Math.max(1, Math.max(chipGrooveH, chipGrooveV));
        const grooveDensity = (chipGrooveH + chipGrooveV) / (2 * cArea);
        let simChipScore = 0;
        if ((goldRatio >= 0.055 || (goldRatio >= 0.036 && grooveDensity >= 0.024 && grooveIso >= 0.36)) && (belowChipSkin / bArea) < 0.12) {
            simChipScore = Math.min(54, 22 + goldRatio * 155 + grooveDensity * 105);
        } else if ((silverPadPx / cArea) >= 0.13 && grooveDensity >= 0.050 && grooveIso >= 0.42 && (belowChipSkin / bArea) < 0.08 && !hasPortrait) {
            simChipScore = Math.min(38, 18 + grooveDensity * 135);
        }
        const hasSimChip = simChipScore >= 20;

        // 5. BACK FEATURE B: Official Circular Stamp — Red (including hollow thin-ring seals) OR Black (x: 0.35..0.92, y: 0.24..0.81)
        const sx0 = Math.floor(sw * 0.35), sx1 = Math.floor(sw * 0.92);
        const sy0 = Math.floor(sh * 0.24), sy1 = Math.floor(sh * 0.81);
        const sArea = Math.max(1, (sx1 - sx0) * (sy1 - sy0));
        let redStampPx = 0;
        let redMinX = sx1, redMaxX = sx0, redMinY = sy1, redMaxY = sy0;
        for (let y = sy0; y < sy1; y++) {
            for (let x = sx0; x < sx1; x++) {
                const i = (y * sw + x) * 4;
                const r = data[i], g = data[i + 1], b = data[i + 2];
                if (r >= 92 && (r - g) >= 16 && (r - b) >= 12 && (2 * r - g - b) >= 30 && r > g * 1.15) {
                    redStampPx++;
                    if (x < redMinX) redMinX = x;
                    if (x > redMaxX) redMaxX = x;
                    if (y < redMinY) redMinY = y;
                    if (y > redMaxY) redMaxY = y;
                }
            }
        }
        const redStampRatio = redStampPx / sArea;
        const redSpanW = redStampPx > 0 ? (redMaxX - redMinX + 1) : 0;
        const redSpanH = redStampPx > 0 ? (redMaxY - redMinY + 1) : 0;
        const isCoherentRedSeal = (
            redStampRatio >= 0.014 ||
            (redStampRatio >= 0.0040 && redSpanW >= sw * 0.055 && redSpanH >= sh * 0.08 && redSpanW <= sw * 0.42 && redSpanH <= sh * 0.52)
        );
        const redStampScore = isCoherentRedSeal ? Math.min(54, 24 + redStampRatio * 420) : 0;
        const hasRedStamp = redStampScore >= 22;

        // Fast 24-angle Circular Ring Detector for Black Official Stamp (photocopy / monochrome / black ink seal)
        const ANGLES = 24;
        const cosT = new Float32Array(ANGLES);
        const sinT = new Float32Array(ANGLES);
        for (let a = 0; a < ANGLES; a++) {
            const rad = (a * 2 * Math.PI) / ANGLES;
            cosT[a] = Math.cos(rad);
            sinT[a] = Math.sin(rad);
        }
        let bestCircleHits = 0;
        let bestCircleContrast = 0;
        const rMin = Math.max(12, Math.round(sh * 0.105));
        const rMax = Math.max(rMin + 4, Math.round(sh * 0.245));
        const rStep = 2;
        const cStep = 3;

        for (let cy = sy0 + rMin; cy <= sy1 - rMin; cy += cStep) {
            for (let cx = sx0 + rMin; cx <= sx1 - rMin; cx += cStep) {
                for (let rad = rMin; rad <= rMax; rad += rStep) {
                    if (cx - rad - 5 < 1 || cx + rad + 5 >= sw - 1 || cy - rad - 5 < 1 || cy + rad + 5 >= sh - 1) continue;
                    let hits = 0;
                    let contrastAcc = 0;
                    for (let a = 0; a < ANGLES; a++) {
                        const ct = cosT[a], st = sinT[a];
                        const l0 = lumArr[Math.round(cy + rad * st) * sw + Math.round(cx + rad * ct)];
                        const lIn = lumArr[Math.round(cy + (rad - 1.2) * st) * sw + Math.round(cx + (rad - 1.2) * ct)];
                        const lOut1 = lumArr[Math.round(cy + (rad + 1.2) * st) * sw + Math.round(cx + (rad + 1.2) * ct)];
                        const ringLum = l0 < lIn ? (l0 < lOut1 ? l0 : lOut1) : (lIn < lOut1 ? lIn : lOut1);

                        const bg1 = lumArr[Math.round(cy + (rad + 4.5) * st) * sw + Math.round(cx + (rad + 4.5) * ct)];
                        const outerLum = bg1;
                        const diff = outerLum - ringLum;
                        if (diff >= 16 && ringLum < cardBgLum * 0.85) {
                            hits++;
                            contrastAcc += diff;
                        }
                    }
                    if (hits > bestCircleHits || (hits === bestCircleHits && contrastAcc > bestCircleContrast)) {
                        bestCircleHits = hits;
                        bestCircleContrast = contrastAcc;
                    }
                }
            }
        }
        const circleCoverage = bestCircleHits / ANGLES;
        let blackStampScore = 0;
        if (!hasRedStamp && circleCoverage >= 0.70 && (bestCircleContrast / Math.max(1, bestCircleHits)) >= 20) {
            blackStampScore = Math.min(48, 22 + (circleCoverage - 0.68) * 95);
        }
        const hasBlackStamp = blackStampScore >= 22;

        // 6. BACK FEATURE C: Bottom Barcode / ICAO MRZ Band (y: 0.68..0.96, spanning BOTH left & right halves)
        const my0 = Math.floor(sh * 0.68), my1 = Math.floor(sh * 0.96);
        const mx0 = Math.floor(sw * 0.06), mxMid = Math.floor(sw * 0.46), mx1 = Math.floor(sw * 0.94);
        let mrzLeftTrans = 0, mrzRightTrans = 0, mrzLeftGrad = 0, mrzRightGrad = 0;
        const mThresh = cardBgLum * 0.78;
        for (let y = my0; y < my1; y++) {
            let prev = lumArr[y * sw + mx0] < mThresh;
            for (let x = mx0 + 1; x < mx1; x++) {
                const p = y * sw + x;
                const cur = lumArr[p] < mThresh;
                if (cur !== prev) {
                    if (x < mxMid) mrzLeftTrans++;
                    else mrzRightTrans++;
                    prev = cur;
                }
                if (Math.abs(lumArr[p] - lumArr[p - 1]) >= 12) {
                    if (x < mxMid) mrzLeftGrad++;
                    else mrzRightGrad++;
                }
            }
        }
        const mrzRows = Math.max(1, my1 - my0);
        const leftRate = Math.max(mrzLeftTrans / mrzRows, (mrzLeftGrad / mrzRows) * 0.72);
        const rightRate = Math.max(mrzRightTrans / mrzRows, (mrzRightGrad / mrzRows) * 0.72);
        const mrzScore = (leftRate >= 6.5 && rightRate >= 7.5) ? Math.min(30, 10 + (leftRate + rightRate) * 0.75) : 0;
        const hasMrz = mrzScore >= 14;

        const frontTotal = portraitScore + qrScore + emblemScore;
        const backTotal = simChipScore + redStampScore + blackStampScore + mrzScore;
        const netScore = frontTotal - backTotal;

        return {
            frontTotal,
            backTotal,
            netScore,
            maxSideTotal: Math.max(frontTotal, backTotal),
            features: {
                hasPortrait,
                hasQrCode,
                hasEmblem: emblemScore >= 8,
                hasSimChip,
                hasRedStamp,
                hasBlackStamp,
                hasMrz,
                hasBottomBarcodeOrMrz: hasMrz
            }
        };
    }

    /**
     * Automatically classifies a scanned/cropped CCCD / ID card into 'front' vs 'back'
     * using real visual landmarks:
     *  - Front ('front'): Portrait photo (Ảnh đại diện) OR/AND 2D QR Code (Mã QR) (+ Quốc huy)
     *  - Back  ('back'):  Copper/Gold SIM Chip (Chip SIM đồng) AND/OR Red or Black Circular Stamp (Dấu mộc đỏ/đen) AND/OR Bottom Barcode/MRZ (Dải mã vạch/MRZ)
     * Also detects if the card was photographed upside-down (180°) or vertical (90°/270°).
     */
    function classifyCccdSideFromPixels(srcData, srcW, srcH) {
        const down = downsampleRgba(srcData, srcW, srcH, 320);
        const candidates = [];

        if (down.sh > down.sw * 1.12) {
            const c90 = rotateRgbaBuffer(down.data, down.sw, down.sh, 90);
            const c270 = rotateRgbaBuffer(down.data, down.sw, down.sh, 270);
            candidates.push({ rot: 90, eval: evaluateLandscapeCccdLandmarks(c90.data, c90.sw, c90.sh) });
            candidates.push({ rot: 270, eval: evaluateLandscapeCccdLandmarks(c270.data, c270.sw, c270.sh) });
        } else {
            candidates.push({ rot: 0, eval: evaluateLandscapeCccdLandmarks(down.data, down.sw, down.sh) });
            const c180 = rotateRgbaBuffer(down.data, down.sw, down.sh, 180);
            candidates.push({ rot: 180, eval: evaluateLandscapeCccdLandmarks(c180.data, c180.sw, c180.sh) });
        }

        // Pick orientation with strongest decisive landmark separation
        let best = candidates[0];
        for (let k = 1; k < candidates.length; k++) {
            const cur = candidates[k];
            const curStrength = Math.abs(cur.eval.netScore) + cur.eval.maxSideTotal * 0.35;
            const bestStrength = Math.abs(best.eval.netScore) + best.eval.maxSideTotal * 0.35;
            if (curStrength > bestStrength + 6) {
                best = cur;
            }
        }

        const ev = best.eval;
        const f = ev.features;
        const side = ev.netScore >= 0 ? 'front' : 'back';
        const absDiff = Math.abs(ev.netScore);
        const confidence = Number(Math.min(0.99, Math.max(0.35, 0.45 + absDiff / 70)).toFixed(2));

        const tags = [];
        if (side === 'front') {
            if (f.hasPortrait) tags.push('Ảnh đại diện');
            if (f.hasQrCode) tags.push('Mã QR');
            if (!tags.length && f.hasEmblem) tags.push('Quốc huy');
        } else {
            if (f.hasSimChip) tags.push('Chip SIM đồng');
            if (f.hasRedStamp) tags.push('Dấu mộc đỏ');
            else if (f.hasBlackStamp) tags.push('Dấu mộc đen');
            if (f.hasMrz) tags.push('Dải mã vạch/MRZ');
        }

        const sideTitle = side === 'front' ? 'Mặt Trước CCCD' : 'Mặt Sau CCCD';
        const summaryLabel = tags.length ? `${sideTitle} (${tags.join(' + ')})` : sideTitle;

        return {
            side,
            score: Number(ev.netScore.toFixed(2)),
            frontTotal: Number(ev.frontTotal.toFixed(2)),
            backTotal: Number(ev.backTotal.toFixed(2)),
            confidence,
            rotationDeg: best.rot,
            needsRotate180: best.rot === 180,
            features: f,
            summaryLabel
        };
    }

    function scoreFrontVsBackFromPixels(srcData, srcW, srcH) {
        return classifyCccdSideFromPixels(srcData, srcW, srcH).score;
    }

    /* =========================================================================
       9. BROWSER CANVAS WRAPPERS & PDF FILENAME CLEANER
       ========================================================================= */

    /**
     * Builds default timestamped filename: "Tài liệu Scan A4 - dd/mm/yyyy HH:mm"
     */
    function buildDefaultScanFilename(date = new Date(), prefix = 'Tài liệu Scan A4') {
        const d = (date instanceof Date && !Number.isNaN(date.getTime())) ? date : new Date();
        const pad2 = (n) => String(n).padStart(2, '0');
        const dd = pad2(d.getDate());
        const mm = pad2(d.getMonth() + 1);
        const yyyy = d.getFullYear();
        const hh = pad2(d.getHours());
        const min = pad2(d.getMinutes());
        const cleanPrefix = String(prefix || 'Tài liệu Scan A4')
            .replace(/_+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        return `${cleanPrefix} - ${dd}/${mm}/${yyyy} ${hh}:${min}`;
    }

    /**
     * Strictly removes ALL underscores (_) and normalizes whitespace to clean single spaces,
     * preserves dd/mm/yyyy and HH:mm via OS-safe Unicode division slash/ratio, removes illegal path characters, and ensures `.pdf` suffix.
     */
    function formatCleanPdfFilename(rawInput, fallbackBase = 'Tai lieu scan A4') {
        let base = String(rawInput || '').trim();
        if (base.toLowerCase().endsWith('.pdf')) {
            base = base.slice(0, -4);
        }
        // Preserve dd/mm/yyyy and HH:mm visually while replacing '_' and illegal path chars with spaces
        base = base
            .replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, '$1\u2215$2\u2215$3')
            .replace(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/g, (_, h1, m1, s1) => (s1 ? `${h1}\u2236${m1}\u2236${s1}` : `${h1}\u2236${m1}`))
            .replace(/_+/g, ' ')
            .replace(/[\\/:*?"<>|]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

        if (!base) {
            base = String(fallbackBase || 'Tai lieu scan A4')
                .replace(/\.pdf$/i, '')
                .replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, '$1\u2215$2\u2215$3')
                .replace(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/g, (_, h1, m1, s1) => (s1 ? `${h1}\u2236${m1}\u2236${s1}` : `${h1}\u2236${m1}`))
                .replace(/_+/g, ' ')
                .replace(/[\\/:*?"<>|]+/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
        }
        return base + '.pdf';
    }

    function detectDocumentQuadCanvas(canvas, options = {}) {
        const ctx = canvas.getContext('2d');
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        return detectDocumentQuadFromPixels(imgData.data, canvas.width, canvas.height, options);
    }

    function warpPerspectiveCanvas(srcCanvas, corners, outW, outH, useBicubic = true) {
        const srcCtx = srcCanvas.getContext('2d');
        const srcImg = srcCtx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
        const res = warpPerspectiveBuffer(srcImg.data, srcCanvas.width, srcCanvas.height, corners, outW, outH, useBicubic);

        const dstCanvas = document.createElement('canvas');
        dstCanvas.width = outW;
        dstCanvas.height = outH;
        const dstCtx = dstCanvas.getContext('2d');
        const outImg = new ImageData(res.data, outW, outH);
        dstCtx.putImageData(outImg, 0, 0);
        return dstCanvas;
    }

    function detectTextDeskewCanvas(canvas, maxAbsDeg = 8.0) {
        const ctx = canvas.getContext('2d');
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        return detectTextDeskewAngleFromPixels(img.data, canvas.width, canvas.height, maxAbsDeg);
    }

    /* =========================================================================
       10. OMNIFIX AI 6-LAYER DOCUMENT CLEANING & SMART INPAINT ERASER (v3.0)
       ========================================================================= */

    function isSkinTonePixel(r, g, b) {
        if (r < 55 || g < 35 || b < 20) return false;
        if (!(r > g && r > b + 12)) return false;
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        if (maxC - minC < 18) return false;
        // YCbCr skin chrominance bounds
        const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
        return cb >= 75 && cb <= 132 && cr >= 131 && cr <= 178 && cr > cb + 10;
    }

    /**
     * OmniFix AI 6-Layer Pre/Post Document Cleaner on RGBA pixel buffer.
     * Options:
     *  - removeFingerOcclusion: Auto-detects & inpaints fingers holding paper edges
     *  - removeHandwriting: Removes colored ballpoint pen notes (blue/red/purple/green)
     *  - removeScreenMoire: Eliminates LCD/monitor RGB rainbow moiré patterns
     *  - removeShadowsAndGlare: Restores flash glare washout + 2D shadow flattening
     *  - removeCreasesAndStains: Smooths paper fold ridges & coffee/tea stains
     *  - removeBleedThrough: Suppresses faint reverse-side ink show-through
     */
    function applyOmniFixBuffer(srcData, w, h, omniOptions = {}, enhanceOptions = {}) {
        const work = new Uint8ClampedArray(srcData);
        const N = w * h;

        const optFinger = Boolean(omniOptions.removeFingerOcclusion);
        const optHandwriting = Boolean(omniOptions.removeHandwriting);
        const optMoire = Boolean(omniOptions.removeScreenMoire);
        const optGlare = Boolean(omniOptions.removeShadowsAndGlare);
        const optCreases = Boolean(omniOptions.removeCreasesAndStains);
        const optBleed = Boolean(omniOptions.removeBleedThrough);

        // Estimate local clean paper color (82nd percentile RGB per coarse tile)
        const { grid, gw, gh, block } = estimate2DIlluminationGrid(work, w, h);
        const sampleLocalPaperLum = (x, y) => {
            const gx = Math.max(0, Math.min(gw - 1, Math.floor(x / block)));
            const gy = Math.max(0, Math.min(gh - 1, Math.floor(y / block)));
            return Math.max(215, grid[gy * gw + gx]);
        };

        // LAYER 1: Finger Occlusion Removal (BFS from 4 outer frame borders within 18% margin band)
        if (optFinger && w >= 32 && h >= 32) {
            const fingerMask = new Uint8Array(N);
            const queue = new Int32Array(N);
            let head = 0, tail = 0;

            const marginX = Math.max(6, Math.round(w * 0.18));
            const marginY = Math.max(6, Math.round(h * 0.18));
            const inEdgeZone = (x, y) => (x < marginX || x >= w - marginX || y < marginY || y >= h - marginY);

            const trySeed = (x, y) => {
                const idx = y * w + x;
                if (fingerMask[idx]) return;
                const p = idx * 4;
                if (isSkinTonePixel(work[p], work[p + 1], work[p + 2])) {
                    fingerMask[idx] = 1;
                    queue[tail++] = idx;
                }
            };

            const seedBand = Math.min(4, Math.floor(Math.min(w, h) * 0.03));
            for (let x = 0; x < w; x++) {
                for (let b = 0; b <= seedBand; b++) {
                    trySeed(x, b);
                    trySeed(x, h - 1 - b);
                }
            }
            for (let y = 0; y < h; y++) {
                for (let b = 0; b <= seedBand; b++) {
                    trySeed(b, y);
                    trySeed(w - 1 - b, y);
                }
            }

            while (head < tail) {
                const curr = queue[head++];
                const cy = (curr / w) | 0;
                const cx = curr - cy * w;

                const nbs = [
                    [cx - 1, cy], [cx + 1, cy],
                    [cx, cy - 1], [cx, cy + 1]
                ];
                for (let k = 0; k < 4; k++) {
                    const nx = nbs[k][0], ny = nbs[k][1];
                    if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
                    if (!inEdgeZone(nx, ny)) continue;
                    const nIdx = ny * w + nx;
                    if (fingerMask[nIdx]) continue;
                    const np = nIdx * 4;
                    if (isSkinTonePixel(work[np], work[np + 1], work[np + 2])) {
                        fingerMask[nIdx] = 1;
                        queue[tail++] = nIdx;
                    }
                }
            }

            // Dilate finger mask by 2px to erase skin border halo cleanly
            if (tail > 8) {
                const dilated = new Uint8Array(fingerMask);
                for (let y = 2; y < h - 2; y++) {
                    for (let x = 2; x < w - 2; x++) {
                        if (!inEdgeZone(x, y)) continue;
                        const idx = y * w + x;
                        if (fingerMask[idx]) {
                            for (let dy = -2; dy <= 2; dy++) {
                                for (let dx = -2; dx <= 2; dx++) {
                                    dilated[(y + dy) * w + (x + dx)] = 1;
                                }
                            }
                        }
                    }
                }
                for (let i = 0; i < N; i++) {
                    if (dilated[i]) {
                        const y = (i / w) | 0;
                        const x = i - y * w;
                        const pLum = sampleLocalPaperLum(x, y);
                        const p = i * 4;
                        work[p] = pLum;
                        work[p + 1] = pLum;
                        work[p + 2] = pLum;
                    }
                }
            }
        }

        // LAYER 2: Remove Handwriting (Blue / Red / Purple / Green ballpoint ink on quizzes & forms)
        if (optHandwriting) {
            for (let i = 0; i < N; i++) {
                const p = i * 4;
                const r = work[p], g = work[p + 1], b = work[p + 2];
                const maxC = Math.max(r, g, b);
                const minC = Math.min(r, g, b);
                const sat = maxC - minC;
                const isColoredPen =
                    sat >= 28 && (
                        (b > r + 20 && b > g + 10) || // Blue / Indigo pen
                        (r > g + 26 && r > b + 20) || // Red / Magenta marking pen
                        (g > r + 22 && g > b + 16)    // Green pen
                    );
                if (isColoredPen) {
                    const y = (i / w) | 0;
                    const x = i - y * w;
                    const pLum = sampleLocalPaperLum(x, y);
                    work[p] = pLum;
                    work[p + 1] = pLum;
                    work[p + 2] = pLum;
                }
            }
        }

        // LAYER 3: Screen Moiré Suppression (Chroma-channel 3x3 smoothing eliminates rainbow LCD fringes)
        if (optMoire && w >= 8 && h >= 8) {
            const Y = new Float32Array(N);
            const Cr = new Float32Array(N);
            const Cb = new Float32Array(N);
            for (let i = 0; i < N; i++) {
                const p = i * 4;
                const yVal = 0.299 * work[p] + 0.587 * work[p + 1] + 0.114 * work[p + 2];
                Y[i] = yVal;
                Cr[i] = work[p] - yVal;
                Cb[i] = work[p + 2] - yVal;
            }
            for (let y = 1; y < h - 1; y++) {
                for (let x = 1; x < w - 1; x++) {
                    const i = y * w + x;
                    let sumCr = 0, sumCb = 0;
                    for (let dy = -1; dy <= 1; dy++) {
                        const row = (y + dy) * w + x;
                        sumCr += Cr[row - 1] + Cr[row] + Cr[row + 1];
                        sumCb += Cb[row - 1] + Cb[row] + Cb[row + 1];
                    }
                    const avgCr = sumCr / 9;
                    const avgCb = sumCb / 9;
                    const yVal = Y[i];
                    const r = yVal + avgCr;
                    const b = yVal + avgCb;
                    const g = (yVal - 0.299 * r - 0.114 * b) / 0.587;
                    const p = i * 4;
                    work[p]     = Math.max(0, Math.min(255, r));
                    work[p + 1] = Math.max(0, Math.min(255, g));
                    work[p + 2] = Math.max(0, Math.min(255, b));
                }
            }
        }

        // LAYER 4: Shadows & Glare Recovery + Base 2D Illumination Flattening
        if (optGlare) {
            // Dehaze washed-out mid-dark ink strokes inside flash glare regions
            for (let i = 0; i < N; i++) {
                const p = i * 4;
                const lum = 0.299 * work[p] + 0.587 * work[p + 1] + 0.114 * work[p + 2];
                if (lum > 70 && lum < 175) {
                    // Gently deepen glare-veiled text strokes
                    const factor = 0.90;
                    work[p]     = Math.max(0, work[p] * factor);
                    work[p + 1] = Math.max(0, work[p + 1] * factor);
                    work[p + 2] = Math.max(0, work[p + 2] * factor);
                }
            }
        }

        const effectiveBgMode = (optGlare || optCreases || optBleed) && enhanceOptions.bgMode === 'original'
            ? 'clear_natural'
            : (enhanceOptions.bgMode || 'clear_natural');

        const flattened = flattenAndEnhanceBuffer(work, w, h, {
            ...enhanceOptions,
            bgMode: effectiveBgMode
        }).data;

        // LAYER 5 & 6: Creases/Stains Smoothing & Reverse-Side Bleed-Through Suppression
        if ((optCreases || optBleed) && w >= 8 && h >= 8) {
            const lumArr = new Float32Array(N);
            for (let i = 0; i < N; i++) {
                const p = i * 4;
                lumArr[i] = 0.299 * flattened[p] + 0.587 * flattened[p + 1] + 0.114 * flattened[p + 2];
            }

            for (let y = 1; y < h - 1; y++) {
                for (let x = 1; x < w - 1; x++) {
                    const i = y * w + x;
                    const p = i * 4;
                    const r = flattened[p], g = flattened[p + 1], b = flattened[p + 2];
                    const sat = Math.max(r, g, b) - Math.min(r, g, b);
                    const lum = lumArr[i];

                    const gx = Math.abs(lumArr[i + 1] - lumArr[i - 1]);
                    const gy = Math.abs(lumArr[i + w] - lumArr[i - w]);
                    const gMag = gx + gy;

                    // Crease ridges & light tea/coffee stains have low edge gradient and moderate-high brightness
                    if (optCreases && lum > 142 && gMag < 26 && sat < 72) {
                        flattened[p] = 255;
                        flattened[p + 1] = 255;
                        flattened[p + 2] = 255;
                        continue;
                    }

                    // Faint reverse-side bleed-through ghost text
                    if (optBleed && lum > 168 && sat < 36) {
                        flattened[p] = 255;
                        flattened[p + 1] = 255;
                        flattened[p + 2] = 255;
                    }
                }
            }
        }

        return { width: w, height: h, data: flattened };
    }

    /**
     * Smart Inpaint Eraser Brush: seamlessly erases stains, fingers, staples, or marks
     * inside circle (cx, cy, radius) using surrounding paper background color.
     */
    function inpaintBrushStrokeBuffer(rgba, w, h, cx, cy, radius = 18) {
        const rOuter = Math.max(4, Math.round(radius));
        const ringMin = rOuter + 1;
        const ringMax = rOuter + 7;
        const ringR = [], ringG = [], ringB = [];

        const x0 = Math.max(0, Math.floor(cx - ringMax));
        const x1 = Math.min(w - 1, Math.ceil(cx + ringMax));
        const y0 = Math.max(0, Math.floor(cy - ringMax));
        const y1 = Math.min(h - 1, Math.ceil(cy + ringMax));

        for (let y = y0; y <= y1; y += 2) {
            for (let x = x0; x <= x1; x += 2) {
                const d = Math.hypot(x - cx, y - cy);
                if (d >= ringMin && d <= ringMax) {
                    const p = (y * w + x) * 4;
                    ringR.push(rgba[p]);
                    ringG.push(rgba[p + 1]);
                    ringB.push(rgba[p + 2]);
                }
            }
        }

        let fillR = 255, fillG = 255, fillB = 255;
        if (ringR.length >= 4) {
            ringR.sort((a, b) => a - b);
            ringG.sort((a, b) => a - b);
            ringB.sort((a, b) => a - b);
            const idx78 = Math.min(ringR.length - 1, Math.floor(ringR.length * 0.78));
            fillR = Math.max(220, ringR[idx78]);
            fillG = Math.max(220, ringG[idx78]);
            fillB = Math.max(220, ringB[idx78]);
        }

        const bx0 = Math.max(0, Math.floor(cx - rOuter));
        const bx1 = Math.min(w - 1, Math.ceil(cx + rOuter));
        const by0 = Math.max(0, Math.floor(cy - rOuter));
        const by1 = Math.min(h - 1, Math.ceil(cy + rOuter));

        for (let y = by0; y <= by1; y++) {
            for (let x = bx0; x <= bx1; x++) {
                const d = Math.hypot(x - cx, y - cy);
                if (d > rOuter) continue;
                // Smooth feathered edge on outer 25% of brush radius
                const alpha = d <= rOuter * 0.75 ? 1 : 1 - (d - rOuter * 0.75) / (rOuter * 0.25 + 1e-4);
                const p = (y * w + x) * 4;
                rgba[p]     = Math.round(rgba[p] + (fillR - rgba[p]) * alpha);
                rgba[p + 1] = Math.round(rgba[p + 1] + (fillG - rgba[p + 1]) * alpha);
                rgba[p + 2] = Math.round(rgba[p + 2] + (fillB - rgba[p + 2]) * alpha);
            }
        }
        return rgba;
    }

    function inpaintCanvasBrush(canvas, cx, cy, radius = 18) {
        const ctx = canvas.getContext('2d');
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        inpaintBrushStrokeBuffer(img.data, canvas.width, canvas.height, cx, cy, radius);
        ctx.putImageData(img, 0, 0);
        return canvas;
    }

    function enhanceDocumentCanvas(sourceCanvas, options = {}) {
        const fineRotate = Number(options.fineRotate) || 0;
        const w = sourceCanvas.width;
        const h = sourceCanvas.height;

        const workCanvas = document.createElement('canvas');
        workCanvas.width = w;
        workCanvas.height = h;
        const ctx = workCanvas.getContext('2d');

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);

        if (Math.abs(fineRotate) > 0.02) {
            ctx.save();
            ctx.translate(w * 0.5, h * 0.5);
            ctx.rotate((fineRotate * Math.PI) / 180);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(sourceCanvas, -w * 0.5, -h * 0.5);
            ctx.restore();
        } else {
            ctx.drawImage(sourceCanvas, 0, 0);
        }

        const rawImg = ctx.getImageData(0, 0, w, h);
        const omni = options.omniFix;
        const hasOmni = omni && (
            omni.removeFingerOcclusion ||
            omni.removeHandwriting ||
            omni.removeScreenMoire ||
            omni.removeShadowsAndGlare ||
            omni.removeCreasesAndStains ||
            omni.removeBleedThrough
        );

        const enhanced = hasOmni
            ? applyOmniFixBuffer(rawImg.data, w, h, omni, options)
            : flattenAndEnhanceBuffer(rawImg.data, w, h, options);

        ctx.putImageData(new ImageData(enhanced.data, w, h), 0, 0);
        return workCanvas;
    }

    function measureQuadEdgeAxes(corners) {
        const ordered = orderQuadCornersClockwise(corners);
        const [p0, p1, p2, p3] = ordered;
        const topW = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        const botW = Math.hypot(p2.x - p3.x, p2.y - p3.y);
        const lftH = Math.hypot(p3.x - p0.x, p3.y - p0.y);
        const rgtH = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const quadW = (topW + botW) * 0.5;
        const quadH = (lftH + rgtH) * 0.5;
        return { ordered, quadW, quadH, quadAspect: quadW / Math.max(1, quadH) };
    }

    function fitRgbaBufferContain(srcData, srcW, srcH, targetW, targetH) {
        const dst = new Uint8ClampedArray(targetW * targetH * 4);
        dst.fill(255);
        const scale = Math.min(targetW / Math.max(1, srcW), targetH / Math.max(1, srcH));
        const drawW = Math.max(1, Math.min(targetW, Math.round(srcW * scale)));
        const drawH = Math.max(1, Math.min(targetH, Math.round(srcH * scale)));
        const offX = Math.floor((targetW - drawW) * 0.5);
        const offY = Math.floor((targetH - drawH) * 0.5);

        const fullCorners = [
            { x: 0, y: 0 },
            { x: srcW - 1, y: 0 },
            { x: srcW - 1, y: srcH - 1 },
            { x: 0, y: srcH - 1 }
        ];
        const scaled = warpPerspectiveBuffer(srcData, srcW, srcH, fullCorners, drawW, drawH, true);
        for (let y = 0; y < drawH; y++) {
            const dy = offY + y;
            for (let x = 0; x < drawW; x++) {
                const dx = offX + x;
                const si = (y * drawW + x) * 4;
                const di = (dy * targetW + dx) * 4;
                dst[di] = scaled.data[si];
                dst[di + 1] = scaled.data[si + 1];
                dst[di + 2] = scaled.data[si + 2];
                dst[di + 3] = 255;
            }
        }
        return { width: targetW, height: targetH, data: dst };
    }

    /**
     * Distortion-free ID Card / CCCD / Passport perspective rectifier.
     * Never stretches a portrait quad into a landscape target or vice versa,
     * and never non-uniformly stretches an uncropped full camera frame.
     */
    function warpCardQuadTrueAspectBuffer(srcData, srcW, srcH, corners, targetW, targetH, options = {}) {
        const useBicubic = options.useBicubic !== false;
        const isDetected = options.isDetected !== false;
        const guideRect = options.guideRect || null;
        const { ordered, quadW, quadH, quadAspect } = measureQuadEdgeAxes(corners);
        const targetAspect = targetW / Math.max(1, targetH);
        const quadIsPortrait = quadH > quadW * 1.05;
        const targetIsPortrait = targetH > targetW * 1.05;

        if (!isDetected) {
            if (guideRect && guideRect.w >= 16 && guideRect.h >= 16) {
                const gx0 = Math.max(0, Math.min(srcW - 2, guideRect.x));
                const gy0 = Math.max(0, Math.min(srcH - 2, guideRect.y));
                const gx1 = Math.max(gx0 + 1, Math.min(srcW - 1, guideRect.x + guideRect.w - 1));
                const gy1 = Math.max(gy0 + 1, Math.min(srcH - 1, guideRect.y + guideRect.h - 1));
                const gCorners = [
                    { x: gx0, y: gy0 },
                    { x: gx1, y: gy0 },
                    { x: gx1, y: gy1 },
                    { x: gx0, y: gy1 }
                ];
                const warped = warpPerspectiveBuffer(srcData, srcW, srcH, gCorners, targetW, targetH, useBicubic);
                return { ...warped, effectiveCorners: gCorners, rotated90: 0, mode: 'guide_roi' };
            }

            if (Math.abs(quadAspect - targetAspect) / targetAspect <= 0.045) {
                const warped = warpPerspectiveBuffer(srcData, srcW, srcH, ordered, targetW, targetH, useBicubic);
                return { ...warped, effectiveCorners: ordered, rotated90: 0, mode: 'precropped_direct' };
            }

            const contained = fitRgbaBufferContain(srcData, srcW, srcH, targetW, targetH);
            return { ...contained, effectiveCorners: ordered, rotated90: 0, mode: 'contain_safe' };
        }

        if (quadIsPortrait !== targetIsPortrait) {
            const warpedNatural = warpPerspectiveBuffer(srcData, srcW, srcH, ordered, targetH, targetW, useBicubic);
            const rot = rotateRgbaBuffer(warpedNatural.data, targetH, targetW, 270);
            return { width: targetW, height: targetH, data: rot.data, effectiveCorners: ordered, rotated90: -90, mode: 'quad_rot90' };
        }

        const warped = warpPerspectiveBuffer(srcData, srcW, srcH, ordered, targetW, targetH, useBicubic);
        return { ...warped, effectiveCorners: ordered, rotated90: 0, mode: 'quad_direct' };
    }

    function warpCardQuadTrueAspectCanvas(srcCanvas, corners, targetW, targetH, options = {}) {
        const sctx = srcCanvas.getContext('2d');
        const srcImg = sctx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
        const res = warpCardQuadTrueAspectBuffer(
            srcImg.data,
            srcCanvas.width,
            srcCanvas.height,
            corners,
            targetW,
            targetH,
            options
        );
        const dstCanvas = document.createElement('canvas');
        dstCanvas.width = res.width;
        dstCanvas.height = res.height;
        dstCanvas.getContext('2d').putImageData(new ImageData(res.data, res.width, res.height), 0, 0);
        return {
            canvas: dstCanvas,
            effectiveCorners: res.effectiveCorners,
            rotated90: res.rotated90,
            mode: res.mode
        };
    }

    /**
     * AI Residual Outer Border Trimmer for ID Cards / CCCD:
     * Automatically shaves residual dark/contrasting desk margin slivers (up to maxTrimPct per side)
     * left along the 4 edges after perspective rectification, then resamples cleanly to (w, h).
     */
    function trimCardResidualBorderBuffer(srcData, w, h, maxTrimPct = 0.028) {
        if (w < 48 || h < 48) return { width: w, height: h, data: new Uint8ClampedArray(srcData), trimmed: false };

        // Sample interior card background luminance & color (central ring avoiding outer 14% edge)
        const ix0 = Math.floor(w * 0.14), ix1 = Math.ceil(w * 0.86);
        const iy0 = Math.floor(h * 0.14), iy1 = Math.ceil(h * 0.86);
        const lums = [];
        let sumR = 0, sumG = 0, sumB = 0, cnt = 0;
        const stepY = Math.max(1, Math.floor((iy1 - iy0) / 24));
        const stepX = Math.max(1, Math.floor((ix1 - ix0) / 24));
        for (let y = iy0; y < iy1; y += stepY) {
            for (let x = ix0; x < ix1; x += stepX) {
                const p = (y * w + x) * 4;
                const l = 0.299 * srcData[p] + 0.587 * srcData[p + 1] + 0.114 * srcData[p + 2];
                lums.push(l);
                if (l >= 110) {
                    sumR += srcData[p];
                    sumG += srcData[p + 1];
                    sumB += srcData[p + 2];
                    cnt++;
                }
            }
        }
        if (lums.length < 16) return { width: w, height: h, data: new Uint8ClampedArray(srcData), trimmed: false };
        lums.sort((a, b) => a - b);
        const refLum = lums[Math.floor(lums.length * 0.72)];
        const refR = cnt > 0 ? sumR / cnt : refLum;
        const refG = cnt > 0 ? sumG / cnt : refLum;
        const refB = cnt > 0 ? sumB / cnt : refLum;

        const isDeskPixel = (x, y) => {
            const p = (y * w + x) * 4;
            const r = srcData[p], g = srcData[p + 1], b = srcData[p + 2];
            const l = 0.299 * r + 0.587 * g + 0.114 * b;
            const colorDist = Math.abs(r - refR) + Math.abs(g - refG) + Math.abs(b - refB);
            return (l < refLum * 0.68) || (Math.abs(l - refLum) >= 40 && colorDist >= 115);
        };

        const maxTopBot = Math.max(1, Math.round(h * maxTrimPct));
        const maxLftRgt = Math.max(1, Math.round(w * maxTrimPct));
        const spanX0 = Math.floor(w * 0.16), spanX1 = Math.ceil(w * 0.84);
        const spanY0 = Math.floor(h * 0.16), spanY1 = Math.ceil(h * 0.84);
        const spanW = Math.max(1, spanX1 - spanX0);
        const spanH = Math.max(1, spanY1 - spanY0);

        let topTrim = 0, botTrim = 0, lftTrim = 0, rgtTrim = 0;
        for (let y = 0; y < maxTopBot; y++) {
            let bad = 0;
            for (let x = spanX0; x < spanX1; x++) if (isDeskPixel(x, y)) bad++;
            if (bad / spanW >= 0.44) topTrim = y + 1;
            else break;
        }
        for (let k = 0; k < maxTopBot; k++) {
            const y = h - 1 - k;
            let bad = 0;
            for (let x = spanX0; x < spanX1; x++) if (isDeskPixel(x, y)) bad++;
            if (bad / spanW >= 0.44) botTrim = k + 1;
            else break;
        }
        for (let x = 0; x < maxLftRgt; x++) {
            let bad = 0;
            for (let y = spanY0; y < spanY1; y++) if (isDeskPixel(x, y)) bad++;
            if (bad / spanH >= 0.44) lftTrim = x + 1;
            else break;
        }
        for (let k = 0; k < maxLftRgt; k++) {
            const x = w - 1 - k;
            let bad = 0;
            for (let y = spanY0; y < spanY1; y++) if (isDeskPixel(x, y)) bad++;
            if (bad / spanH >= 0.44) rgtTrim = k + 1;
            else break;
        }

        if (topTrim === 0 && botTrim === 0 && lftTrim === 0 && rgtTrim === 0) {
            return { width: w, height: h, data: new Uint8ClampedArray(srcData), trimmed: false, insets: { topTrim, botTrim, lftTrim, rgtTrim } };
        }

        const trimCorners = [
            { x: lftTrim, y: topTrim },
            { x: w - 1 - rgtTrim, y: topTrim },
            { x: w - 1 - rgtTrim, y: h - 1 - botTrim },
            { x: lftTrim, y: h - 1 - botTrim }
        ];
        const resampled = warpPerspectiveBuffer(srcData, w, h, trimCorners, w, h, true);
        return {
            width: w,
            height: h,
            data: resampled.data,
            trimmed: true,
            insets: { topTrim, botTrim, lftTrim, rgtTrim }
        };
    }

    function trimCardResidualBorderCanvas(canvas, maxTrimPct = 0.028) {
        const ctx = canvas.getContext('2d');
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const res = trimCardResidualBorderBuffer(img.data, canvas.width, canvas.height, maxTrimPct);
        if (res.trimmed) {
            ctx.putImageData(new ImageData(res.data, res.width, res.height), 0, 0);
        }
        return res;
    }

    /**
     * Smooth 4x4 Supersampled ISO ID-1 Rounded Corner Cutter (r = 3.18 mm / 85.6 mm ≈ 3.715% of width):
     * Eliminates residual dark background triangles at all 4 rounded card corners with
     * sub-pixel anti-aliasing and a subtle 1px natural card rim onto clean #FFFFFF background.
     */
    function applySmoothRoundedCornersBuffer(srcData, w, h, radiusPx = 0) {
        const out = new Uint8ClampedArray(srcData);
        if (w < 16 || h < 16) return { width: w, height: h, data: out, radiusPx: 0 };

        const defaultR = Math.round(Math.max(w, h) * (3.18 / 85.6));
        const r = Math.max(4, Math.min(Math.floor(Math.min(w, h) * 0.22), Math.round(radiusPx > 0 ? radiusPx : defaultR)));
        const rSq = r * r;
        const rimInnerSq = Math.max(0, (r - 1.15) * (r - 1.15));
        const SUB = 4;
        const INV_SUB2 = 1 / (SUB * SUB);

        const corners = [
            { x0: 0,     x1: r,     y0: 0,     y1: r,     cx: r,     cy: r },
            { x0: w - r, x1: w,     y0: 0,     y1: r,     cx: w - r, cy: r },
            { x0: w - r, x1: w,     y0: h - r, y1: h,     cx: w - r, cy: h - r },
            { x0: 0,     x1: r,     y0: h - r, y1: h,     cx: r,     cy: h - r }
        ];

        for (let c = 0; c < 4; c++) {
            const { x0, x1, y0, y1, cx, cy } = corners[c];
            for (let y = y0; y < y1; y++) {
                for (let x = x0; x < x1; x++) {
                    // Quick check at farthest and nearest corner of pixel (x..x+1, y..y+1)
                    const dxCenter = (x + 0.5) - cx;
                    const dyCenter = (y + 0.5) - cy;
                    const dCenter = Math.hypot(dxCenter, dyCenter);
                    if (dCenter <= r - 1.85) continue;

                    const i = (y * w + x) * 4;
                    if (dCenter >= r + 0.95) {
                        out[i] = 255;
                        out[i + 1] = 255;
                        out[i + 2] = 255;
                        out[i + 3] = 255;
                        continue;
                    }

                    let insideHits = 0;
                    let rimHits = 0;
                    for (let sy = 0; sy < SUB; sy++) {
                        const py = y + (sy + 0.5) / SUB - cy;
                        const py2 = py * py;
                        for (let sx = 0; sx < SUB; sx++) {
                            const px = x + (sx + 0.5) / SUB - cx;
                            const d2 = px * px + py2;
                            if (d2 <= rSq) {
                                insideHits++;
                                if (d2 >= rimInnerSq) rimHits++;
                            }
                        }
                    }

                    const cov = insideHits * INV_SUB2;
                    if (cov <= 0) {
                        out[i] = 255;
                        out[i + 1] = 255;
                        out[i + 2] = 255;
                        out[i + 3] = 255;
                    } else {
                        const rimW = (rimHits * INV_SUB2) * 0.28;
                        const cardR = out[i] * (1 - rimW) + 206 * rimW;
                        const cardG = out[i + 1] * (1 - rimW) + 214 * rimW;
                        const cardB = out[i + 2] * (1 - rimW) + 224 * rimW;
                        out[i]     = Math.round(255 * (1 - cov) + cardR * cov);
                        out[i + 1] = Math.round(255 * (1 - cov) + cardG * cov);
                        out[i + 2] = Math.round(255 * (1 - cov) + cardB * cov);
                        out[i + 3] = 255;
                    }
                }
            }
        }

        return { width: w, height: h, data: out, radiusPx: r };
    }

    function applySmoothRoundedCornersCanvas(canvas, radiusPx = 0) {
        const ctx = canvas.getContext('2d');
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const res = applySmoothRoundedCornersBuffer(img.data, canvas.width, canvas.height, radiusPx);
        ctx.putImageData(new ImageData(res.data, res.width, res.height), 0, 0);
        return canvas;
    }

    function classifyCccdSideCanvas(canvas) {
        const ctx = canvas.getContext('2d');
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        return classifyCccdSideFromPixels(img.data, canvas.width, canvas.height);
    }

    function scoreFrontVsBackCanvas(canvas) {
        const ctx = canvas.getContext('2d');
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        return scoreFrontVsBackFromPixels(img.data, canvas.width, canvas.height);
    }

    return {
        ISO_A4_RATIO_PORTRAIT,
        ISO_A4_RATIO_LANDSCAPE,
        ID_CARD_RATIO,
        solveLinearSystem,
        computeHomographyDstToSrc,
        orderQuadCornersClockwise,
        isConvexQuad,
        measureQuadEdgeAxes,
        detectDocumentQuadFromPixels,
        recover3DAspectRatio,
        warpPerspectiveBuffer,
        warpCardQuadTrueAspectBuffer,
        trimCardResidualBorderBuffer,
        applySmoothRoundedCornersBuffer,
        detectTextDeskewAngleFromPixels,
        flattenAndEnhanceBuffer,
        applyOmniFixBuffer,
        inpaintBrushStrokeBuffer,
        inpaintCanvasBrush,
        classifyCccdSideFromPixels,
        scoreFrontVsBackFromPixels,
        buildDefaultScanFilename,
        formatCleanPdfFilename,
        detectDocumentQuadCanvas,
        warpPerspectiveCanvas,
        warpCardQuadTrueAspectCanvas,
        trimCardResidualBorderCanvas,
        applySmoothRoundedCornersCanvas,
        detectTextDeskewCanvas,
        enhanceDocumentCanvas,
        classifyCccdSideCanvas,
        scoreFrontVsBackCanvas
    };
});
