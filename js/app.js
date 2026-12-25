/**
 * ScannerRin v5.3.0 — Main Application Controller (iOS & Android Mobile App + PC Hub Edition)
 * [LOCKED & VERIFIED] Prismatic Liquid Glass Mobile Scanner App (APK / iOS) & PC Document Hub Engine
 *
 * Modules:
 * 1. Adaptive Per-Phone Device Detector (Compact/Standard/Large/Tablet Mobile App Shell vs PC Full Studio)
 * 2. 3-Pillar Hub Architecture: Các tài liệu (Docs Hub) | Bàn làm việc (Studio) | Công cụ (3-Tab Tool Center)
 * 3. Multi-Format High-DPI Offline Decoder (createImageBitmap Fast Decode, JPG, PNG, WebP, iPhone HEIC/HEIF, PDF, Word/Excel)
 * 4. Smart A4 Document Scanner (100x Bicubic LUT + 2-Way Auto Exposure + Print-Crisp Mode + 100% Borderless 0mm PDF/Print)
 * 5. Distortion-Free 2-Sided CCCD / Passport 1:1 Millimeter Composer (Single-Side Smart Pairing + Smooth 3.18mm Rounded Corners + Horizontal/Vertical Layout)
 * 6. 60 FPS Multi-Mode Fullscreen Camera Studio (Passport, Document, 1/2-Sided ID Card, +10 Pages Batch, Extract Text)
 * 7. EditorSuite Annotation & Privacy Studio (Optical Highlighter, Mosaic/Gaussian Blur, Hide/Redact, Text + 400% Zoom)
 * 8. Timestamped Default Filename (Tài liệu Scan A4 - dd/mm/yyyy HH:mm) + Editable Save Modal (0% '_' underscores)
 * 9. Settings Suite: Salted SHA-256 App Passcode Lock, WebAuthn Biometric Unlock & 30-Day Smart Trash
 */
(function () {
    'use strict';

    if (window.pdfjsLib) {
        const useLocalVendor = typeof window !== 'undefined' &&
            window.location &&
            window.location.protocol !== 'file:' &&
            !window.__SCANRINPRO_SINGLEFILE__;
        pdfjsLib.GlobalWorkerOptions.workerSrc = useLocalVendor
            ? './vendor/pdf.worker.min.js'
            : 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }

    const APP_VERSION = '5.3.0';

    const PRESETS = {
        cccd_exact:     { w: 85.6,  h: 53.98, rounded: true  },
        cccd_round:     { w: 85.6,  h: 54.0,  rounded: true  },
        card_id:        { w: 85.6,  h: 54.0,  rounded: true  },
        passport:       { w: 125.0, h: 88.0,  rounded: false },
        half_a4:        { w: 190.0, h: 132.0, rounded: false },
        full_a4_single: { w: 198.0, h: 280.0, rounded: false },
        custom:         null
    };

    function createEmptyDualSlot() {
        return {
            originalCanvas: null,
            rawCanvas: null,
            warpedCanvas: null,
            processedCanvas: null,
            finalDataUrl: null,
            corners: null,
            quadDetected: false,
            fineRotate: 0,
            bgMode: 'clear_natural',
            brightness: 0,
            contrast: 0,
            filename: '',
            detectedLabel: '',
            classifyScore: 0,
            classifyObj: null
        };
    }

    const appState = {
        version: APP_VERSION,
        mainNav: 'docs',
        actionsTab: 'scan',
        docsHubFolder: 'all',
        pendingPostImportAction: null,
        mode: 'a4',
        theme: 'dark',
        layoutOverride: 'auto',
        device: {
            platform: 'desktop',
            effectiveLayout: 'desktop',
            screenTier: 'desktop',
            viewportW: 1280,
            viewportH: 800,
            dpr: 1,
            hasSecureCamera: false,
            supportsWebShareFiles: false
        },
        mobileDualPane: 'front',

        // Mode 1: Smart A4 Document Pages
        multiPages: [],
        selectedPageId: null,
        compareActive: false,
        compareSplitPct: 50,
        signatures: [],
        activeVaultFolder: 'all',
        eraserUndoStack: [],
        lastTranslatedCanvas: null,

        // EditorSuite Interactive Annotation Context
        annotate: {
            tool: 'highlight',
            highlightColor: 'yellow',
            zoomPct: 100,
            target: null,
            baseCanvas: null,
            dragStart: null,
            undoStack: []
        },

        // Mode 2: Dual-Side Document / ID Card Composer
        activeStage: 'front',
        orientation: 'portrait',
        dualArrange: 'vertical',
        front: createEmptyDualSlot(),
        back: createEmptyDualSlot(),
        config: {
            preset: 'cccd_exact',
            widthMm: 85.6,
            heightMm: 53.98,
            scalePct: 100.0,
            gapMm: 10.0,
            topMarginMm: 22.0,
            dpi: 300,
            marginPadPct: -0.8,
            roundedCorners: true,
            cutGuide: false
        },

        // 4-Corner Crop Modal Context
        cropTarget: null,
        cropDragIdx: -1,

        // Live AI Camera & Multi-Mode Continuous Scan Context (Smartphone App)
        cameraTarget: 'a4',
        cameraPresetMode: 'doc',
        cameraAutoMode: true,
        cameraGridOn: false,
        cameraIdSides: 'both',
        cameraIdStep: 1,
        cameraFitMode: 'cover',
        cameraStream: null,
        cameraFacing: 'environment',
        cameraAiTimer: null,
        cameraRafId: 0,
        cameraStableFrames: 0,
        cameraLastQuad: null,
        cameraSmoothedQuad: null,
        cameraBatchPages: [],
        cameraTorchOn: false,
        cameraCooldownUntil: 0,

        // v5.3 Auto-Timestamp Filename & Save Modal State
        customFilenameEditedA4: false,
        customFilenameEditedDual: false,
        saveModalContext: null
    };

    window.appState = appState;

    /* =========================================================================
       1. ADAPTIVE PER-PHONE DEVICE DETECTION & VIEWPORT CONTAINMENT ENGINE
       ========================================================================= */

    function detectDeviceProfile() {
        const nativePlat = window.MobileNative ? MobileNative.getNativePlatform() : null;
        const ua = navigator.userAgent || '';
        const isAndroid = nativePlat === 'android' || /Android/i.test(ua);
        const isIOS = nativePlat === 'ios' || /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        const platform = isIOS ? 'ios' : (isAndroid ? 'android' : 'desktop');

        const vv = window.visualViewport;
        const vw = Math.max(280, Math.round((vv && vv.width) ? vv.width : (window.innerWidth || document.documentElement.clientWidth || 390)));
        const vh = Math.max(360, Math.round((vv && vv.height) ? vv.height : (window.innerHeight || document.documentElement.clientHeight || 844)));
        const dpr = Math.min(4, Math.max(1, Number(window.devicePixelRatio) || 1));

        const isNarrowViewport = vw <= 860;
        const isCoarseTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

        let autoLayout = 'desktop';
        if (nativePlat || platform === 'ios' || platform === 'android' || isNarrowViewport || (isCoarseTouch && vw <= 1024)) {
            autoLayout = 'mobile';
        }

        const effectiveLayout = appState.layoutOverride === 'auto' ? autoLayout : appState.layoutOverride;
        let screenTier = 'desktop';
        if (effectiveLayout === 'mobile') {
            if (vw <= 360) screenTier = 'compact';
            else if (vw <= 405) screenTier = 'standard';
            else if (vw <= 480) screenTier = 'large';
            else screenTier = 'tablet';
        } else if (vw <= 1080) {
            screenTier = 'tablet';
        }

        const hasSecureCamera = Boolean(
            window.isSecureContext &&
            navigator.mediaDevices &&
            typeof navigator.mediaDevices.getUserMedia === 'function'
        );

        let supportsWebShareFiles = false;
        try {
            if (navigator.canShare && typeof File !== 'undefined') {
                const probe = new File([new Uint8Array([37, 80, 68, 70])], 'probe.pdf', { type: 'application/pdf' });
                supportsWebShareFiles = navigator.canShare({ files: [probe] });
            }
        } catch (_) {
            supportsWebShareFiles = false;
        }

        appState.device = {
            platform,
            effectiveLayout,
            screenTier,
            viewportW: vw,
            viewportH: vh,
            dpr,
            hasSecureCamera,
            supportsWebShareFiles
        };

        const rootEl = document.documentElement;
        rootEl.setAttribute('data-layout', effectiveLayout);
        rootEl.setAttribute('data-platform', platform);
        rootEl.setAttribute('data-screen-tier', screenTier);
        rootEl.style.setProperty('--app-vw', `${vw}px`);
        rootEl.style.setProperty('--app-vh', `${vh}px`);

        // Clamp any accidental horizontal scroll offset back to 0 immediately
        if (window.scrollX !== 0) {
            try { window.scrollTo(0, window.scrollY); } catch (_) {}
        }

        const badge = document.getElementById('deviceBadgeLabel');
        if (badge) {
            const mobileLabel = platform === 'ios' ? 'iOS App' : (platform === 'android' ? 'Android App' : 'Mobile');
            if (appState.layoutOverride === 'auto') {
                badge.textContent = `Tự động: ${effectiveLayout === 'mobile' ? mobileLabel : 'PC Studio'}`;
            } else {
                badge.textContent = `Giao diện: ${effectiveLayout === 'mobile' ? 'Điện thoại' : 'PC Full'}`;
            }
        }

        syncMobileDualPaneVisibility();
        if (typeof syncMobileAppInstallUI === 'function') {
            syncMobileAppInstallUI();
        }
    }

    function cycleLayoutMode() {
        const order = ['auto', 'mobile', 'desktop'];
        const nextIdx = (order.indexOf(appState.layoutOverride) + 1) % order.length;
        appState.layoutOverride = order[nextIdx];
        detectDeviceProfile();
        const label = appState.layoutOverride === 'auto'
            ? 'Tự động nhận diện thiết bị'
            : (appState.layoutOverride === 'mobile' ? 'Giao diện Điện thoại (Mobile App)' : 'Giao diện Máy tính (PC Full Studio)');
        showToast(label);
    }

    function toggleGlassTheme() {
        appState.theme = appState.theme === 'light' ? 'dark' : 'light';
        document.documentElement.setAttribute('data-theme', appState.theme);
        try { localStorage.setItem('scannerrin_theme_v5', appState.theme); } catch (_) {}
        if (window.MobileNative) MobileNative.syncNativeStatusBar(appState.theme);
        showToast(appState.theme === 'dark' ? 'Đã bật giao diện Kính Đêm Sâu (Prismatic Obsidian)' : 'Đã bật giao diện Kính Pha Lê Sáng');
    }

    function switchMobileDualPane(pane) {
        appState.mobileDualPane = pane;
        ['Front', 'Back', 'Preview'].forEach(k => {
            const btn = document.getElementById('mSub' + k);
            if (btn) btn.classList.toggle('active', k.toLowerCase() === pane);
        });
        syncMobileDualPaneVisibility();
    }

    function syncMobileDualPaneVisibility() {
        const frontEl = document.getElementById('cardPanel_front');
        const backEl = document.getElementById('cardPanel_back');
        const rightEl = document.getElementById('dualRightPane');
        if (!frontEl || !backEl || !rightEl) return;

        if (appState.device.effectiveLayout !== 'mobile') {
            frontEl.removeAttribute('data-mobile-pane');
            backEl.removeAttribute('data-mobile-pane');
            rightEl.removeAttribute('data-mobile-pane');
            return;
        }

        frontEl.setAttribute('data-mobile-pane', appState.mobileDualPane === 'front' ? 'visible' : 'hidden');
        backEl.setAttribute('data-mobile-pane', appState.mobileDualPane === 'back' ? 'visible' : 'hidden');
        rightEl.setAttribute('data-mobile-pane', appState.mobileDualPane === 'preview' ? 'visible' : 'hidden');
    }

    function toggleMobileInspectorSheet(forceOpen) {
        const sheet = document.getElementById('a4InspectorSheet');
        if (!sheet) return;
        const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : !sheet.classList.contains('sheet-open');
        sheet.classList.toggle('sheet-open', shouldOpen);
    }

    /* =========================================================================
       2. STATUS FEEDBACK, MODE SWITCHING & CLEAN FILENAME LIVE PREVIEW
       ========================================================================= */

    function setStatus(message, type = 'ready') {
        const txt = document.getElementById('statusText');
        const dot = document.getElementById('statusDot');
        if (txt) txt.textContent = message;
        if (dot) dot.className = 'status-dot' + (type === 'busy' ? ' busy' : type === 'error' ? ' error' : '');
    }

    function showToast(message) {
        const el = document.getElementById('toastEl');
        const tx = document.getElementById('toastText');
        if (!el || !tx) return;
        tx.textContent = message;
        el.classList.add('show');
        clearTimeout(window._srpToastTimer);
        window._srpToastTimer = setTimeout(() => el.classList.remove('show'), 2900);
    }

    function getDefaultTimestampBaseName() {
        return VisionAI.buildDefaultScanFilename
            ? VisionAI.buildDefaultScanFilename(new Date(), 'Tài liệu Scan A4')
            : 'Tài liệu Scan A4';
    }

    function updateCleanNameHints(sanitizeInputInPlace = false) {
        const defaultTs = getDefaultTimestampBaseName();
        const mpIn = document.getElementById('mpPdfFilename');
        const mpPrev = document.getElementById('mpCleanNamePreview');
        if (mpIn && mpPrev) {
            if (sanitizeInputInPlace && mpIn.value) {
                mpIn.value = mpIn.value.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
            }
            const rawMp = (mpIn.value || '').trim() || defaultTs;
            const cleanMp = VisionAI.formatCleanPdfFilename(rawMp, defaultTs);
            mpPrev.textContent = cleanMp;

            const dispMp = rawMp.replace(/\.pdf$/i, '').replace(/_+/g, ' ').trim() || defaultTs;
            const quickLblA4 = document.getElementById('a4QuickFilenameLabel');
            if (quickLblA4) quickLblA4.textContent = `${dispMp}.pdf`;

            const quickHint = document.getElementById('a4QuickFileHint');
            if (quickHint) {
                const cnt = appState.multiPages.length;
                quickHint.textContent = cnt > 0
                    ? `Chuẩn khổ A4 (${cnt} trang) • Tự cân bằng sáng tối rõ nét`
                    : 'Chuẩn khổ A4 (210 × 297 mm) • Tự cân bằng sáng tối rõ nét';
            }
        }

        const dualIn = document.getElementById('dualPdfFilename');
        const dualPrev = document.getElementById('dualCleanNamePreview');
        if (dualIn && dualPrev) {
            if (sanitizeInputInPlace && dualIn.value) {
                dualIn.value = dualIn.value.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
            }
            const rawDual = (dualIn.value || '').trim() || defaultTs;
            const cleanDual = VisionAI.formatCleanPdfFilename(rawDual, defaultTs);
            dualPrev.textContent = cleanDual;

            const dispDual = rawDual.replace(/\.pdf$/i, '').replace(/_+/g, ' ').trim() || defaultTs;
            const quickLblDual = document.getElementById('dualQuickFilenameLabel');
            if (quickLblDual) quickLblDual.textContent = `${dispDual}.pdf`;
        }
    }

    function refreshAutoTimestampFilename(targetMode = 'both', forceReset = false) {
        const tsName = getDefaultTimestampBaseName();
        if (targetMode === 'a4' || targetMode === 'both') {
            if (forceReset) appState.customFilenameEditedA4 = false;
            if (!appState.customFilenameEditedA4) {
                const mpIn = document.getElementById('mpPdfFilename');
                if (mpIn) mpIn.value = tsName;
            }
        }
        if (targetMode === 'dual' || targetMode === 'both') {
            if (forceReset) appState.customFilenameEditedDual = false;
            if (!appState.customFilenameEditedDual) {
                const dualIn = document.getElementById('dualPdfFilename');
                if (dualIn) dualIn.value = tsName;
            }
        }
        updateCleanNameHints(false);
        return tsName;
    }

    function onManualFilenameInput(targetMode = 'a4') {
        if (targetMode === 'dual') {
            const val = (document.getElementById('dualPdfFilename')?.value || '').trim();
            appState.customFilenameEditedDual = Boolean(val);
        } else {
            const val = (document.getElementById('mpPdfFilename')?.value || '').trim();
            appState.customFilenameEditedA4 = Boolean(val);
        }
        updateCleanNameHints(false);
    }

    function getSaveModalDescriptor(actionType) {
        const isDualContext = actionType === 'dual_pdf' || actionType === 'dual_jpg' ||
            (actionType === 'rename_only' && appState.mode === 'dual') ||
            ((actionType === 'word' || actionType === 'excel' || actionType === 'txt') && appState.mode === 'dual' && !appState.multiPages.length);

        const extMap = {
            a4_pdf: 'pdf',
            dual_pdf: 'pdf',
            rename_only: 'pdf',
            a4_jpg: 'jpg',
            a4_png: 'png',
            dual_jpg: 'jpg',
            word: 'doc',
            excel: 'xls',
            txt: 'txt'
        };
        const titleMap = {
            a4_pdf: 'Đặt Tên & Lưu File PDF',
            dual_pdf: 'Đặt Tên & Lưu File PDF (1:1)',
            rename_only: 'Chỉnh Sửa Tên Tệp Lưu',
            a4_jpg: 'Đặt Tên & Lưu Ảnh (.JPG)',
            a4_png: 'Đặt Tên & Lưu Ảnh (.PNG)',
            dual_jpg: 'Đặt Tên & Lưu Ảnh CCCD (.JPG)',
            word: 'Đặt Tên & Lưu Tệp Word (.DOC)',
            excel: 'Đặt Tên & Lưu Bảng Tính Excel (.XLS)',
            txt: 'Đặt Tên & Lưu Văn Bản (.TXT)'
        };
        return {
            actionType,
            targetMode: isDualContext ? 'dual' : 'a4',
            ext: extMap[actionType] || 'pdf',
            title: titleMap[actionType] || 'Đặt Tên & Lưu Tệp',
            btnLabel: actionType === 'rename_only' ? '✓ Cập Nhật Tên Tệp' : '✓ Lưu Tệp Ngay'
        };
    }

    function openSaveFileModal(actionType = 'a4_pdf') {
        const desc = getSaveModalDescriptor(actionType);
        appState.saveModalContext = desc;

        // Refresh timestamp automatically right before opening if user hasn't locked a custom name
        refreshAutoTimestampFilename(desc.targetMode, false);

        const srcInput = document.getElementById(desc.targetMode === 'dual' ? 'dualPdfFilename' : 'mpPdfFilename');
        const rawBase = String(srcInput?.value || getDefaultTimestampBaseName())
            .replace(/\.(pdf|docx?|xlsx?|jpe?g|png|txt)$/i, '')
            .replace(/_+/g, ' ')
            .trim() || getDefaultTimestampBaseName();

        const modal = document.getElementById('saveFileModal');
        const inp = document.getElementById('saveModalFilenameInput');
        const extBadge = document.getElementById('saveModalExtBadge');
        const titleEl = document.getElementById('saveFileModalTitle');
        const btnLbl = document.getElementById('btnConfirmSaveModalLabel');

        if (titleEl) titleEl.textContent = desc.title;
        if (extBadge) extBadge.textContent = `.${desc.ext}`;
        if (btnLbl) btnLbl.textContent = desc.btnLabel;
        if (inp) inp.value = rawBase;
        onSaveModalNameInput();

        if (modal) {
            modal.classList.remove('hidden');
            setTimeout(() => {
                if (inp) {
                    inp.focus();
                    inp.select();
                }
            }, 30);
        }
    }

    function onSaveModalNameInput() {
        const desc = appState.saveModalContext || { ext: 'pdf' };
        const inp = document.getElementById('saveModalFilenameInput');
        const prev = document.getElementById('saveModalCleanPreview');
        if (!inp || !prev) return;
        const fallback = getDefaultTimestampBaseName();
        const clean = (desc.ext === 'pdf' || !window.PdfToolbox)
            ? VisionAI.formatCleanPdfFilename(inp.value, fallback)
            : PdfToolbox.formatCleanFilename(inp.value, desc.ext, fallback);
        prev.textContent = clean;
    }

    function onSaveModalKeydown(event) {
        if (!event) return;
        if (event.key === 'Enter') {
            event.preventDefault();
            confirmSaveFileModal();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            closeSaveFileModal();
        }
    }

    function resetSaveModalTimestampName() {
        const desc = appState.saveModalContext || { targetMode: appState.mode === 'dual' ? 'dual' : 'a4', ext: 'pdf' };
        const tsName = refreshAutoTimestampFilename(desc.targetMode, true);
        const inp = document.getElementById('saveModalFilenameInput');
        if (inp) {
            inp.value = tsName;
            inp.focus();
            inp.select();
        }
        onSaveModalNameInput();
    }

    function closeSaveFileModal() {
        document.getElementById('saveFileModal')?.classList.add('hidden');
        appState.saveModalContext = null;
    }

    function confirmSaveFileModal() {
        const desc = appState.saveModalContext || getSaveModalDescriptor(appState.mode === 'dual' ? 'dual_pdf' : 'a4_pdf');
        const inp = document.getElementById('saveModalFilenameInput');
        const defaultTs = getDefaultTimestampBaseName();
        const chosenBase = String(inp?.value || '')
            .replace(/\.(pdf|docx?|xlsx?|jpe?g|png|txt)$/i, '')
            .replace(/_+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim() || defaultTs;

        const isCustom = chosenBase !== defaultTs;
        if (desc.targetMode === 'dual') {
            const dualIn = document.getElementById('dualPdfFilename');
            if (dualIn) dualIn.value = chosenBase;
            appState.customFilenameEditedDual = isCustom;
        } else {
            const mpIn = document.getElementById('mpPdfFilename');
            if (mpIn) mpIn.value = chosenBase;
            appState.customFilenameEditedA4 = isCustom;
        }
        updateCleanNameHints(false);
        closeSaveFileModal();

        switch (desc.actionType) {
            case 'a4_pdf':
                exportMultiModePDF(true);
                break;
            case 'dual_pdf':
                exportDualModePDF(true);
                break;
            case 'a4_jpg':
                exportCurrentToImages('jpeg', true);
                break;
            case 'a4_png':
                exportCurrentToImages('png', true);
                break;
            case 'dual_jpg':
                exportDualComposedImage(true);
                break;
            case 'word':
                exportCurrentToWord(true);
                break;
            case 'excel':
                exportCurrentToExcel(true);
                break;
            case 'txt':
                exportCurrentToTxt(true);
                break;
            case 'rename_only':
            default:
                showToast(`✓ Đã đặt tên tệp: ${chosenBase}`);
                break;
        }
    }

    function applyPrintCrispModeQuick(target = 'a4') {
        if (target === 'dual' || (target !== 'a4' && appState.mode === 'dual')) {
            const hasAny = Boolean(appState.front.warpedCanvas || appState.back.warpedCanvas);
            if (!hasAny) {
                showToast('Hãy quét hoặc nạp ảnh CCCD trước!');
                return;
            }
            const allPrint = (!appState.front.warpedCanvas || appState.front.bgMode === 'print_crisp') &&
                (!appState.back.warpedCanvas || appState.back.bgMode === 'print_crisp');
            const nextMode = allPrint ? 'clear_natural' : 'print_crisp';
            ['front', 'back'].forEach((s) => {
                appState[s].bgMode = nextMode;
                const sel = document.getElementById('bgMode_' + s);
                if (sel) sel.value = nextMode;
                if (appState[s].warpedCanvas) reprocessSlotAndRender(s);
            });
            refreshAutoTimestampFilename('dual', false);
            const btn = document.getElementById('btnQuickPrintCrispDual');
            if (btn) btn.classList.toggle('btn-teal', nextMode === 'print_crisp');
            showToast(nextMode === 'print_crisp'
                ? '🖨️ Đã bật Màu chuẩn In sắc nét (Nền trắng tinh #FFFFFF, chống mờ & tối khi in)!'
                : 'Đã chuyển về Rõ nét tự nhiên (Cân bằng sáng tối)');
            return;
        }

        if (!appState.multiPages.length) {
            showToast('Hãy quét hoặc chọn ít nhất 1 trang tài liệu!');
            return;
        }
        const curPage = getSelectedA4Page();
        const nextMode = (curPage && curPage.bgMode === 'print_crisp') ? 'clear_natural' : 'print_crisp';
        appState.multiPages.forEach((p) => {
            p.bgMode = nextMode;
            reprocessA4PageEnhancement(p);
        });
        const globSel = document.getElementById('mpGlobalBgMode');
        if (globSel) globSel.value = nextMode;
        refreshAutoTimestampFilename('a4', false);
        renderMultiPagesGrid();
        syncActiveA4StageUI();
        const btn = document.getElementById('btnQuickPrintCrispA4');
        if (btn) btn.classList.toggle('btn-teal', nextMode === 'print_crisp');
        showToast(nextMode === 'print_crisp'
            ? '🖨️ Đã bật Màu chuẩn In sắc nét (Nền trắng tinh #FFFFFF, chống mờ & tối khi in)!'
            : 'Đã chuyển về Rõ nét tự nhiên (Cân bằng sáng tối)');
    }

    function switchAppMode(mode) {
        appState.mode = mode;
        const isA4 = mode === 'a4';
        document.getElementById('btnModeA4').classList.toggle('active', isA4);
        document.getElementById('btnModeA4').setAttribute('aria-selected', String(isA4));
        document.getElementById('btnModeDual').classList.toggle('active', !isA4);
        document.getElementById('btnModeDual').setAttribute('aria-selected', String(!isA4));

        document.getElementById('viewA4Mode').classList.toggle('hidden', !isA4);
        document.getElementById('viewDualMode').classList.toggle('hidden', isA4);
        toggleMobileInspectorSheet(false);

        if (isA4) {
            const mpOrient = document.getElementById('mpOrient').value;
            updateDynamicPrintPageStyle(mpOrient === 'landscape' ? 'landscape' : 'portrait');
            setStatus('Chế độ Quét Tài Liệu A4 Thông Minh — AI tự bắt 4 điểm góc, khôi phục tỷ lệ A4 không méo chữ.');
        } else {
            updateDynamicPrintPageStyle(appState.orientation);
            renderA4PreviewAndPrintDom();
            syncMobileDualPaneVisibility();
            setStatus('Chế độ Ghép 2 Mặt Giấy Tờ / CCCD trên A4 — Chuẩn tỷ lệ thực 1:1 milimet.');
        }
    }

    /* =========================================================================
       3. MULTI-FORMAT HIGH-DPI DECODER (FAST createImageBitmap + HEIC + PDF)
       ========================================================================= */

    function getMaxWorkingPixels() {
        // Protect iOS WebKit canvas memory ceiling while preserving true 300 DPI A4 sharpness
        return appState.device.platform === 'ios' ? 2560 : 3100;
    }

    async function decodeFileToCanvases(file, allPages = true) {
        const ext = ((file.name || '').split('.').pop() || '').toLowerCase();
        let blob = file;

        if (['docx', 'xlsx', 'xls', 'csv', 'txt'].includes(ext) && window.PdfToolbox) {
            setStatus(`Đang chuyển đổi tệp văn phòng (${file.name}) sang trang A4...`, 'busy');
            return await PdfToolbox.convertOfficeFileToCanvases(file);
        }

        if (ext === 'heic' || ext === 'heif' || file.type === 'image/heic' || file.type === 'image/heif') {
            setStatus(`Đang giải mã ảnh iPhone HEIC (${file.name})...`, 'busy');
            if (typeof heic2any === 'undefined') {
                throw new Error('Thư viện đọc HEIC chưa sẵn sàng.');
            }
            const converted = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.95 });
            blob = Array.isArray(converted) ? converted[0] : converted;
        }

        if (ext === 'pdf' || file.type === 'application/pdf') {
            setStatus(`Đang tách trang PDF độ nét cao (${file.name})...`, 'busy');
            if (typeof pdfjsLib === 'undefined') {
                throw new Error('Thư viện đọc PDF chưa sẵn sàng.');
            }
            const arrBuf = await file.arrayBuffer();
            const pdf = await pdfjsLib.getDocument({ data: arrBuf }).promise;
            const total = allPages ? pdf.numPages : 1;
            const results = [];

            for (let p = 1; p <= total; p++) {
                const page = await pdf.getPage(p);
                const viewport = page.getViewport({ scale: 2.8 });
                const canvas = document.createElement('canvas');
                canvas.width = Math.round(viewport.width);
                canvas.height = Math.round(viewport.height);
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                await page.render({ canvasContext: ctx, viewport }).promise;
                results.push({
                    canvas,
                    name: total > 1 ? `${file.name} - Trang ${p}` : file.name,
                    isFromPdf: true
                });
            }
            return results;
        }

        // Hardware-accelerated off-thread image decode via createImageBitmap with Image() fallback
        if (typeof createImageBitmap === 'function') {
            try {
                const bmp = await createImageBitmap(blob);
                let w = bmp.width;
                let h = bmp.height;
                const maxDim = getMaxWorkingPixels();
                if (w > maxDim || h > maxDim) {
                    const ratio = Math.min(maxDim / w, maxDim / h);
                    w = Math.round(w * ratio);
                    h = Math.round(h * ratio);
                }
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(bmp, 0, 0, w, h);
                if (typeof bmp.close === 'function') bmp.close();
                return [{ canvas, name: file.name || 'Trang quet Camera.jpg', isFromPdf: false }];
            } catch (_) {
                // Fall through to standard HTMLImageElement decode
            }
        }

        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(blob);
            const img = new Image();
            img.onload = () => {
                URL.revokeObjectURL(url);
                let w = img.naturalWidth || img.width;
                let h = img.naturalHeight || img.height;
                const maxDim = getMaxWorkingPixels();
                if (w > maxDim || h > maxDim) {
                    const ratio = Math.min(maxDim / w, maxDim / h);
                    w = Math.round(w * ratio);
                    h = Math.round(h * ratio);
                }
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(img, 0, 0, w, h);
                resolve([{ canvas, name: file.name || 'Trang quet Camera.jpg', isFromPdf: false }]);
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                reject(new Error('Không thể giải mã tệp hình ảnh này.'));
            };
            img.src = url;
        });
    }

    function cloneCanvas(src) {
        const c = document.createElement('canvas');
        c.width = src.width;
        c.height = src.height;
        c.getContext('2d').drawImage(src, 0, 0);
        return c;
    }

    function buildPreviewProxyCanvas(srcCanvas, maxProxyDim = 920) {
        if (!srcCanvas) return null;
        const sw = srcCanvas.width;
        const sh = srcCanvas.height;
        if (Math.max(sw, sh) <= maxProxyDim) return srcCanvas;
        const sc = maxProxyDim / Math.max(sw, sh);
        const pw = Math.max(120, Math.round(sw * sc));
        const ph = Math.max(120, Math.round(sh * sc));
        const proxy = document.createElement('canvas');
        proxy.width = pw;
        proxy.height = ph;
        const ctx = proxy.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'medium';
        ctx.drawImage(srcCanvas, 0, 0, pw, ph);
        return proxy;
    }

    function rotateCanvas90(src, angleDeg) {
        const c = document.createElement('canvas');
        c.width = src.height;
        c.height = src.width;
        const ctx = c.getContext('2d');
        ctx.translate(c.width * 0.5, c.height * 0.5);
        ctx.rotate((angleDeg * Math.PI) / 180);
        ctx.drawImage(src, -src.width * 0.5, -src.height * 0.5);
        return c;
    }

    /* =========================================================================
       4. MODE 1: SMART A4 DOCUMENT SCANNER (AI 4-POINT + NON-DISTORTING FLATTEN)
       ========================================================================= */

    function setupA4Dropzone() {
        const dz = document.getElementById('a4Dropzone');
        if (!dz) return;
        dz.addEventListener('dragover', (e) => {
            e.preventDefault();
            dz.classList.add('drag-over');
        });
        dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
        dz.addEventListener('drop', async (e) => {
            e.preventDefault();
            dz.classList.remove('drag-over');
            const files = Array.from(e.dataTransfer.files || []);
            if (files.length) await ingestA4Files(files);
        });
    }

    async function handleA4FilesUpload(event) {
        const files = Array.from(event.target.files || []);
        if (files.length) await ingestA4Files(files);
        event.target.value = '';
    }

    async function ingestA4Files(files) {
        setStatus(`AI đang trích xuất tài liệu, bắt 4 góc và khôi phục độ nét ${files.length} tệp...`, 'busy');
        let added = 0;

        for (const file of files) {
            try {
                const decodedPages = await decodeFileToCanvases(file, true);
                for (const item of decodedPages) {
                    addA4ScannedPage(item.canvas, item.name, item.isFromPdf);
                    added++;
                }
            } catch (err) {
                console.error(err);
                showToast('Lỗi đọc tệp: ' + err.message);
            }
        }

        if (added > 0) {
            refreshAutoTimestampFilename('a4', false);
        }

        renderMultiPagesGrid();
        syncActiveA4StageUI();

        if (added > 0) {
            if (appState.mode !== 'a4') switchAppMode('a4');
            switchMainNav('studio');
            setStatus(`Đã trích xuất & khôi phục rõ nét thành công ${added} trang tài liệu A4.`);
            showToast(`✓ AI đã trích xuất & cân bằng sáng tối ${added} trang!`);
            consumePendingPostImportAction();
        }
    }

    function addA4ScannedPage(canvas, name, isFromPdf = false) {
        const autoScan = document.getElementById('toggleAutoScan').checked;
        const globalBg = document.getElementById('mpGlobalBgMode').value || 'clear_natural';
        const maxEdge = getMaxWorkingPixels();

        const raw = cloneCanvas(canvas);
        let corners;
        let confidence = 0;
        let paperType = 'a4';
        let aspectMode = 'a4_auto';

        if (autoScan && !isFromPdf) {
            const aiRes = VisionAI.detectDocumentQuadCanvas(raw, { padPct: -0.95, modeHint: 'a4_auto' });
            corners = aiRes.corners;
            confidence = aiRes.confidence;
            paperType = aiRes.detectedPaperType;
        } else {
            corners = [
                { x: 0, y: 0 },
                { x: raw.width - 1, y: 0 },
                { x: raw.width - 1, y: raw.height - 1 },
                { x: 0, y: raw.height - 1 }
            ];
            confidence = isFromPdf ? 1.0 : 0.0;
        }

        const pageObj = {
            id: 'a4_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
            name: (name || 'Trang A4').replace(/_+/g, ' '),
            originalCanvas: cloneCanvas(raw),
            rawCanvas: raw,
            warpedCanvas: null,
            _proxyCanvas: null,
            processedCanvas: null,
            beforeDataUrl: '',
            dataUrl: '',
            corners,
            aiConfidence: confidence,
            paperType,
            aspectMode,
            fineRotate: 0,
            bgMode: autoScan ? globalBg : 'original',
            brightness: 0,
            contrast: 0,
            omniFix: {
                removeShadowsAndGlare: false,
                removeCreasesAndStains: false,
                removeFingerOcclusion: autoScan && !isFromPdf,
                removeBleedThrough: false,
                removeScreenMoire: false,
                removeHandwriting: false
            },
            ocrResult: null,
            ocrText: '',
            maxEdge
        };

        warpAndDeskewA4Page(pageObj, autoScan && !isFromPdf);
        reprocessA4PageEnhancement(pageObj);
        refreshAutoTimestampFilename('a4', false);

        appState.multiPages.push(pageObj);
        appState.selectedPageId = pageObj.id;
        return pageObj;
    }

    function warpAndDeskewA4Page(pageObj, runAutoContentDeskew = true) {
        const hint = pageObj.aspectMode === 'free_3d' ? 'freeform' : pageObj.aspectMode;
        const aspectInfo = VisionAI.recover3DAspectRatio(
            pageObj.corners,
            pageObj.rawCanvas.width,
            pageObj.rawCanvas.height,
            hint,
            pageObj.maxEdge || getMaxWorkingPixels()
        );

        pageObj.paperType = aspectInfo.paperType;
        pageObj.warpedCanvas = VisionAI.warpPerspectiveCanvas(
            pageObj.rawCanvas,
            pageObj.corners,
            aspectInfo.targetW,
            aspectInfo.targetH,
            true
        );
        pageObj._proxyCanvas = buildPreviewProxyCanvas(pageObj.warpedCanvas, 920);
        pageObj.beforeDataUrl = pageObj.warpedCanvas.toDataURL('image/jpeg', 0.90);

        if (runAutoContentDeskew) {
            pageObj.fineRotate = VisionAI.detectTextDeskewCanvas(pageObj.warpedCanvas, 5.5);
        }
    }

    function reprocessA4PageEnhancement(pageObj, fastPreviewOnly = false) {
        if (fastPreviewOnly) {
            const proxySrc = pageObj._proxyCanvas || (pageObj._proxyCanvas = buildPreviewProxyCanvas(pageObj.warpedCanvas, 920));
            const fastCanvas = VisionAI.enhanceDocumentCanvas(proxySrc, {
                fineRotate: pageObj.fineRotate,
                bgMode: pageObj.bgMode,
                brightness: pageObj.brightness,
                contrast: pageObj.contrast,
                omniFix: pageObj.omniFix
            });
            return fastCanvas.toDataURL('image/jpeg', 0.86);
        }
        pageObj.processedCanvas = VisionAI.enhanceDocumentCanvas(pageObj.warpedCanvas, {
            fineRotate: pageObj.fineRotate,
            bgMode: pageObj.bgMode,
            brightness: pageObj.brightness,
            contrast: pageObj.contrast,
            omniFix: pageObj.omniFix
        });
        pageObj.dataUrl = pageObj.processedCanvas.toDataURL('image/jpeg', 0.97);
        return pageObj.dataUrl;
    }

    function getSelectedA4Page() {
        if (!appState.multiPages.length) return null;
        let found = appState.multiPages.find(p => p.id === appState.selectedPageId);
        if (!found) {
            found = appState.multiPages[0];
            appState.selectedPageId = found.id;
        }
        return found;
    }

    function selectA4Page(id) {
        appState.selectedPageId = id;
        renderMultiPagesGrid();
        syncActiveA4StageUI();
    }

    function syncActiveA4StageUI() {
        const panel = document.getElementById('a4ActiveStagePanel');
        const chip = document.getElementById('a4ModeCountChip');
        const count = appState.multiPages.length;
        if (chip) chip.textContent = `${count} trang A4`;
        updateCleanNameHints(false);

        const page = getSelectedA4Page();
        if (!page) {
            if (panel) panel.classList.add('hidden');
            return;
        }

        panel.classList.remove('hidden');
        const idx = appState.multiPages.indexOf(page) + 1;
        document.getElementById('a4ActivePageTitle').textContent = `Trang ${idx}/${count} — ${page.name}`;
        document.getElementById('a4ActivePreviewImg').src = page.dataUrl;

        const beforeImg = document.getElementById('compareBeforeImg');
        if (beforeImg) {
            beforeImg.src = page.beforeDataUrl || page.warpedCanvas?.toDataURL('image/jpeg', 0.85) || page.dataUrl;
        }

        const w = page.processedCanvas.width;
        const h = page.processedCanvas.height;
        const isStdA4 = page.paperType === 'a4';
        const skewTxt = Math.abs(page.fineRotate) > 0.04 ? ` • Căn chữ ${page.fineRotate > 0 ? '+' : ''}${page.fineRotate}°` : '';
        const sigTxt = appState.signatures.length ? ` • ✍ ${appState.signatures.length} chữ ký` : '';
        const aiTxt = page.aiConfidence > 0.35
            ? `AI Bắt 4 Điểm (${Math.round(page.aiConfidence * 100)}%)`
            : 'Khung trang đầy đủ';
        document.getElementById('a4AiBadge').textContent =
            `${aiTxt} • ${isStdA4 ? 'Chuẩn A4 Không Méo' : 'Tỷ lệ 3D chuẩn'} (${w}×${h}px)${skewTxt}${sigTxt}`;

        document.getElementById('a4PageAspectMode').value = page.aspectMode;
        document.getElementById('a4PageBgMode').value = page.bgMode;
        document.getElementById('a4FineRotSlider').value = page.fineRotate;
        document.getElementById('a4FineRotNum').value = Number(page.fineRotate).toFixed(2);
        document.getElementById('a4BrightSlider').value = page.brightness;
        document.getElementById('a4BrightVal').textContent = page.brightness;
        document.getElementById('a4ContrastSlider').value = page.contrast;
        document.getElementById('a4ContrastVal').textContent = page.contrast;

        // Sync OmniFix 6-layer checkboxes
        const omni = page.omniFix || {};
        const mapOmni = [
            ['chkOmniGlare', 'pillOmniGlare', 'removeShadowsAndGlare'],
            ['chkOmniCreases', 'pillOmniCreases', 'removeCreasesAndStains'],
            ['chkOmniFinger', 'pillOmniFinger', 'removeFingerOcclusion'],
            ['chkOmniBleed', 'pillOmniBleed', 'removeBleedThrough'],
            ['chkOmniMoire', 'pillOmniMoire', 'removeScreenMoire'],
            ['chkOmniHandwriting', 'pillOmniHandwriting', 'removeHandwriting']
        ];
        for (const [chkId, pillId, field] of mapOmni) {
            const chk = document.getElementById(chkId);
            const pill = document.getElementById(pillId);
            const on = Boolean(omni[field]);
            if (chk) chk.checked = on;
            if (pill) pill.classList.toggle('active', on);
        }
    }

    function openSelectedA4CropModal() {
        const page = getSelectedA4Page();
        if (page) openMultiPageCropModal(page.id);
    }

    function autoRedetectSelectedA4() {
        const page = getSelectedA4Page();
        if (!page) return;
        const aiRes = VisionAI.detectDocumentQuadCanvas(page.rawCanvas, { padPct: -0.7, modeHint: page.aspectMode });
        page.corners = aiRes.corners;
        page.aiConfidence = aiRes.confidence;
        warpAndDeskewA4Page(page, true);
        reprocessA4PageEnhancement(page);
        refreshAutoTimestampFilename('a4', false);
        renderMultiPagesGrid();
        syncActiveA4StageUI();
        showToast('AI đã bắt lại 4 điểm góc & làm phẳng trang A4!');
    }

    function autoDeskewSelectedA4() {
        const page = getSelectedA4Page();
        if (!page) return;
        page.fineRotate = VisionAI.detectTextDeskewCanvas(page.warpedCanvas, 8.0);
        reprocessA4PageEnhancement(page);
        refreshAutoTimestampFilename('a4', false);
        renderMultiPagesGrid();
        syncActiveA4StageUI();
        showToast(`Đã căn thẳng hàng dòng chữ (${page.fineRotate > 0 ? '+' : ''}${page.fineRotate}°)`);
    }

    function rotateSelectedA4(deg) {
        const page = getSelectedA4Page();
        if (page) rotateMultiPage(page.id, deg);
    }

    function restoreSelectedA4() {
        const page = getSelectedA4Page();
        if (!page) return;
        page.rawCanvas = cloneCanvas(page.originalCanvas);
        page.corners = [
            { x: 0, y: 0 },
            { x: page.rawCanvas.width - 1, y: 0 },
            { x: page.rawCanvas.width - 1, y: page.rawCanvas.height - 1 },
            { x: 0, y: page.rawCanvas.height - 1 }
        ];
        page.fineRotate = 0;
        page.brightness = 0;
        page.contrast = 0;
        page.bgMode = 'original';
        page.aiConfidence = 0;
        warpAndDeskewA4Page(page, false);
        reprocessA4PageEnhancement(page);
        refreshAutoTimestampFilename('a4', false);
        renderMultiPagesGrid();
        syncActiveA4StageUI();
        showToast('Đã khôi phục ảnh gốc của trang!');
    }

    function onSelectedA4AspectChange(mode) {
        const page = getSelectedA4Page();
        if (!page) return;
        page.aspectMode = mode;
        warpAndDeskewA4Page(page, false);
        reprocessA4PageEnhancement(page);
        refreshAutoTimestampFilename('a4', false);
        renderMultiPagesGrid();
        syncActiveA4StageUI();
    }

    function onSelectedA4FilterChange(bgMode) {
        const page = getSelectedA4Page();
        if (!page) return;
        page.bgMode = bgMode;
        reprocessA4PageEnhancement(page);
        refreshAutoTimestampFilename('a4', false);
        const btn = document.getElementById('btnQuickPrintCrispA4');
        if (btn) btn.classList.toggle('btn-teal', bgMode === 'print_crisp');
        renderMultiPagesGrid();
        syncActiveA4StageUI();
    }

    let _a4SliderRaf = 0;
    let _a4SliderCommitTimer = null;

    function flushA4SliderFullCommit() {
        if (_a4SliderRaf) {
            cancelAnimationFrame(_a4SliderRaf);
            _a4SliderRaf = 0;
        }
        clearTimeout(_a4SliderCommitTimer);
        _a4SliderCommitTimer = null;
        const page = getSelectedA4Page();
        if (!page) return;
        reprocessA4PageEnhancement(page, false);
        const prevImg = document.getElementById('a4ActivePreviewImg');
        if (prevImg) prevImg.src = page.dataUrl;
        refreshAutoTimestampFilename('a4', false);
        renderMultiPagesGrid();
    }

    function scheduleA4FastPreviewAndCommit() {
        if (!_a4SliderRaf) {
            _a4SliderRaf = requestAnimationFrame(() => {
                _a4SliderRaf = 0;
                const page = getSelectedA4Page();
                if (!page) return;
                const fastUrl = reprocessA4PageEnhancement(page, true);
                const prevImg = document.getElementById('a4ActivePreviewImg');
                if (prevImg) prevImg.src = fastUrl;
            });
        }
        clearTimeout(_a4SliderCommitTimer);
        _a4SliderCommitTimer = setTimeout(flushA4SliderFullCommit, 115);
    }

    function commitSelectedA4Slider() {
        flushA4SliderFullCommit();
    }

    function onSelectedA4FineRotate(val) {
        const page = getSelectedA4Page();
        if (!page) return;
        const num = Math.max(-15, Math.min(15, parseFloat(val) || 0));
        page.fineRotate = num;
        document.getElementById('a4FineRotSlider').value = num;
        document.getElementById('a4FineRotNum').value = num.toFixed(2);
        scheduleA4FastPreviewAndCommit();
    }

    function onSelectedA4Sliders(isCommit = false) {
        const page = getSelectedA4Page();
        if (!page) return;
        page.brightness = parseInt(document.getElementById('a4BrightSlider').value, 10) || 0;
        page.contrast = parseInt(document.getElementById('a4ContrastSlider').value, 10) || 0;
        document.getElementById('a4BrightVal').textContent = page.brightness;
        document.getElementById('a4ContrastVal').textContent = page.contrast;
        if (isCommit === true) {
            flushA4SliderFullCommit();
        } else {
            scheduleA4FastPreviewAndCommit();
        }
    }

    function resetSelectedA4Slider(field) {
        const page = getSelectedA4Page();
        if (!page) return;
        page[field] = 0;
        reprocessA4PageEnhancement(page, false);
        refreshAutoTimestampFilename('a4', false);
        syncActiveA4StageUI();
        renderMultiPagesGrid();
    }

    function renderMultiPagesGrid() {
        const container = document.getElementById('mpPagesContainer');
        const badge = document.getElementById('mpCountBadge');
        if (badge) badge.textContent = appState.multiPages.length;
        syncDocsActiveSessionBanner();
        if (!container) return;

        if (!appState.multiPages.length) {
            container.innerHTML = `
                <div style="grid-column:1/-1; text-align:center; padding:26px 14px; color:var(--text-muted); font-size:12.5px; background:var(--lg-fill-well); border-radius:14px; border:1px dashed var(--lg-border-outer);">
                    Chưa có trang tài liệu nào. Hãy bấm <strong>Quét Camera AI</strong> hoặc chọn ảnh / tệp PDF ở trên để bắt đầu.
                </div>
            `;
            return;
        }

        container.innerHTML = appState.multiPages.map((p, idx) => `
            <div class="mp-page-card ${p.id === appState.selectedPageId ? 'selected' : ''}" onclick="selectA4Page('${p.id}')">
                <div class="mp-card-head">
                    <span class="mp-page-num">Trang ${idx + 1}</span>
                    <span class="mp-page-name" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</span>
                </div>
                <div class="mp-thumb-wrap">
                    <img src="${p.dataUrl}" alt="Trang ${idx + 1}">
                </div>
                <div class="mp-card-actions" onclick="event.stopPropagation()">
                    <button class="icon-btn" title="Đưa lên trước" onclick="moveMultiPage(${idx}, -1)" ${idx === 0 ? 'disabled' : ''}>↑</button>
                    <button class="icon-btn" title="Đưa xuống sau" onclick="moveMultiPage(${idx}, 1)" ${idx === appState.multiPages.length - 1 ? 'disabled' : ''}>↓</button>
                    <button class="icon-btn" title="Xoay phải 90°" onclick="rotateMultiPage('${p.id}', 90)">↻</button>
                    <button class="icon-btn" title="Chỉnh 4 góc" onclick="openMultiPageCropModal('${p.id}')">4 góc</button>
                    <button class="icon-btn ${p.bgMode === 'white_bg' ? 'active-clean' : ''}" title="Bật/tắt làm phẳng trắng" onclick="toggleMultiPageWhiteBg('${p.id}')">Phẳng</button>
                    <button class="icon-btn danger" title="Xóa trang" onclick="deleteMultiPage('${p.id}')">✕</button>
                </div>
            </div>
        `).join('');
    }

    function escapeHtml(str) {
        return String(str).replace(/[&<>"']/g, m => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[m]));
    }

    function moveMultiPage(idx, dir) {
        const target = idx + dir;
        if (target < 0 || target >= appState.multiPages.length) return;
        const tmp = appState.multiPages[idx];
        appState.multiPages[idx] = appState.multiPages[target];
        appState.multiPages[target] = tmp;
        renderMultiPagesGrid();
        syncActiveA4StageUI();
    }

    function rotateMultiPage(id, deg) {
        const p = appState.multiPages.find(x => x.id === id);
        if (!p) return;
        p.rawCanvas = rotateCanvas90(p.rawCanvas, deg);
        const aiRes = VisionAI.detectDocumentQuadCanvas(p.rawCanvas, { padPct: 0, modeHint: p.aspectMode });
        p.corners = aiRes.detected ? aiRes.corners : [
            { x: 0, y: 0 },
            { x: p.rawCanvas.width - 1, y: 0 },
            { x: p.rawCanvas.width - 1, y: p.rawCanvas.height - 1 },
            { x: 0, y: p.rawCanvas.height - 1 }
        ];
        warpAndDeskewA4Page(p, false);
        reprocessA4PageEnhancement(p);
        renderMultiPagesGrid();
        syncActiveA4StageUI();
    }

    function toggleMultiPageWhiteBg(id) {
        const p = appState.multiPages.find(x => x.id === id);
        if (!p) return;
        p.bgMode = p.bgMode === 'white_bg' ? 'original' : 'white_bg';
        reprocessA4PageEnhancement(p);
        renderMultiPagesGrid();
        syncActiveA4StageUI();
    }

    function deleteMultiPage(id) {
        appState.multiPages = appState.multiPages.filter(x => x.id !== id);
        if (appState.selectedPageId === id) {
            appState.selectedPageId = appState.multiPages.length ? appState.multiPages[0].id : null;
        }
        renderMultiPagesGrid();
        syncActiveA4StageUI();
        setStatus('Đã xóa 1 trang khỏi hồ sơ.');
    }

    function clearAllMultiPages() {
        appState.multiPages = [];
        appState.selectedPageId = null;
        renderMultiPagesGrid();
        syncActiveA4StageUI();
        setStatus('Đã xóa toàn bộ danh sách trang.');
    }

    function cleanAllMultiPages() {
        if (!appState.multiPages.length) return;
        setStatus('AI đang làm rõ nét tự nhiên (sáng nhẹ chống lóa) cho tất cả các trang...', 'busy');
        setTimeout(() => {
            appState.multiPages.forEach(p => {
                p.bgMode = 'clear_natural';
                reprocessA4PageEnhancement(p);
            });
            renderMultiPagesGrid();
            syncActiveA4StageUI();
            setStatus(`Đã làm rõ nét tự nhiên toàn bộ ${appState.multiPages.length} trang.`);
            showToast('Đã làm rõ nét tự nhiên tất cả các trang!');
        }, 25);
    }

    function applyGlobalFilterToAllMultiPages() {
        if (!appState.multiPages.length) return;
        const mode = document.getElementById('mpGlobalBgMode').value;
        setStatus(`Đang áp dụng chế độ lọc cho toàn bộ ${appState.multiPages.length} trang...`, 'busy');
        setTimeout(() => {
            appState.multiPages.forEach(p => {
                p.bgMode = mode;
                reprocessA4PageEnhancement(p);
            });
            renderMultiPagesGrid();
            syncActiveA4StageUI();
            setStatus(`Đã áp dụng lọc nền đồng loạt cho ${appState.multiPages.length} trang.`);
            showToast('Đã cập nhật toàn bộ trang!');
        }, 25);
    }

    /* =========================================================================
       5. MODE 2: DUAL-SIDE ID / CCCD 1:1 MILLIMETER WORKFLOW + AUTO FRONT/BACK AI
       ========================================================================= */

    function rotateCanvas180(src) {
        const c = document.createElement('canvas');
        c.width = src.width;
        c.height = src.height;
        const ctx = c.getContext('2d');
        ctx.translate(c.width, c.height);
        ctx.rotate(Math.PI);
        ctx.drawImage(src, 0, 0);
        return c;
    }

    function isCccdAutoClassifyEnabled() {
        const chk = document.getElementById('chkAutoDetectCccdSide');
        return (!chk || chk.checked) && appState.config.preset !== 'full_a4_single';
    }

    function selectActiveStage(side, event) {
        appState.activeStage = side;
        document.getElementById('stage_front').classList.toggle('active-paste-target', side === 'front');
        document.getElementById('stage_back').classList.toggle('active-paste-target', side === 'back');

        if (!appState[side].rawCanvas && event && event.target.closest('.image-stage')) {
            document.getElementById('fileInput_' + side).click();
        }
    }

    function getTargetCardPixelSize() {
        const aspect = appState.config.widthMm / Math.max(10, appState.config.heightMm);
        if (aspect >= 1) {
            const baseW = 1600;
            return { w: baseW, h: Math.max(300, Math.min(2600, Math.round(baseW / aspect))) };
        }
        const baseH = 2200;
        return { w: Math.max(300, Math.min(2200, Math.round(baseH * aspect))), h: baseH };
    }

    function rotateQuadPoints90(corners, srcW, srcH, deltaDeg) {
        if (!Array.isArray(corners)) return corners;
        const pts = corners.map(pt => {
            if (deltaDeg === -90 || deltaDeg === 270) {
                return { x: pt.y, y: Math.max(0, srcW - 1 - pt.x) };
            }
            if (deltaDeg === 90) {
                return { x: Math.max(0, srcH - 1 - pt.y), y: pt.x };
            }
            if (deltaDeg === 180 || deltaDeg === -180) {
                return { x: Math.max(0, srcW - 1 - pt.x), y: Math.max(0, srcH - 1 - pt.y) };
            }
            return { x: pt.x, y: pt.y };
        });
        return VisionAI.orderQuadCornersClockwise(pts);
    }

    function prepareAndDewarpDualCard(canvas, options = {}) {
        const autoScan = Boolean(document.getElementById('toggleAutoScan')?.checked);
        let prepared = cloneCanvas(canvas);
        let corners;
        let detected = false;

        if (autoScan) {
            const aiRes = VisionAI.detectDocumentQuadCanvas(prepared, {
                padPct: appState.config.marginPadPct,
                modeHint: 'card'
            });
            corners = aiRes.corners;
            detected = Boolean(aiRes.detected);
        } else {
            corners = [
                { x: 0, y: 0 },
                { x: prepared.width - 1, y: 0 },
                { x: prepared.width - 1, y: prepared.height - 1 },
                { x: 0, y: prepared.height - 1 }
            ];
            detected = Boolean(options.guideRect);
        }

        const { w, h } = getTargetCardPixelSize();
        const warpRes = VisionAI.warpCardQuadTrueAspectCanvas(prepared, corners, w, h, {
            isDetected: detected,
            guideRect: options.guideRect || null,
            useBicubic: true
        });
        let warped = warpRes.canvas;
        corners = warpRes.effectiveCorners || corners;

        // If the physical card itself lay vertically in the photo and was rotated -90° into landscape,
        // rotate prepared + corners identically so manual 4-corner crop modal stays 100% aligned!
        if (warpRes.rotated90 === -90) {
            const origW = prepared.width, origH = prepared.height;
            prepared = rotateCanvas90(prepared, -90);
            corners = rotateQuadPoints90(corners, origW, origH, -90);
        }

        // AI Precision Residual Border Shaver: automatically trims any dark/contrasting desk margin slivers left on edges
        if (autoScan && VisionAI.trimCardResidualBorderCanvas && (detected || warpRes.mode === 'guide_roi' || warpRes.mode.startsWith('precropped'))) {
            VisionAI.trimCardResidualBorderCanvas(warped, 0.028);
        }

        let classify = VisionAI.classifyCccdSideCanvas ? VisionAI.classifyCccdSideCanvas(warped) : null;

        // If AI detects the CCCD was photographed upside-down (180°), automatically upright both source & warped card
        if (classify && classify.needsRotate180) {
            const rw = prepared.width, rh = prepared.height;
            prepared = rotateCanvas180(prepared);
            corners = rotateQuadPoints90(corners, rw, rh, 180);
            warped = rotateCanvas180(warped);
            classify = VisionAI.classifyCccdSideCanvas(warped);
        }

        const fineRotate = (autoScan && (detected || warpRes.mode === 'guide_roi' || warpRes.mode.startsWith('precropped')))
            ? VisionAI.detectTextDeskewCanvas(warped, 6.0)
            : 0;
        return { prepared, corners, warped, fineRotate, classify, detected: detected || warpRes.mode === 'guide_roi' };
    }

    function commitPreparedCardToSlot(side, prep, filename = '', customBadgeLabel = '') {
        const slot = appState[side];
        const autoScan = Boolean(document.getElementById('toggleAutoScan')?.checked);
        slot.originalCanvas = cloneCanvas(prep.prepared);
        slot.rawCanvas = cloneCanvas(prep.prepared);
        slot.corners = prep.corners;
        slot.quadDetected = Boolean(prep.detected);
        slot.warpedCanvas = prep.warped;
        slot.filename = (filename || '').replace(/_+/g, ' ');
        slot.detectedLabel = customBadgeLabel || '';
        slot.classifyScore = Number(prep.classify?.score ?? 0);
        slot.classifyObj = prep.classify || null;
        slot.fineRotate = prep.fineRotate;
        slot.brightness = 0;
        slot.contrast = 0;
        if (autoScan) {
            slot.bgMode = document.getElementById('bgMode_' + side)?.value || 'clear_natural';
        }
        syncSlotControlsUI(side);
        reprocessSlotAndRender(side);
    }

    function moveDualSlotContent(fromSide, toSide, overrideBadgeLabel = '') {
        const src = appState[fromSide];
        const dst = appState[toSide];
        if (!src || !src.warpedCanvas) return;
        dst.originalCanvas = src.originalCanvas ? cloneCanvas(src.originalCanvas) : null;
        dst.rawCanvas = src.rawCanvas ? cloneCanvas(src.rawCanvas) : null;
        dst.corners = src.corners ? src.corners.map(p => ({ x: p.x, y: p.y })) : null;
        dst.quadDetected = src.quadDetected;
        dst.warpedCanvas = cloneCanvas(src.warpedCanvas);
        dst.filename = src.filename;
        dst.detectedLabel = overrideBadgeLabel || src.detectedLabel;
        dst.classifyScore = src.classifyScore;
        dst.classifyObj = src.classifyObj;
        dst.fineRotate = src.fineRotate;
        dst.bgMode = src.bgMode;
        dst.brightness = src.brightness;
        dst.contrast = src.contrast;
        syncSlotControlsUI(toSide);
        reprocessSlotAndRender(toSide);
    }

    function getNextSmartDualTargetSide(preferredSide = 'front') {
        const hasFront = Boolean(appState.front.processedCanvas);
        const hasBack = Boolean(appState.back.processedCanvas);
        if (hasFront && !hasBack) return 'back';
        if (!hasFront && hasBack) return 'front';
        return preferredSide === 'back' ? 'back' : 'front';
    }

    function loadCanvasIntoSlot(side, canvas, filename = '', options = {}) {
        const prep = prepareAndDewarpDualCard(canvas, options);
        const label = (isCccdAutoClassifyEnabled() && prep.classify && (prep.classify.confidence >= 0.50 || Math.abs(prep.classify.score) >= 5))
            ? prep.classify.summaryLabel
            : '';
        commitPreparedCardToSlot(side, prep, filename, label);
    }

    /**
     * Smart Single-Side-at-a-Time (scan từng mặt 1) & Auto-Classification CCCD Router:
     * - Recognizes Mặt Trước (Ảnh đại diện / Mã QR / Quốc huy) vs Mặt Sau (Chip SIM đồng / Mộc đỏ, đen / Dải mã vạch, MRZ).
     * - When scanning 1 side at a time (e.g. Mặt 1 first, then Mặt 2 second), NEVER overwrites the already-scanned 1st side
     *   while the other slot is empty, and cross-ranks both cards' landmark scores so Front & Back always land in exact slots!
     */
    function ingestAndAutoRouteCccdCanvas(canvas, filename = '', preferredSide = 'front', options = {}) {
        const prep = prepareAndDewarpDualCard(canvas, options);
        const hasFront = Boolean(appState.front.processedCanvas);
        const hasBack = Boolean(appState.back.processedCanvas);
        const autoClassify = isCccdAutoClassifyEnabled() && Boolean(prep.classify);
        const newScore = Number(prep.classify?.score ?? 0);
        const f = prep.classify?.features || {};
        const hasAnyLandmark = Boolean(
            f.hasPortrait || f.hasQrCode || f.hasEmblem ||
            f.hasSimChip || f.hasRedStamp || f.hasBlackStamp || f.hasMrz
        );

        let targetSide = preferredSide === 'back' ? 'back' : 'front';
        let label = '';
        let swappedExisting = false;

        if (!hasFront && !hasBack) {
            // 1st scanned card: classify immediately into Front or Back if landmarks or net score are present
            if (autoClassify && (hasAnyLandmark || Math.abs(newScore) >= 4)) {
                targetSide = prep.classify.side;
                label = prep.classify.summaryLabel;
            }
        } else if (hasFront !== hasBack && !options.forceOverwriteSide) {
            // 2nd card scanned one-by-one: guarantee BOTH slots get populated and cross-rank Front vs Back accurately!
            const occupiedSide = hasFront ? 'front' : 'back';
            const emptySide = hasFront ? 'back' : 'front';

            if (autoClassify) {
                const existingScore = Number(appState[occupiedSide].classifyScore ?? (occupiedSide === 'front' ? 6 : -6));
                if (occupiedSide === 'front') {
                    // Existing card is in Front. Only move existing Front -> Back if the new card is significantly MORE Front-like!
                    if (newScore > existingScore + 8 && prep.classify.side === 'front') {
                        const movedLbl = appState.front.classifyObj?.side === 'back'
                            ? appState.front.classifyObj.summaryLabel
                            : 'Mặt Sau CCCD';
                        moveDualSlotContent('front', 'back', movedLbl);
                        targetSide = 'front';
                        label = prep.classify.summaryLabel || 'Mặt Trước CCCD';
                        swappedExisting = true;
                    } else {
                        targetSide = 'back';
                        label = prep.classify.side === 'back' ? prep.classify.summaryLabel : 'Mặt Sau CCCD';
                    }
                } else {
                    // Existing card is in Back. Only move existing Back -> Front if the new card is significantly MORE Back-like!
                    if (newScore < existingScore - 8 && prep.classify.side === 'back') {
                        const movedLbl = appState.back.classifyObj?.side === 'front'
                            ? appState.back.classifyObj.summaryLabel
                            : 'Mặt Trước CCCD';
                        moveDualSlotContent('back', 'front', movedLbl);
                        targetSide = 'back';
                        label = prep.classify.summaryLabel || 'Mặt Sau CCCD';
                        swappedExisting = true;
                    } else {
                        targetSide = 'front';
                        label = prep.classify.side === 'front' ? prep.classify.summaryLabel : 'Mặt Trước CCCD';
                    }
                }
            } else {
                targetSide = emptySide;
            }
        } else {
            // Both slots already occupied (or explicit slot overwrite requested)
            if (autoClassify && !options.forceOverwriteSide && (hasAnyLandmark || Math.abs(newScore) >= 6)) {
                targetSide = prep.classify.side;
                label = prep.classify.summaryLabel;
            } else if (autoClassify && prep.classify) {
                label = prep.classify.summaryLabel;
            }
        }

        commitPreparedCardToSlot(targetSide, prep, filename, label);
        appState.activeStage = targetSide;
        document.getElementById('stage_front')?.classList.toggle('active-paste-target', targetSide === 'front');
        document.getElementById('stage_back')?.classList.toggle('active-paste-target', targetSide === 'back');
        if (appState.device.effectiveLayout === 'mobile') {
            const bothReady = Boolean(appState.front.processedCanvas && appState.back.processedCanvas);
            switchMobileDualPane(bothReady ? 'preview' : targetSide);
        }
        return { targetSide, classify: prep.classify, label, swappedExisting };
    }

    function reprocessSlotAndRender(side, fastPreviewOnly = false) {
        const slot = appState[side];
        if (!slot.warpedCanvas) {
            clearSlotCanvasUI(side);
            renderA4PreviewAndPrintDom();
            return;
        }

        if (fastPreviewOnly) {
            const proxySrc = buildPreviewProxyCanvas(slot.warpedCanvas, 720);
            const fastProc = VisionAI.enhanceDocumentCanvas(proxySrc, {
                fineRotate: slot.fineRotate,
                bgMode: slot.bgMode,
                brightness: slot.brightness,
                contrast: slot.contrast,
                surfaceHint: 'card'
            });
            const canvas = document.getElementById('canvas_' + side);
            if (canvas) {
                canvas.width = fastProc.width;
                canvas.height = fastProc.height;
                canvas.getContext('2d').drawImage(fastProc, 0, 0);
                canvas.style.display = 'block';
            }
            return;
        }

        slot.processedCanvas = VisionAI.enhanceDocumentCanvas(slot.warpedCanvas, {
            fineRotate: slot.fineRotate,
            bgMode: slot.bgMode,
            brightness: slot.brightness,
            contrast: slot.contrast,
            surfaceHint: 'card'
        });

        // Smooth 4x4 Supersampled Rounded Corners (r = 3.18 mm) — cleanly removes outer dark desk corner triangles!
        if (appState.config.roundedCorners && VisionAI.applySmoothRoundedCornersCanvas) {
            const radiusPx = Math.round((3.18 / Math.max(20, appState.config.widthMm)) * slot.processedCanvas.width);
            VisionAI.applySmoothRoundedCornersCanvas(slot.processedCanvas, radiusPx);
        }

        slot.finalDataUrl = slot.processedCanvas.toDataURL('image/jpeg', 0.97);

        const canvas = document.getElementById('canvas_' + side);
        canvas.width = slot.processedCanvas.width;
        canvas.height = slot.processedCanvas.height;
        canvas.getContext('2d').drawImage(slot.processedCanvas, 0, 0);
        canvas.style.display = 'block';

        document.getElementById('placeholder_' + side).style.display = 'none';
        document.getElementById('stage_' + side).classList.add('has-image');

        const chip = document.getElementById('statusChip_' + side);
        chip.textContent = slot.detectedLabel
            ? `✓ ${slot.detectedLabel}`
            : (slot.filename ? `✓ ${slot.filename}` : '✓ Đã quét chuẩn tỷ lệ');
        chip.classList.add('loaded');

        refreshAutoTimestampFilename('dual', false);
        renderA4PreviewAndPrintDom();
    }

    function clearSlotCanvasUI(side) {
        const canvas = document.getElementById('canvas_' + side);
        if (canvas) canvas.style.display = 'none';
        const ph = document.getElementById('placeholder_' + side);
        if (ph) ph.style.display = 'flex';
        const chip = document.getElementById('statusChip_' + side);
        if (chip) {
            chip.textContent = 'Chưa nạp ảnh';
            chip.classList.remove('loaded');
        }
        syncSlotControlsUI(side);
    }

    function syncSlotControlsUI(side) {
        const slot = appState[side];
        const hasImg = !!slot.rawCanvas;

        ['btnCrop4_', 'btnTight_', 'btnDeskew_', 'btnReset_', 'btnRotL_', 'btnRotR_', 'rotSlider_', 'rotNum_', 'brightSlider_', 'contrastSlider_'].forEach(prefix => {
            const el = document.getElementById(prefix + side);
            if (el) el.disabled = !hasImg;
        });

        document.getElementById('rotSlider_' + side).value = slot.fineRotate;
        document.getElementById('rotNum_' + side).value = Number(slot.fineRotate).toFixed(1);
        document.getElementById('bgMode_' + side).value = slot.bgMode;
        document.getElementById('brightSlider_' + side).value = slot.brightness;
        document.getElementById('brightVal_' + side).textContent = slot.brightness;
        document.getElementById('contrastSlider_' + side).value = slot.contrast;
        document.getElementById('contrastVal_' + side).textContent = slot.contrast;
    }

    async function handleSingleFileUpload(event, side) {
        const file = event.target.files[0];
        if (!file) return;
        try {
            const items = await decodeFileToCanvases(file, false);
            if (items.length > 0) {
                if (items.length >= 2 && isCccdAutoClassifyEnabled()) {
                    const p1 = prepareAndDewarpDualCard(items[0].canvas);
                    const p2 = prepareAndDewarpDualCard(items[1].canvas);
                    const s1 = p1.classify ? p1.classify.score : 0;
                    const s2 = p2.classify ? p2.classify.score : 0;
                    if (s1 >= s2) {
                        commitPreparedCardToSlot('front', p1, items[0].name, p1.classify?.summaryLabel || 'Mặt Trước CCCD');
                        commitPreparedCardToSlot('back', p2, items[1].name, p2.classify?.summaryLabel || 'Mặt Sau CCCD');
                    } else {
                        commitPreparedCardToSlot('front', p2, items[1].name, p2.classify?.summaryLabel || 'Mặt Trước CCCD');
                        commitPreparedCardToSlot('back', p1, items[0].name, p1.classify?.summaryLabel || 'Mặt Sau CCCD');
                    }
                    setStatus('AI đã tự động nhận diện & xếp chuẩn Mặt Trước + Mặt Sau CCCD từ tệp.');
                    showToast('AI đã tự phân loại Mặt Trước & Mặt Sau CCCD!');
                } else {
                    const routed = ingestAndAutoRouteCccdCanvas(items[0].canvas, items[0].name, side);
                    const sideName = routed.targetSide === 'front' ? 'Mặt Trước' : 'Mặt Sau';
                    const detail = routed.label || sideName;
                    setStatus(`Đã nhận diện & làm rõ nét: ${detail}.`);
                    showToast(routed.targetSide !== side ? `AI tự nhận diện ${detail} → Đã xếp đúng ô!` : `Đã nạp ${detail}!`);
                }
                switchMainNav('studio');
            }
        } catch (err) {
            console.error(err);
            setStatus('Lỗi đọc tệp: ' + err.message, 'error');
            showToast('Không thể đọc tệp này!');
        }
        event.target.value = '';
    }

    async function handleQuickBatchUpload(event) {
        const files = Array.from(event.target.files || []);
        if (!files.length) return;
        if (appState.mode !== 'dual') switchAppMode('dual');

        try {
            setStatus('AI đang nhận diện Ảnh đại diện / Mã QR (Mặt Trước) & Chip SIM / Dấu mộc (Mặt Sau)...', 'busy');
            if (files.length === 1) {
                const items = await decodeFileToCanvases(files[0], false);
                if (items.length >= 2) {
                    const p1 = prepareAndDewarpDualCard(items[0].canvas);
                    const p2 = prepareAndDewarpDualCard(items[1].canvas);
                    if ((p1.classify?.score ?? 0) >= (p2.classify?.score ?? 0)) {
                        commitPreparedCardToSlot('front', p1, items[0].name, p1.classify?.summaryLabel || 'Mặt Trước CCCD');
                        commitPreparedCardToSlot('back', p2, items[1].name, p2.classify?.summaryLabel || 'Mặt Sau CCCD');
                    } else {
                        commitPreparedCardToSlot('front', p2, items[1].name, p2.classify?.summaryLabel || 'Mặt Trước CCCD');
                        commitPreparedCardToSlot('back', p1, items[0].name, p1.classify?.summaryLabel || 'Mặt Sau CCCD');
                    }
                    showToast('AI đã tự phân loại Mặt Trước & Mặt Sau CCCD!');
                } else if (items.length === 1) {
                    const routed = ingestAndAutoRouteCccdCanvas(items[0].canvas, items[0].name, 'front');
                    showToast(`AI nhận diện: ${routed.label || (routed.targetSide === 'front' ? 'Mặt Trước' : 'Mặt Sau')}!`);
                }
            } else {
                const [res1, res2] = await Promise.all([
                    decodeFileToCanvases(files[0], false),
                    decodeFileToCanvases(files[1], false)
                ]);
                const p1 = prepareAndDewarpDualCard(res1[0].canvas);
                const p2 = prepareAndDewarpDualCard(res2[0].canvas);
                const s1 = p1.classify ? p1.classify.score : 0;
                const s2 = p2.classify ? p2.classify.score : 0;

                if (s1 >= s2) {
                    commitPreparedCardToSlot('front', p1, res1[0].name, p1.classify?.summaryLabel || 'Mặt Trước CCCD');
                    commitPreparedCardToSlot('back', p2, res2[0].name, p2.classify?.summaryLabel || 'Mặt Sau CCCD');
                } else {
                    commitPreparedCardToSlot('front', p2, res2[0].name, p2.classify?.summaryLabel || 'Mặt Trước CCCD');
                    commitPreparedCardToSlot('back', p1, res1[0].name, p1.classify?.summaryLabel || 'Mặt Sau CCCD');
                }
                setStatus('AI đã tự phân loại Mặt Trước (Ảnh / QR) & Mặt Sau CCCD (Chip SIM / Dấu mộc) thành công.');
                showToast('AI đã phân loại chuẩn Mặt Trước & Mặt Sau CCCD!');
            }
            switchMainNav('studio');
        } catch (err) {
            console.error(err);
            setStatus('Lỗi nạp nhanh 2 mặt CCCD: ' + err.message, 'error');
        }
        event.target.value = '';
    }

    function runAutoTightCrop(side) {
        const slot = appState[side];
        if (!slot.rawCanvas) return;
        const aiRes = VisionAI.detectDocumentQuadCanvas(slot.rawCanvas, {
            padPct: appState.config.marginPadPct,
            modeHint: 'card'
        });
        slot.corners = aiRes.corners;
        slot.quadDetected = Boolean(aiRes.detected);
        const { w, h } = getTargetCardPixelSize();
        const warpRes = VisionAI.warpCardQuadTrueAspectCanvas(slot.rawCanvas, slot.corners, w, h, {
            isDetected: Boolean(aiRes.detected),
            useBicubic: true
        });
        slot.warpedCanvas = warpRes.canvas;
        if (warpRes.rotated90 === -90) {
            const origW = slot.rawCanvas.width, origH = slot.rawCanvas.height;
            slot.rawCanvas = rotateCanvas90(slot.rawCanvas, -90);
            slot.corners = rotateQuadPoints90(slot.corners, origW, origH, -90);
        }
        reprocessSlotAndRender(side);
        showToast('AI đã bắt 4 góc & làm phẳng chuẩn tỷ lệ!');
    }

    function runAutoDeskew(side) {
        const slot = appState[side];
        if (!slot.warpedCanvas) return;
        slot.fineRotate = VisionAI.detectTextDeskewCanvas(slot.warpedCanvas, 8.0);
        syncSlotControlsUI(side);
        reprocessSlotAndRender(side);
        showToast(`Đã căn thẳng (${slot.fineRotate}°)`);
    }

    function restoreOriginalCard(side) {
        const slot = appState[side];
        if (!slot.originalCanvas) return;
        slot.rawCanvas = cloneCanvas(slot.originalCanvas);
        slot.corners = [
            { x: 0, y: 0 },
            { x: slot.rawCanvas.width - 1, y: 0 },
            { x: slot.rawCanvas.width - 1, y: slot.rawCanvas.height - 1 },
            { x: 0, y: slot.rawCanvas.height - 1 }
        ];
        slot.quadDetected = false;
        slot.fineRotate = 0;
        slot.brightness = 0;
        slot.contrast = 0;
        slot.bgMode = 'original';
        const { w, h } = getTargetCardPixelSize();
        const warpRes = VisionAI.warpCardQuadTrueAspectCanvas(slot.rawCanvas, slot.corners, w, h, {
            isDetected: false,
            useBicubic: true
        });
        slot.warpedCanvas = warpRes.canvas;
        syncSlotControlsUI(side);
        reprocessSlotAndRender(side);
        showToast('Đã khôi phục ảnh gốc chuẩn tỷ lệ!');
    }

    function rotateCard90(side, deltaDeg) {
        const slot = appState[side];
        if (!slot.rawCanvas) return;
        const origW = slot.rawCanvas.width, origH = slot.rawCanvas.height;
        slot.rawCanvas = rotateCanvas90(slot.rawCanvas, deltaDeg);
        if (slot.corners) {
            slot.corners = rotateQuadPoints90(slot.corners, origW, origH, deltaDeg);
        }
        if (slot.warpedCanvas) {
            slot.warpedCanvas = rotateCanvas90(slot.warpedCanvas, deltaDeg);
        } else {
            const { w, h } = getTargetCardPixelSize();
            slot.warpedCanvas = VisionAI.warpCardQuadTrueAspectCanvas(slot.rawCanvas, slot.corners, w, h, {
                isDetected: Boolean(slot.quadDetected),
                useBicubic: true
            }).canvas;
        }
        reprocessSlotAndRender(side);
    }

    const _dualSliderRaf = { front: 0, back: 0 };
    const _dualSliderTimer = { front: null, back: null };

    function commitDualSlider(side) {
        if (_dualSliderRaf[side]) {
            cancelAnimationFrame(_dualSliderRaf[side]);
            _dualSliderRaf[side] = 0;
        }
        clearTimeout(_dualSliderTimer[side]);
        _dualSliderTimer[side] = null;
        reprocessSlotAndRender(side, false);
    }

    function scheduleDualFastPreviewAndCommit(side) {
        if (!_dualSliderRaf[side]) {
            _dualSliderRaf[side] = requestAnimationFrame(() => {
                _dualSliderRaf[side] = 0;
                reprocessSlotAndRender(side, true);
            });
        }
        clearTimeout(_dualSliderTimer[side]);
        _dualSliderTimer[side] = setTimeout(() => commitDualSlider(side), 115);
    }

    function onFineRotateChange(side, val) {
        const num = Math.max(-45, Math.min(45, parseFloat(val) || 0));
        appState[side].fineRotate = num;
        document.getElementById('rotSlider_' + side).value = num;
        document.getElementById('rotNum_' + side).value = num.toFixed(1);
        scheduleDualFastPreviewAndCommit(side);
    }

    function onBgModeChange(side, mode) {
        appState[side].bgMode = mode;
        const btn = document.getElementById('btnQuickPrintCrispDual');
        if (btn) {
            const bothPrint = (!appState.front.warpedCanvas || appState.front.bgMode === 'print_crisp') &&
                (!appState.back.warpedCanvas || appState.back.bgMode === 'print_crisp');
            btn.classList.toggle('btn-teal', bothPrint && mode === 'print_crisp');
        }
        if (appState[side].warpedCanvas) reprocessSlotAndRender(side, false);
    }

    function onAdjustSlider(side, isCommit = false) {
        const b = parseInt(document.getElementById('brightSlider_' + side).value, 10) || 0;
        const c = parseInt(document.getElementById('contrastSlider_' + side).value, 10) || 0;
        appState[side].brightness = b;
        appState[side].contrast = c;
        document.getElementById('brightVal_' + side).textContent = b;
        document.getElementById('contrastVal_' + side).textContent = c;
        if (isCommit === true) {
            commitDualSlider(side);
        } else {
            scheduleDualFastPreviewAndCommit(side);
        }
    }

    function resetSingleSlider(side, field) {
        appState[side][field] = 0;
        syncSlotControlsUI(side);
        reprocessSlotAndRender(side, false);
    }

    function swapFrontAndBack() {
        const tmp = appState.front;
        appState.front = appState.back;
        appState.back = tmp;
        syncSlotControlsUI('front');
        syncSlotControlsUI('back');
        reprocessSlotAndRender('front');
        reprocessSlotAndRender('back');
        showToast('Đã đảo Mặt trước ↔ Mặt sau!');
    }

    function setupStageDragDrop(side) {
        const el = document.getElementById('stage_' + side);
        if (!el) return;
        el.addEventListener('dragover', (e) => {
            e.preventDefault();
            el.classList.add('drag-over');
        });
        el.addEventListener('dragleave', () => el.classList.remove('drag-over'));
        el.addEventListener('drop', async (e) => {
            e.preventDefault();
            el.classList.remove('drag-over');
            const files = Array.from(e.dataTransfer.files || []);
            if (!files.length) return;
            if (files.length >= 2) {
                handleQuickBatchUpload({ target: { files, value: '' } });
            } else {
                const items = await decodeFileToCanvases(files[0], false);
                if (items.length) {
                    const routed = ingestAndAutoRouteCccdCanvas(items[0].canvas, items[0].name, side);
                    showToast(`Đã nhận diện: ${routed.label || (routed.targetSide === 'front' ? 'Mặt Trước' : 'Mặt Sau')}!`);
                }
            }
        });
    }

    function setupGlobalPasteHandler() {
        window.addEventListener('paste', async (e) => {
            if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
            const items = Array.from(e.clipboardData?.items || []);
            const imgItem = items.find(it => it.type.startsWith('image/'));
            if (!imgItem) return;
            const file = imgItem.getAsFile();
            if (!file) return;
            e.preventDefault();

            try {
                const decoded = await decodeFileToCanvases(file, false);
                if (!decoded.length) return;
                if (appState.mode === 'a4') {
                    addA4ScannedPage(decoded[0].canvas, 'Trang dan Clipboard', false);
                    renderMultiPagesGrid();
                    syncActiveA4StageUI();
                    showToast('Đã dán & làm rõ nét trang A4 từ Clipboard!');
                } else {
                    let target = appState.activeStage;
                    if (appState[target].rawCanvas) {
                        if (!appState.front.rawCanvas) target = 'front';
                        else if (!appState.back.rawCanvas) target = 'back';
                    }
                    const routed = ingestAndAutoRouteCccdCanvas(decoded[0].canvas, 'Anh dan Clipboard', target);
                    showToast(`Đã dán vào ${routed.label || (routed.targetSide === 'front' ? 'Mặt Trước' : 'Mặt Sau')}!`);
                }
            } catch (_) {
                setStatus('Không thể dán ảnh từ Clipboard.', 'error');
            }
        });
    }

    /* =========================================================================
       6. DUAL MODE A4 MILLIMETER LAYOUT & REAL-TIME PREVIEW
       ========================================================================= */

    function syncDualArrangementButtonsUI() {
        const isHoriz = appState.dualArrange === 'horizontal';
        const isPortPaper = appState.orientation === 'portrait';

        document.getElementById('btnQuickArrangeVert')?.classList.toggle('active', !isHoriz);
        document.getElementById('btnQuickArrangeHoriz')?.classList.toggle('active', isHoriz);
        document.getElementById('btnArrangeVertical')?.classList.toggle('active', !isHoriz);
        document.getElementById('btnArrangeHorizontal')?.classList.toggle('active', isHoriz);

        document.getElementById('btnOrientPortrait')?.classList.toggle('active', isPortPaper);
        document.getElementById('btnOrientLandscape')?.classList.toggle('active', !isPortPaper);

        const paper = document.getElementById('a4PreviewPaper');
        if (paper) {
            paper.classList.toggle('portrait', isPortPaper);
            paper.classList.toggle('landscape', !isPortPaper);
        }

        const orderTxt = document.getElementById('layoutOrderText');
        if (orderTxt) {
            orderTxt.textContent = isHoriz
                ? 'Xếp hàng ngang: Mặt trước (trái) • Mặt sau (phải)'
                : 'Xếp hàng dọc: Mặt trước (trên) • Mặt sau (dưới)';
        }
    }

    function setDualCardArrangement(arrangeMode) {
        const nextArrange = arrangeMode === 'horizontal' ? 'horizontal' : 'vertical';
        appState.dualArrange = nextArrange;

        const scale = appState.config.scalePct / 100;
        const cardW = appState.config.widthMm * scale;
        const cardH = appState.config.heightMm * scale;
        const gap = appState.config.gapMm;

        // Standard CCCD (85.6*2 + 10 = 181.2mm) fits side-by-side on Portrait A4 (210mm).
        // Wide documents like Passport (125*2 + 10 = 260mm > 204mm) auto-switch to Landscape A4 (297mm) when horizontal!
        if (nextArrange === 'horizontal' && (cardW * 2 + gap > 204) && appState.orientation === 'portrait') {
            appState.orientation = 'landscape';
            updateDynamicPrintPageStyle('landscape');
        } else if (nextArrange === 'vertical' && (appState.config.topMarginMm + cardH * 2 + gap > 204) && appState.orientation === 'landscape') {
            appState.orientation = 'portrait';
            updateDynamicPrintPageStyle('portrait');
        }

        syncDualArrangementButtonsUI();
        renderA4PreviewAndPrintDom();
    }

    function setA4Orientation(orient) {
        appState.orientation = orient === 'landscape' ? 'landscape' : 'portrait';
        const scale = appState.config.scalePct / 100;
        const cardW = appState.config.widthMm * scale;
        const cardH = appState.config.heightMm * scale;
        const gap = appState.config.gapMm;

        if (appState.orientation === 'portrait' && appState.dualArrange === 'horizontal' && (cardW * 2 + gap > 204)) {
            appState.dualArrange = 'vertical';
        } else if (appState.orientation === 'landscape' && appState.dualArrange === 'vertical' && (appState.config.topMarginMm + cardH * 2 + gap > 204)) {
            appState.dualArrange = 'horizontal';
        }

        syncDualArrangementButtonsUI();
        updateDynamicPrintPageStyle(appState.orientation);
        renderA4PreviewAndPrintDom();
    }

    function onPresetChange(presetKey) {
        appState.config.preset = presetKey;
        const p = PRESETS[presetKey];
        if (p) {
            appState.config.widthMm = p.w;
            appState.config.heightMm = p.h;
            appState.config.roundedCorners = p.rounded;
            document.getElementById('cfgWidthMm').value = p.w;
            document.getElementById('cfgHeightMm').value = p.h;
            document.getElementById('cfgRoundedCorners').checked = p.rounded;
            if (presetKey === 'full_a4_single') {
                appState.config.topMarginMm = 8.0;
                document.getElementById('cfgTopMarginMm').value = 8.0;
            }
        }
        rewarpLoadedSlotsForAspect();
        renderA4PreviewAndPrintDom();
    }

    function onDimensionManualInput() {
        appState.config.preset = 'custom';
        document.getElementById('cfgPreset').value = 'custom';
        appState.config.widthMm = Math.max(20, parseFloat(document.getElementById('cfgWidthMm').value) || 85.6);
        appState.config.heightMm = Math.max(20, parseFloat(document.getElementById('cfgHeightMm').value) || 53.98);
        renderA4PreviewAndPrintDom();
    }

    function onScalePercentChange(val) {
        const pct = Math.max(50, Math.min(150, parseFloat(val) || 100));
        appState.config.scalePct = pct;
        document.getElementById('cfgScaleSlider').value = pct;
        document.getElementById('cfgScaleNum').value = pct.toFixed(1);
        renderA4PreviewAndPrintDom();
    }

    function onConfigParamChange() {
        const prevRounded = appState.config.roundedCorners;
        appState.config.gapMm = Math.max(0, parseFloat(document.getElementById('cfgGapMm').value) || 0);
        appState.config.topMarginMm = Math.max(0, parseFloat(document.getElementById('cfgTopMarginMm').value) || 0);
        appState.config.dpi = parseInt(document.getElementById('cfgDpi').value, 10) || 300;
        const rawPad = parseFloat(document.getElementById('cfgMarginPadPct').value);
        appState.config.marginPadPct = Math.max(-3, Math.min(10, Number.isFinite(rawPad) ? rawPad : -0.8));
        appState.config.roundedCorners = document.getElementById('cfgRoundedCorners').checked;
        appState.config.cutGuide = document.getElementById('cfgCutGuide').checked;

        if (prevRounded !== appState.config.roundedCorners) {
            if (appState.front.warpedCanvas) reprocessSlotAndRender('front');
            if (appState.back.warpedCanvas) reprocessSlotAndRender('back');
        }
        renderA4PreviewAndPrintDom();
    }

    function rewarpLoadedSlotsForAspect() {
        const { w, h } = getTargetCardPixelSize();
        ['front', 'back'].forEach(side => {
            const slot = appState[side];
            if (slot.rawCanvas && slot.corners) {
                slot.warpedCanvas = VisionAI.warpCardQuadTrueAspectCanvas(slot.rawCanvas, slot.corners, w, h, {
                    isDetected: Boolean(slot.quadDetected),
                    useBicubic: true
                }).canvas;
                if (appState.config.marginPadPct <= 0 && slot.quadDetected && VisionAI.trimCardResidualBorderCanvas) {
                    VisionAI.trimCardResidualBorderCanvas(slot.warpedCanvas, 0.028);
                }
                reprocessSlotAndRender(side);
            }
        });
    }

    function computeDualA4LayoutMm() {
        const scale = appState.config.scalePct / 100;
        const cardW = appState.config.widthMm * scale;
        const cardH = appState.config.heightMm * scale;
        const gap   = appState.config.gapMm;
        const topM  = appState.config.topMarginMm;
        const radiusMm = appState.config.roundedCorners ? (3.18 * scale) : 0;

        const arrange = appState.dualArrange === 'horizontal' ? 'horizontal' : 'vertical';
        let isPortrait = appState.orientation === 'portrait';
        if (arrange === 'horizontal' && (cardW * 2 + gap > 204)) {
            isPortrait = false;
        }
        const pageW = isPortrait ? 210 : 297;
        const pageH = isPortrait ? 297 : 210;

        let frontPos, backPos;
        if (arrange === 'vertical') {
            const leftX = (pageW - cardW) / 2;
            frontPos = { x: leftX, y: topM };
            backPos  = { x: leftX, y: topM + cardH + gap };
        } else {
            const totalRowW = cardW * 2 + gap;
            const startX = Math.max(2, (pageW - totalRowW) / 2);
            frontPos = { x: startX, y: topM };
            backPos  = { x: startX + cardW + gap, y: topM };
        }

        return { pageW, pageH, cardW, cardH, radiusMm, frontPos, backPos, isPortrait, arrange };
    }

    function renderA4PreviewAndPrintDom() {
        const paper = document.getElementById('a4PreviewPaper');
        if (!paper) return;
        const layout = computeDualA4LayoutMm();
        paper.classList.toggle('portrait', layout.isPortrait);
        paper.classList.toggle('landscape', !layout.isPortrait);
        syncDualArrangementButtonsUI();

        const scalePxPerMm = (paper.clientWidth || 224) / layout.pageW;

        const makePreviewSlot = (pos, dataUrl, label) => {
            const leftPct   = (pos.x / layout.pageW) * 100;
            const topPct    = (pos.y / layout.pageH) * 100;
            const widthPct  = (layout.cardW / layout.pageW) * 100;
            const heightPct = (layout.cardH / layout.pageH) * 100;
            const radPx     = (layout.radiusMm * scalePxPerMm).toFixed(2);
            const borderCss = appState.config.cutGuide
                ? 'border: 1px dashed #64748b;'
                : (dataUrl ? 'border: 0.5px solid rgba(148,163,184,0.35);' : '');

            if (dataUrl) {
                return `<div class="a4-card-slot" style="left:${leftPct}%;top:${topPct}%;width:${widthPct}%;height:${heightPct}%;border-radius:${radPx}px;${borderCss}"><img src="${dataUrl}" alt="${label}"></div>`;
            }
            return `<div class="a4-card-slot empty-slot" style="left:${leftPct}%;top:${topPct}%;width:${widthPct}%;height:${heightPct}%;border-radius:${radPx}px;">${label}</div>`;
        };

        // Hide empty 2nd slot preview if single full-page A4 preset has no back image
        const showBackSlot = !(appState.config.preset === 'full_a4_single' && !appState.back.finalDataUrl);
        paper.innerHTML =
            makePreviewSlot(layout.frontPos, appState.front.finalDataUrl, 'Mặt trước') +
            (showBackSlot ? makePreviewSlot(layout.backPos, appState.back.finalDataUrl, 'Mặt sau') : '');

        const orientLabel = layout.isPortrait ? 'A4 Dọc' : 'A4 Ngang';
        const arrangeLabel = layout.arrange === 'horizontal' ? 'Xếp hàng ngang' : 'Xếp hàng dọc';
        document.getElementById('a4PreviewCaption').textContent =
            `${orientLabel} • ${arrangeLabel} • Kích thước: ${layout.cardW.toFixed(1)} × ${layout.cardH.toFixed(1)} mm (${appState.config.scalePct.toFixed(0)}%)`;

        if (appState.mode === 'dual') {
            buildDualPrintAreaDom(layout);
        }
        if (typeof syncDualPostScanActionBar === 'function') {
            syncDualPostScanActionBar();
        }
        syncDocsActiveSessionBanner();
    }

    function getDualSlotPrintDataUrl(side, forActualPrint = false) {
        const slot = appState[side];
        if (!slot || !slot.finalDataUrl) return '';
        const autoPrintCrisp = Boolean(document.getElementById('chkAutoPrintCrisp')?.checked);
        if (forActualPrint && autoPrintCrisp && slot.warpedCanvas && (slot.bgMode === 'clear_natural' || slot.bgMode === 'original')) {
            const crispCanvas = VisionAI.enhanceDocumentCanvas(slot.warpedCanvas, {
                fineRotate: slot.fineRotate,
                bgMode: 'print_crisp',
                brightness: slot.brightness,
                contrast: slot.contrast,
                surfaceHint: 'card'
            });
            if (appState.config.roundedCorners && VisionAI.applySmoothRoundedCornersCanvas) {
                const radiusPx = Math.round((3.18 / Math.max(20, appState.config.widthMm)) * crispCanvas.width);
                VisionAI.applySmoothRoundedCornersCanvas(crispCanvas, radiusPx);
            }
            return crispCanvas.toDataURL('image/jpeg', 0.96);
        }
        return slot.finalDataUrl;
    }

    function buildDualPrintAreaDom(layout, forActualPrint = false) {
        const printArea = document.getElementById('print-area');
        const makePrintCard = (pos, dataUrl) => {
            if (!dataUrl) return '';
            const borderCss = appState.config.cutGuide ? 'border: 0.2mm dashed #64748b;' : '';
            return `
                <div class="print-card-box" style="left:${pos.x}mm; top:${pos.y}mm; width:${layout.cardW}mm; height:${layout.cardH}mm; border-radius:${layout.radiusMm}mm; ${borderCss}">
                    <img src="${dataUrl}" alt="">
                </div>
            `;
        };

        printArea.innerHTML = `
            <div class="print-sheet ${layout.isPortrait ? 'portrait' : 'landscape'}">
                ${makePrintCard(layout.frontPos, getDualSlotPrintDataUrl('front', forActualPrint))}
                ${makePrintCard(layout.backPos, getDualSlotPrintDataUrl('back', forActualPrint))}
            </div>
        `;
    }

    function updateDynamicPrintPageStyle(orient) {
        const styleEl = document.getElementById('dynamic-print-page');
        if (styleEl) {
            styleEl.textContent = `@page { size: A4 ${orient === 'landscape' ? 'landscape' : 'portrait'}; margin: 0mm; }`;
        }
    }

    /* =========================================================================
       7. DUAL-PATH CAMERA OVER HTTP (LIVE AI QUAD + NATIVE OS HD CAMERA BRIDGE)
       ========================================================================= */

    function triggerSmartCamera(target) {
        appState.cameraTarget = target; // 'a4' | 'front' | 'back'
        detectDeviceProfile();

        // v3.0 PC Mode Specification: Desktop is dedicated to management, editing & conversion (no direct webcam scan)
        if (appState.device.effectiveLayout === 'desktop') {
            showToast('Bản Máy tính chuyên dùng quản lý, chỉnh sửa & chuyển đổi tệp — Hãy quét bằng Điện thoại!');
            openQrConnectModal();
            return;
        }

        if (!appState.device.hasSecureCamera && (appState.device.platform === 'ios' || appState.device.platform === 'android')) {
            if (target === 'a4') {
                document.getElementById('nativeCamA4Input').click();
            } else {
                document.getElementById('nativeCamDualInput').click();
            }
            return;
        }

        openCameraModal(target);
    }

    async function handleNativeCameraCapture(event, modeType) {
        const files = Array.from(event.target.files || []);
        if (!files.length) return;

        try {
            if (modeType === 'a4' || appState.cameraTarget === 'a4') {
                if (appState.mode !== 'a4') switchAppMode('a4');
                await ingestA4Files(files);
            } else {
                const side = appState.cameraTarget === 'back' ? 'back' : 'front';
                if (appState.mode !== 'dual') switchAppMode('dual');
                const decoded = await decodeFileToCanvases(files[0], false);
                if (decoded.length) {
                    const routed = ingestAndAutoRouteCccdCanvas(decoded[0].canvas, 'Anh chup Camera', side);
                    switchMainNav('studio');
                    showToast(`AI nhận diện & làm rõ nét: ${routed.label || (routed.targetSide === 'front' ? 'Mặt Trước' : 'Mặt Sau')}!`);
                }
            }
        } catch (err) {
            setStatus('Lỗi xử lý ảnh chụp Camera: ' + err.message, 'error');
        }
        event.target.value = '';
    }

    function openNativeHdCameraFromModal() {
        const target = appState.cameraTarget;
        closeCameraModal();
        if (target === 'a4') {
            document.getElementById('nativeCamA4Input').click();
        } else {
            document.getElementById('nativeCamDualInput').click();
        }
    }

    function syncCameraBatchTrayUI() {
        const tray = document.getElementById('cameraBatchTray');
        const quickFinish = document.getElementById('btnCamQuickFinish');
        const count = appState.cameraBatchPages.length;
        if (quickFinish) quickFinish.classList.toggle('hidden', count === 0);
        if (!tray) return;
        tray.classList.toggle('hidden', count === 0);
        if (count > 0) {
            const last = appState.cameraBatchPages[count - 1];
            const thumb = document.getElementById('cameraBatchThumb');
            const c1 = document.getElementById('cameraBatchCount');
            const c2 = document.getElementById('cameraBatchDoneCount');
            if (thumb && last.thumbUrl) thumb.src = last.thumbUrl;
            if (c1) c1.textContent = String(count);
            if (c2) c2.textContent = String(count);
        }
    }

    function toggleCameraViewFitMode() {
        appState.cameraFitMode = appState.cameraFitMode === 'cover' ? 'contain' : 'cover';
        appState.cameraSmoothedQuad = null;
        appState.cameraLastQuad = null;
        appState.cameraStableFrames = 0;

        const modal = document.getElementById('cameraModal');
        const btn = document.getElementById('btnCameraViewMode');
        if (modal) modal.setAttribute('data-fit', appState.cameraFitMode);
        if (btn) {
            btn.textContent = appState.cameraFitMode === 'cover' ? '⛶' : '▭';
        }
        if (window.MobileNative) MobileNative.triggerHapticFeedback('light');
    }

    function computeCameraViewportMapping(video, boxW, boxH, fitMode) {
        const vw = Math.max(1, video.videoWidth || boxW);
        const vh = Math.max(1, video.videoHeight || boxH);
        const cw = Math.max(1, boxW);
        const ch = Math.max(1, boxH);

        if (fitMode === 'contain') {
            const scale = Math.min(cw / vw, ch / vh);
            const dispW = vw * scale;
            const dispH = vh * scale;
            return {
                srcX: 0,
                srcY: 0,
                srcW: vw,
                srcH: vh,
                dispX: (cw - dispW) * 0.5,
                dispY: (ch - dispH) * 0.5,
                dispW,
                dispH
            };
        }

        const scale = Math.max(cw / vw, ch / vh);
        const srcW = cw / scale;
        const srcH = ch / scale;
        return {
            srcX: (vw - srcW) * 0.5,
            srcY: (vh - srcH) * 0.5,
            srcW,
            srcH,
            dispX: 0,
            dispY: 0,
            dispW: cw,
            dispH: ch
        };
    }

    function setCameraLockedVisualState(isLocked) {
        document.getElementById('cameraGuideOverlay')?.classList.toggle('guide-locked', isLocked);
        document.getElementById('cameraHudStatus')?.classList.toggle('hud-locked', isLocked);
        document.getElementById('btnCaptureFrame')?.classList.toggle('shutter-locked', isLocked);
    }

    function triggerShutterVisualAndHaptic() {
        if (window.MobileNative) MobileNative.triggerHapticFeedback('success');
        const flash = document.getElementById('cameraShutterFlash');
        if (flash) {
            flash.classList.add('flash-on');
            setTimeout(() => flash.classList.remove('flash-on'), 120);
        }
    }

    async function toggleCameraTorch() {
        const btn = document.getElementById('btnCameraTorch');
        const track = appState.cameraStream?.getVideoTracks?.()[0];
        if (!track || typeof track.applyConstraints !== 'function') return;
        const next = !appState.cameraTorchOn;
        try {
            await track.applyConstraints({ advanced: [{ torch: next }] });
            appState.cameraTorchOn = next;
            if (btn) {
                btn.classList.toggle('torch-active', next);
                btn.textContent = next ? '⚡ Flash: Bật' : '⚡ Flash: Tắt';
            }
            if (window.MobileNative) MobileNative.triggerHapticFeedback('light');
        } catch (_) {
            showToast('Ống kính hiện tại không hỗ trợ bật đèn Flash liên tục.');
        }
    }

    async function openCameraModal(target, presetOverride) {
        appState.cameraTarget = target;
        appState.cameraStableFrames = 0;
        appState.cameraLastQuad = null;
        appState.cameraSmoothedQuad = null;
        appState.cameraBatchPages = [];
        appState.cameraTorchOn = false;
        appState.cameraCooldownUntil = 0;
        appState.cameraIdStep = 1;

        const modal = document.getElementById('cameraModal');
        const viewBtn = document.getElementById('btnCameraViewMode');

        if (modal) modal.setAttribute('data-fit', appState.cameraFitMode || 'cover');
        if (viewBtn) {
            viewBtn.textContent = (appState.cameraFitMode || 'cover') === 'cover' ? '⛶' : '▭';
        }

        const inferredPreset = presetOverride || (
            target === 'a4'
                ? (appState.cameraPresetMode === 'batch10' || appState.cameraPresetMode === 'ocr' ? appState.cameraPresetMode : 'doc')
                : (appState.config.preset === 'passport' ? 'passport' : 'id_card')
        );
        selectCameraPresetMode(inferredPreset, true);
        if (target === 'front' || target === 'back') {
            appState.cameraTarget = target;
            // If 1 CCCD side is already scanned and user opens camera to scan the remaining side 1-by-1, default to 'one' side capture
            const hasOneSideOnly = Boolean(appState.front.processedCanvas) !== Boolean(appState.back.processedCanvas);
            if (inferredPreset === 'id_card' && hasOneSideOnly) {
                setCameraIdSidesMode('one');
            }
        }

        setCameraLockedVisualState(false);
        syncCameraBatchTrayUI();

        const label = target === 'a4' ? 'Quét A4 AI' : (target === 'front' ? 'Quét Mặt Trước' : 'Quét Mặt Sau');
        const titleEl = document.getElementById('cameraModalTitle');
        if (titleEl) titleEl.textContent = label;
        modal?.classList.remove('hidden');
        await startCameraStream();
    }

    async function startCameraStream() {
        stopCameraStream();
        const errBox = document.getElementById('cameraErrorMsg');
        const captureBtn = document.getElementById('btnCaptureFrame');
        const hud = document.getElementById('cameraHudStatus');
        const torchBtn = document.getElementById('btnCameraTorch');
        errBox?.classList.add('hidden');
        if (captureBtn) captureBtn.disabled = false;
        appState.cameraTorchOn = false;
        setCameraLockedVisualState(false);
        if (torchBtn) {
            torchBtn.classList.add('hidden');
            torchBtn.classList.remove('torch-active');
            torchBtn.textContent = '⚡ Flash';
        }

        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            if (errBox) {
                errBox.innerHTML =
                    '<strong>Chế độ HTTP mạng LAN:</strong> Trình duyệt khóa luồng Video trực tiếp trên địa chỉ chưa bật HTTPS.<br>' +
                    'Hãy bấm nút <strong>"Cam HD"</strong> hoặc <strong>"🖼️ Ảnh"</strong> bên dưới để chụp độ phân giải tối đa và AI tự bắt 4 góc ngay!';
                errBox.classList.remove('hidden');
            }
            if (captureBtn) captureBtn.disabled = true;
            if (hud) hud.textContent = 'Bấm "Cam HD" bên dưới để chụp nét tối đa';
            return;
        }

        try {
            // Prefer high-res 5MP 4:3 optical full-sensor FOV (2560x1920) with graceful fallback to 1920x1440
            let stream;
            try {
                stream = await navigator.mediaDevices.getUserMedia({
                    video: {
                        facingMode: { ideal: appState.cameraFacing },
                        width: { ideal: 2560 },
                        height: { ideal: 1920 }
                    },
                    audio: false
                });
            } catch (_) {
                stream = await navigator.mediaDevices.getUserMedia({
                    video: {
                        facingMode: { ideal: appState.cameraFacing },
                        width: { ideal: 1920 },
                        height: { ideal: 1440 }
                    },
                    audio: false
                });
            }
            appState.cameraStream = stream;
            const video = document.getElementById('cameraVideo');
            if (video) video.srcObject = stream;

            // Detect hardware Flash/Torch & request continuous optical autofocus on smartphone camera
            setTimeout(() => {
                try {
                    const track = stream.getVideoTracks()[0];
                    const caps = track && typeof track.getCapabilities === 'function' ? track.getCapabilities() : null;
                    if (caps && caps.torch && torchBtn) {
                        torchBtn.classList.remove('hidden');
                    }
                    if (caps && Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
                        track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
                    }
                } catch (_) {}
            }, 320);

            startLiveAiQuadLoop();
        } catch (_) {
            if (errBox) {
                errBox.innerHTML =
                    'Không mở được luồng Camera trực tiếp. Hãy cấp quyền Camera cho ứng dụng hoặc bấm <strong>"Cam HD"</strong> ở thanh dưới để chụp ngay!';
                errBox.classList.remove('hidden');
            }
            if (captureBtn) captureBtn.disabled = true;
        }
    }

    function computeGuideBoxSensorRoi(wrap, map, viewportCanvasW, viewportCanvasH) {
        const guideBox = document.getElementById('cameraGuideBox');
        if (!wrap || !guideBox) return null;
        const wrapRect = wrap.getBoundingClientRect();
        const guideRect = guideBox.getBoundingClientRect();
        if (!wrapRect.width || !wrapRect.height || !guideRect.width || !guideRect.height) return null;

        const relX = guideRect.left - wrapRect.left;
        const relY = guideRect.top - wrapRect.top;
        const normX = (relX - map.dispX) / Math.max(1, map.dispW);
        const normY = (relY - map.dispY) / Math.max(1, map.dispH);
        const normW = guideRect.width / Math.max(1, map.dispW);
        const normH = guideRect.height / Math.max(1, map.dispH);

        const gx = Math.max(0, Math.round(normX * viewportCanvasW));
        const gy = Math.max(0, Math.round(normY * viewportCanvasH));
        const gw = Math.min(viewportCanvasW - gx, Math.max(32, Math.round(normW * viewportCanvasW)));
        const gh = Math.min(viewportCanvasH - gy, Math.max(32, Math.round(normH * viewportCanvasH)));

        // Padded ROI (+16% around guide box) isolates the ID card / passport from distant desk/floor clutter
        const padX = Math.round(gw * 0.16);
        const padY = Math.round(gh * 0.16);
        const rx = Math.max(0, gx - padX);
        const ry = Math.max(0, gy - padY);
        const rw = Math.min(viewportCanvasW - rx, gw + (gx - rx) + padX);
        const rh = Math.min(viewportCanvasH - ry, gh + (gy - ry) + padY);

        return {
            roi: { x: rx, y: ry, w: rw, h: rh },
            localGuideRect: { x: gx - rx, y: gy - ry, w: gw, h: gh }
        };
    }

    function startLiveAiQuadLoop() {
        clearInterval(appState.cameraAiTimer);
        if (appState.cameraRafId) {
            cancelAnimationFrame(appState.cameraRafId);
            appState.cameraRafId = 0;
        }
        const probeCanvas = document.createElement('canvas');
        const pctx = probeCanvas.getContext('2d', { willReadFrequently: true }) || probeCanvas.getContext('2d');
        let targetNormQuad = null;

        // 60 FPS smooth Liquid Glass quad renderer
        const renderOverlay60Fps = () => {
            if (!appState.cameraStream) {
                appState.cameraRafId = 0;
                return;
            }
            const video = document.getElementById('cameraVideo');
            const wrap = document.getElementById('cameraViewportWrap');
            const overlay = document.getElementById('cameraAiOverlay');
            if (video && overlay && video.videoWidth && video.videoHeight) {
                const boxW = (wrap ? wrap.clientWidth : video.clientWidth) || video.videoWidth;
                const boxH = (wrap ? wrap.clientHeight : video.clientHeight) || video.videoHeight;
                if (overlay.width !== boxW) overlay.width = boxW;
                if (overlay.height !== boxH) overlay.height = boxH;
                const octx = overlay.getContext('2d');
                octx.clearRect(0, 0, boxW, boxH);

                if (targetNormQuad && Date.now() >= appState.cameraCooldownUntil) {
                    if (!appState.cameraSmoothedQuad) {
                        appState.cameraSmoothedQuad = targetNormQuad.map(p => ({ x: p.x, y: p.y }));
                    } else {
                        const alpha = 0.34;
                        for (let i = 0; i < 4; i++) {
                            appState.cameraSmoothedQuad[i].x += (targetNormQuad[i].x - appState.cameraSmoothedQuad[i].x) * alpha;
                            appState.cameraSmoothedQuad[i].y += (targetNormQuad[i].y - appState.cameraSmoothedQuad[i].y) * alpha;
                        }
                    }

                    const map = computeCameraViewportMapping(video, boxW, boxH, appState.cameraFitMode || 'cover');
                    const pts = appState.cameraSmoothedQuad.map(p => ({
                        x: map.dispX + p.x * map.dispW,
                        y: map.dispY + p.y * map.dispH
                    }));

                    octx.save();
                    octx.beginPath();
                    octx.moveTo(pts[0].x, pts[0].y);
                    octx.lineTo(pts[1].x, pts[1].y);
                    octx.lineTo(pts[2].x, pts[2].y);
                    octx.lineTo(pts[3].x, pts[3].y);
                    octx.closePath();
                    octx.fillStyle = 'rgba(16, 185, 129, 0.22)';
                    octx.fill();
                    octx.lineWidth = 3.2;
                    octx.strokeStyle = '#10b981';
                    octx.stroke();

                    for (let i = 0; i < 4; i++) {
                        const pt = pts[i];
                        octx.beginPath();
                        octx.arc(pt.x, pt.y, 11, 0, Math.PI * 2);
                        octx.fillStyle = 'rgba(16, 185, 129, 0.28)';
                        octx.fill();

                        octx.beginPath();
                        octx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
                        octx.fillStyle = '#ffffff';
                        octx.fill();
                        octx.strokeStyle = '#059669';
                        octx.lineWidth = 2.5;
                        octx.stroke();
                    }
                    octx.restore();
                }
            }
            appState.cameraRafId = requestAnimationFrame(renderOverlay60Fps);
        };
        appState.cameraRafId = requestAnimationFrame(renderOverlay60Fps);

        // High-rate ~12 Hz AI quad detector (zero-allocation feature maps)
        appState.cameraAiTimer = setInterval(() => {
            const video = document.getElementById('cameraVideo');
            const wrap = document.getElementById('cameraViewportWrap');
            const hud = document.getElementById('cameraHudStatus');
            if (!video || !video.videoWidth || !video.videoHeight) return;

            if (Date.now() < appState.cameraCooldownUntil) {
                targetNormQuad = null;
                setCameraLockedVisualState(false);
                if (hud) {
                    hud.textContent = appState.cameraPresetMode === 'id_card' && appState.cameraIdStep === 2
                        ? '✓ Đã chụp Mặt 1 — Hãy lật sang Mặt 2 của Thẻ căn cước...'
                        : `✓ Đã chụp trang ${appState.cameraBatchPages.length} — Đưa tờ tiếp theo vào khung...`;
                }
                return;
            }

            const boxW = (wrap ? wrap.clientWidth : video.clientWidth) || video.videoWidth;
            const boxH = (wrap ? wrap.clientHeight : video.clientHeight) || video.videoHeight;
            const map = computeCameraViewportMapping(video, boxW, boxH, appState.cameraFitMode || 'cover');

            const pw = 320;
            const ph = Math.max(140, Math.round((map.srcH / map.srcW) * pw));
            if (probeCanvas.width !== pw) probeCanvas.width = pw;
            if (probeCanvas.height !== ph) probeCanvas.height = ph;
            pctx.drawImage(video, map.srcX, map.srcY, map.srcW, map.srcH, 0, 0, pw, ph);
            const img = pctx.getImageData(0, 0, pw, ph);

            const isCardCam = appState.cameraPresetMode === 'id_card' || appState.cameraPresetMode === 'passport' || appState.cameraTarget !== 'a4';
            const modeHint = isCardCam ? 'card' : 'a4_auto';
            const res = VisionAI.detectDocumentQuadFromPixels(img.data, pw, ph, { padPct: 0, modeHint });

            if (res.detected && res.confidence >= 0.52) {
                const normCorners = res.corners.map(p => ({
                    x: p.x / pw,
                    y: p.y / ph
                }));

                let normDelta = 1.0;
                if (appState.cameraLastQuad) {
                    normDelta = 0;
                    for (let i = 0; i < 4; i++) {
                        normDelta += Math.hypot(
                            normCorners[i].x - appState.cameraLastQuad[i].x,
                            normCorners[i].y - appState.cameraLastQuad[i].y
                        );
                    }
                    normDelta *= 0.25;
                }

                if (normDelta > 0.16) {
                    appState.cameraSmoothedQuad = normCorners.map(p => ({ x: p.x, y: p.y }));
                }
                targetNormQuad = normCorners;
                appState.cameraLastQuad = normCorners;
                setCameraLockedVisualState(true);

                if (normDelta < 0.022 && res.confidence >= 0.64) {
                    appState.cameraStableFrames++;
                    if (appState.cameraStableFrames === 2 && window.MobileNative) {
                        MobileNative.triggerHapticFeedback('light');
                    }
                    if (hud) {
                        hud.textContent = `✓ Đã khóa chuẩn 4 góc (${Math.min(100, Math.round(appState.cameraStableFrames * 14.5))}%) — Giữ yên...`;
                    }
                    const autoShutter = document.getElementById('toggleAutoShutter')?.checked;
                    if (autoShutter && appState.cameraStableFrames >= 7) {
                        appState.cameraStableFrames = 0;
                        captureCameraFrame();
                    }
                } else {
                    appState.cameraStableFrames = Math.max(0, appState.cameraStableFrames - 1);
                    if (hud) hud.textContent = 'Đã nhận diện 4 góc tài liệu — Giữ chắc tay để lấy nét';
                }
            } else {
                targetNormQuad = null;
                appState.cameraStableFrames = 0;
                appState.cameraLastQuad = null;
                appState.cameraSmoothedQuad = null;
                setCameraLockedVisualState(false);
                if (hud) {
                    if (appState.cameraPresetMode === 'id_card') {
                        hud.textContent = appState.cameraIdSides === 'both'
                            ? `Thẻ căn cước (Mặt ${appState.cameraIdStep}/2): Đưa thẻ vào khung xanh...`
                            : 'Thẻ căn cước: Đưa đủ 4 góc thẻ vào khung xanh...';
                    } else if (appState.cameraPresetMode === 'passport') {
                        hud.textContent = 'Hộ chiếu: Đưa trang hộ chiếu vào khung xanh dẫn hướng...';
                    } else {
                        hud.textContent = 'Đang chờ tài liệu — Đưa 4 góc trang giấy vào khung...';
                    }
                }
            }
        }, 85);
    }

    function stopCameraStream() {
        clearInterval(appState.cameraAiTimer);
        appState.cameraAiTimer = null;
        if (appState.cameraRafId) {
            cancelAnimationFrame(appState.cameraRafId);
            appState.cameraRafId = 0;
        }
        appState.cameraTorchOn = false;
        appState.cameraSmoothedQuad = null;
        setCameraLockedVisualState(false);
        if (appState.cameraStream) {
            appState.cameraStream.getTracks().forEach(t => t.stop());
            appState.cameraStream = null;
        }
    }

    async function switchCameraFacing() {
        appState.cameraFacing = appState.cameraFacing === 'environment' ? 'user' : 'environment';
        await startCameraStream();
    }

    function undoLastBatchCapture() {
        if (!appState.cameraBatchPages.length) return;
        appState.cameraBatchPages.pop();
        syncCameraBatchTrayUI();
        if (window.MobileNative) MobileNative.triggerHapticFeedback('light');
        showToast(`Đã bỏ tờ vừa chụp (Còn ${appState.cameraBatchPages.length} trang)`);
    }

    function commitBatchCapturedPages() {
        const items = appState.cameraBatchPages.splice(0, appState.cameraBatchPages.length);
        if (!items.length) return 0;
        if (appState.mode !== 'a4') switchAppMode('a4');
        for (const item of items) {
            addA4ScannedPage(item.canvas, `Trang A4 Camera ${appState.multiPages.length + 1}`, false);
        }
        renderMultiPagesGrid();
        syncActiveA4StageUI();
        return items.length;
    }

    function finishBatchCameraSession() {
        const count = commitBatchCapturedPages();
        stopCameraStream();
        syncCameraBatchTrayUI();
        document.getElementById('cameraModal').classList.add('hidden');
        if (count > 0) {
            switchMainNav('studio');
            if (window.MobileNative) MobileNative.triggerHapticFeedback('success');
            setStatus(`AI đã quét, bắt 4 góc & làm phẳng đồng loạt ${count} trang A4 thành công.`);
            showToast(`Đã quét & làm phẳng ${count} trang A4!`);
        }
    }

    function closeCameraModal() {
        // Safely commit any already-captured batch pages so user work is never lost on close
        if (appState.cameraBatchPages && appState.cameraBatchPages.length > 0) {
            finishBatchCameraSession();
            return;
        }
        stopCameraStream();
        document.getElementById('cameraModal').classList.add('hidden');
        if (appState.cameraPresetMode === 'id_card' && appState.cameraIdStep === 2) {
            appState.cameraIdStep = 1;
            switchAppMode('dual');
            switchMainNav('studio');
        }
    }

    function captureCameraFrame() {
        const video = document.getElementById('cameraVideo');
        const wrap = document.getElementById('cameraViewportWrap');
        if (!video || !video.videoWidth || !video.videoHeight) return;

        const boxW = (wrap ? wrap.clientWidth : video.clientWidth) || video.videoWidth;
        const boxH = (wrap ? wrap.clientHeight : video.clientHeight) || video.videoHeight;
        const map = computeCameraViewportMapping(video, boxW, boxH, appState.cameraFitMode || 'cover');

        // Capture exact visible HD viewport region (100% WYSIWYG match with viewfinder framing!)
        const sx = Math.max(0, Math.round(map.srcX));
        const sy = Math.max(0, Math.round(map.srcY));
        const sw = Math.min(video.videoWidth - sx, Math.max(1, Math.round(map.srcW)));
        const sh = Math.min(video.videoHeight - sy, Math.max(1, Math.round(map.srcH)));

        let c = document.createElement('canvas');
        c.width = sw;
        c.height = sh;
        c.getContext('2d').drawImage(video, sx, sy, sw, sh, 0, 0, sw, sh);

        triggerShutterVisualAndHaptic();

        const preset = appState.cameraPresetMode;
        const target = appState.cameraTarget;
        const isCardCapture = (preset === 'id_card' || preset === 'passport' || target !== 'a4');
        const isBatchMode = !isCardCapture && (preset === 'batch10' || (target === 'a4' && Boolean(document.getElementById('toggleBatchScan')?.checked)));

        // For CCCD / ID Card / Passport: isolate padded ROI around #cameraGuideBox so outer desk clutter never distorts card aspect
        let cardCaptureOpts = {};
        if (isCardCapture) {
            const guideMap = computeGuideBoxSensorRoi(wrap, map, sw, sh);
            if (guideMap && guideMap.roi.w >= 40 && guideMap.roi.h >= 40) {
                const roiC = document.createElement('canvas');
                roiC.width = guideMap.roi.w;
                roiC.height = guideMap.roi.h;
                roiC.getContext('2d').drawImage(
                    c,
                    guideMap.roi.x, guideMap.roi.y, guideMap.roi.w, guideMap.roi.h,
                    0, 0, guideMap.roi.w, guideMap.roi.h
                );
                c = roiC;
                cardCaptureOpts = { guideRect: guideMap.localGuideRect };
            }
        }

        // 1. Batch (+10 trang) Continuous Capture
        if (isBatchMode) {
            const tw = 120;
            const th = Math.max(80, Math.round((c.height / c.width) * tw));
            const thumbCanvas = document.createElement('canvas');
            thumbCanvas.width = tw;
            thumbCanvas.height = th;
            thumbCanvas.getContext('2d').drawImage(c, 0, 0, tw, th);

            appState.cameraBatchPages.push({
                canvas: c,
                thumbUrl: thumbCanvas.toDataURL('image/jpeg', 0.72)
            });
            appState.cameraCooldownUntil = Date.now() + 2200;
            appState.cameraStableFrames = 0;
            appState.cameraSmoothedQuad = null;
            syncCameraBatchTrayUI();
            showToast(`Đã chụp trang ${appState.cameraBatchPages.length} — Đưa trang kế tiếp vào!`);
            return;
        }

        // 2. Guided 2-Sided ID Card (Cả hai mặt — Step 1 -> Step 2)
        if (preset === 'id_card' && appState.cameraIdSides === 'both' && appState.cameraIdStep === 1) {
            if (appState.mode !== 'dual') switchAppMode('dual');
            ingestAndAutoRouteCccdCanvas(c, 'CCCD Camera Mat 1', 'front', cardCaptureOpts);
            appState.cameraIdStep = 2;
            appState.cameraCooldownUntil = Date.now() + 2200;
            appState.cameraStableFrames = 0;
            appState.cameraSmoothedQuad = null;
            showToast('✓ Đã chụp Mặt 1! Hãy lật sang Mặt 2 của Thẻ căn cước');
            return;
        }

        stopCameraStream();
        document.getElementById('cameraModal').classList.add('hidden');

        if (isCardCapture) {
            if (appState.mode !== 'dual') switchAppMode('dual');
            const fallbackSide = (preset === 'id_card' && appState.cameraIdStep === 2)
                ? (appState.front.processedCanvas && !appState.back.processedCanvas ? 'back' : 'front')
                : (target === 'back' ? 'back' : 'front');
            appState.cameraIdStep = 1;
            const routed = ingestAndAutoRouteCccdCanvas(
                c,
                preset === 'passport' ? 'Ho chieu Camera' : 'CCCD Camera',
                fallbackSide,
                cardCaptureOpts
            );
            switchMainNav('studio');
            const detail = preset === 'passport'
                ? 'Hộ chiếu (125 × 88 mm)'
                : (routed.label || (routed.targetSide === 'front' ? 'Mặt Trước CCCD' : 'Mặt Sau CCCD'));
            setStatus(`Đã quét chuẩn tỷ lệ ${detail} — Bấm Lưu PDF, Chia sẻ hoặc In 1:1 ngay bên dưới.`);
            showToast(`✓ Đã quét chuẩn tỷ lệ: ${detail}!`);
        } else {
            if (appState.mode !== 'a4') switchAppMode('a4');
            addA4ScannedPage(c, `Trang A4 Camera ${appState.multiPages.length + 1}`, false);
            renderMultiPagesGrid();
            syncActiveA4StageUI();
            switchMainNav('studio');
            if (preset === 'ocr' || appState.pendingPostImportAction === 'edit_ocr') {
                appState.pendingPostImportAction = null;
                openOcrModal();
                setTimeout(() => runOcrOnCurrentPage(), 120);
            } else {
                consumePendingPostImportAction();
                setStatus('Đã quét & làm rõ nét trang A4 — Bấm Lưu PDF, Chia sẻ hoặc In A4 ngay bên dưới.');
                showToast('✓ Đã quét chuẩn A4 — Sẵn sàng Lưu / Chia sẻ / In!');
            }
        }
    }

    /* =========================================================================
       8. TOUCH-ERGONOMIC 4-CORNER CROP MODAL (44px HANDLES + OFFSET LOUPE)
       ========================================================================= */

    function getCropTargetObj() {
        if (!appState.cropTarget) return null;
        if (appState.cropTarget.type === 'dual') {
            return appState[appState.cropTarget.side];
        }
        return appState.multiPages.find(p => p.id === appState.cropTarget.id) || null;
    }

    function openCropModal(side) {
        if (!appState[side].rawCanvas) return;
        appState.cropTarget = { type: 'dual', side };
        document.getElementById('cropModalTitle').textContent =
            `Chỉnh 4 Điểm Góc & Làm Phẳng — ${side === 'front' ? 'Mặt Trước' : 'Mặt Sau'}`;
        document.getElementById('cropAspectRow').classList.add('hidden');
        launchCropModal();
    }

    function openMultiPageCropModal(pageId) {
        const page = appState.multiPages.find(p => p.id === pageId);
        if (!page) return;
        appState.cropTarget = { type: 'multi', id: pageId };
        document.getElementById('cropModalTitle').textContent = `Chỉnh 4 Điểm A4 & Làm Phẳng — ${page.name}`;
        document.getElementById('cropAspectRow').classList.remove('hidden');
        document.getElementById('cropModalAspectSelect').value = page.aspectMode || 'a4_auto';
        launchCropModal();
    }

    function launchCropModal() {
        const target = getCropTargetObj();
        if (!target || !target.rawCanvas) return;

        document.getElementById('cropModal').classList.remove('hidden');
        const srcCanvas = document.getElementById('cropSourceCanvas');
        srcCanvas.width = target.rawCanvas.width;
        srcCanvas.height = target.rawCanvas.height;
        srcCanvas.getContext('2d').drawImage(target.rawCanvas, 0, 0);

        if (!target.corners || target.corners.length !== 4) {
            const aiRes = VisionAI.detectDocumentQuadCanvas(target.rawCanvas, { padPct: 0, modeHint: 'a4_auto' });
            target.corners = aiRes.corners;
        }

        requestAnimationFrame(() => {
            updateCropHandlesPosition();
            renderCropLivePreview();
        });
    }

    function closeCropModal() {
        document.getElementById('cropModal').classList.add('hidden');
        document.getElementById('cropLoupe').style.display = 'none';
        appState.cropDragIdx = -1;
    }

    function updateCropHandlesPosition() {
        const target = getCropTargetObj();
        if (!target) return;
        const canvas = document.getElementById('cropSourceCanvas');
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;

        const sx = rect.width / canvas.width;
        const sy = rect.height / canvas.height;
        const pts = [];

        for (let i = 0; i < 4; i++) {
            const px = target.corners[i].x * sx;
            const py = target.corners[i].y * sy;
            const h = document.getElementById('cHandle_' + i);
            h.style.left = px + 'px';
            h.style.top = py + 'px';
            pts.push(`${px},${py}`);
        }

        const svg = document.getElementById('cropSvgOverlay');
        svg.setAttribute('viewBox', `0 0 ${rect.width} ${rect.height}`);
        document.getElementById('cropPoly').setAttribute('points', pts.join(' '));
    }

    function renderCropLivePreview() {
        const target = getCropTargetObj();
        if (!target) return;
        const preview = document.getElementById('cropLivePreviewCanvas');
        let outW = 360, outH = 240;

        if (appState.cropTarget.type === 'dual') {
            const aspect = appState.config.widthMm / Math.max(10, appState.config.heightMm);
            if (aspect >= 1) {
                outW = 380;
                outH = Math.max(140, Math.round(outW / aspect));
            } else {
                outH = 380;
                outW = Math.max(140, Math.round(outH * aspect));
            }
        } else {
            const modeVal = document.getElementById('cropModalAspectSelect').value || 'a4_auto';
            const hint = modeVal === 'free_3d' ? 'freeform' : modeVal;
            const info = VisionAI.recover3DAspectRatio(
                target.corners,
                target.rawCanvas.width,
                target.rawCanvas.height,
                hint,
                380
            );
            outW = info.targetW;
            outH = info.targetH;
        }

        preview.width = outW;
        preview.height = outH;
        // Fast bilinear warp during live drag preview for 60fps smoothness
        const warped = appState.cropTarget.type === 'dual'
            ? VisionAI.warpCardQuadTrueAspectCanvas(target.rawCanvas, target.corners, outW, outH, {
                isDetected: true,
                useBicubic: false
            }).canvas
            : VisionAI.warpPerspectiveCanvas(target.rawCanvas, target.corners, outW, outH, false);
        preview.getContext('2d').drawImage(warped, 0, 0);
    }

    function updateCropLoupe(cornerX, cornerY, clientX, clientY) {
        const target = getCropTargetObj();
        if (!target) return;
        const loupe = document.getElementById('cropLoupe');
        const loupeCanvas = document.getElementById('cropLoupeCanvas');
        const stageRect = document.getElementById('cropStageArea').getBoundingClientRect();

        // Smart thumb-avoidance: keep loupe well above thumb, or flip below-side when dragging top corners
        let lx = clientX - stageRect.left - 62;
        let ly = clientY - stageRect.top - 150;
        if (ly < 10) {
            ly = clientY - stageRect.top + 46;
        }
        lx = Math.max(8, Math.min(stageRect.width - 132, lx));

        loupe.style.left = lx + 'px';
        loupe.style.top = ly + 'px';
        loupe.style.display = 'block';

        const ctx = loupeCanvas.getContext('2d');
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, 124, 124);

        const zoomRadius = 26;
        ctx.drawImage(
            target.rawCanvas,
            cornerX - zoomRadius, cornerY - zoomRadius, zoomRadius * 2, zoomRadius * 2,
            0, 0, 124, 124
        );
    }

    function setupCropModalEvents() {
        const wrapper = document.getElementById('cropCanvasWrapper');
        if (!wrapper) return;

        const onDown = (e) => {
            const handle = e.target.closest('.corner-handle');
            if (!handle) return;
            e.preventDefault();
            appState.cropDragIdx = parseInt(handle.dataset.idx, 10);
            handle.classList.add('dragging');
        };

        const onMove = (e) => {
            if (appState.cropDragIdx === -1) return;
            e.preventDefault();
            const pt = e.touches ? e.touches[0] : e;
            const canvas = document.getElementById('cropSourceCanvas');
            const rect = canvas.getBoundingClientRect();

            const relX = Math.max(0, Math.min(rect.width, pt.clientX - rect.left));
            const relY = Math.max(0, Math.min(rect.height, pt.clientY - rect.top));

            const target = getCropTargetObj();
            if (!target) return;

            const imgX = Math.round((relX / rect.width) * canvas.width);
            const imgY = Math.round((relY / rect.height) * canvas.height);

            target.corners[appState.cropDragIdx] = { x: imgX, y: imgY };
            updateCropHandlesPosition();
            updateCropLoupe(imgX, imgY, pt.clientX, pt.clientY);

            clearTimeout(window._cropPreviewTimer);
            window._cropPreviewTimer = setTimeout(renderCropLivePreview, 24);
        };

        const onUp = () => {
            if (appState.cropDragIdx !== -1) {
                const h = document.getElementById('cHandle_' + appState.cropDragIdx);
                if (h) h.classList.remove('dragging');
                appState.cropDragIdx = -1;
                document.getElementById('cropLoupe').style.display = 'none';
                // Ensure clockwise corner ordering even if user crossed handles
                const target = getCropTargetObj();
                if (target && target.corners) {
                    target.corners = VisionAI.orderQuadCornersClockwise(target.corners);
                    updateCropHandlesPosition();
                }
                renderCropLivePreview();
            }
        };

        wrapper.addEventListener('mousedown', onDown);
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);

        wrapper.addEventListener('touchstart', onDown, { passive: false });
        window.addEventListener('touchmove', onMove, { passive: false });
        window.addEventListener('touchend', onUp);
        window.addEventListener('resize', () => {
            if (!document.getElementById('cropModal').classList.contains('hidden')) {
                updateCropHandlesPosition();
            }
        });
    }

    function autoDetectCornersInModal() {
        const target = getCropTargetObj();
        if (!target) return;
        const pad = appState.cropTarget.type === 'dual' ? appState.config.marginPadPct : 0;
        const hint = appState.cropTarget.type === 'dual' ? 'card' : (document.getElementById('cropModalAspectSelect').value || 'a4_auto');
        const aiRes = VisionAI.detectDocumentQuadCanvas(target.rawCanvas, { padPct: pad, modeHint: hint });
        target.corners = aiRes.corners;
        if (appState.cropTarget.type === 'dual') {
            target.quadDetected = Boolean(aiRes.detected);
        } else {
            target.aiConfidence = aiRes.confidence;
        }
        updateCropHandlesPosition();
        renderCropLivePreview();
        showToast('AI đã tự bắt 4 điểm góc chuẩn xác!');
    }

    function setFullCornersInModal() {
        const target = getCropTargetObj();
        if (!target) return;
        const w = target.rawCanvas.width, h = target.rawCanvas.height;
        target.corners = [
            { x: 0, y: 0 },
            { x: w - 1, y: 0 },
            { x: w - 1, y: h - 1 },
            { x: 0, y: h - 1 }
        ];
        updateCropHandlesPosition();
        renderCropLivePreview();
    }

    function rotateCropModalSource(deltaDeg) {
        const target = getCropTargetObj();
        if (!target) return;
        target.rawCanvas = rotateCanvas90(target.rawCanvas, deltaDeg);
        const pad = appState.cropTarget.type === 'dual' ? appState.config.marginPadPct : 0;
        const hint = appState.cropTarget.type === 'dual' ? 'card' : 'a4_auto';
        const aiRes = VisionAI.detectDocumentQuadCanvas(target.rawCanvas, { padPct: pad, modeHint: hint });
        target.corners = aiRes.corners;
        launchCropModal();
    }

    function applyCropModalResult() {
        const target = getCropTargetObj();
        if (!target) return;
        target.corners = VisionAI.orderQuadCornersClockwise(target.corners);

        if (appState.cropTarget.type === 'dual') {
            const { w, h } = getTargetCardPixelSize();
            const warpRes = VisionAI.warpCardQuadTrueAspectCanvas(target.rawCanvas, target.corners, w, h, {
                isDetected: true,
                useBicubic: true
            });
            target.warpedCanvas = warpRes.canvas;
            target.quadDetected = true;
            if (warpRes.rotated90 === -90) {
                const origW = target.rawCanvas.width, origH = target.rawCanvas.height;
                target.rawCanvas = rotateCanvas90(target.rawCanvas, -90);
                target.corners = rotateQuadPoints90(target.corners, origW, origH, -90);
            }
            target.fineRotate = VisionAI.detectTextDeskewCanvas(target.warpedCanvas, 5.5);
            syncSlotControlsUI(appState.cropTarget.side);
            reprocessSlotAndRender(appState.cropTarget.side);
            setStatus('Đã làm phẳng phối cảnh 4 góc chuẩn tỷ lệ thực & căn thẳng chữ thành công.');
        } else {
            target.aspectMode = document.getElementById('cropModalAspectSelect').value || 'a4_auto';
            warpAndDeskewA4Page(target, true);
            reprocessA4PageEnhancement(target);
            appState.selectedPageId = target.id;
            renderMultiPagesGrid();
            syncActiveA4StageUI();
            setStatus(`Đã làm phẳng 4 góc chuẩn không méo cho "${target.name}".`);
        }

        closeCropModal();
        showToast('Đã làm phẳng & căn chữ hoàn tất!');
    }

    /* =========================================================================
       9. CLEAN SPACE-NAMED PDF EXPORTER (0% '_') + WEB SHARE + 1:1 PRINT
       ========================================================================= */

    function drawRoundedRectPath(ctx, x, y, w, h, r) {
        const rad = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + rad, y);
        ctx.lineTo(x + w - rad, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
        ctx.lineTo(x + w, y + h - rad);
        ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
        ctx.lineTo(x + rad, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
        ctx.lineTo(x, y + rad);
        ctx.quadraticCurveTo(x, y, x + rad, y);
        ctx.closePath();
    }

    function renderCardForPdfAtDpi(processedCanvas, widthMm, heightMm, radiusMm, dpi, cutGuide) {
        // Support up to true 600 DPI safely bounded at 4960x7016 px to avoid browser canvas crash
        const maxSide = 7016;
        let pxW = Math.max(100, Math.round((widthMm / 25.4) * dpi));
        let pxH = Math.max(100, Math.round((heightMm / 25.4) * dpi));
        if (pxW > maxSide || pxH > maxSide) {
            const r = Math.min(maxSide / pxW, maxSide / pxH);
            pxW = Math.round(pxW * r);
            pxH = Math.round(pxH * r);
        }

        const c = document.createElement('canvas');
        c.width = pxW;
        c.height = pxH;
        const ctx = c.getContext('2d');

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pxW, pxH);

        const radPx = radiusMm > 0 ? (radiusMm / widthMm) * pxW : 0;
        ctx.save();
        if (radPx > 0.5) {
            drawRoundedRectPath(ctx, 0, 0, pxW, pxH, radPx);
            ctx.clip();
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        // Aspect-preserving contain fit guarantees 0.00% stretching even if card was rotated 90°
        const srcW = Math.max(1, processedCanvas.width);
        const srcH = Math.max(1, processedCanvas.height);
        const fitScale = Math.min(pxW / srcW, pxH / srcH);
        const drawW = Math.round(srcW * fitScale);
        const drawH = Math.round(srcH * fitScale);
        const dx = Math.round((pxW - drawW) * 0.5);
        const dy = Math.round((pxH - drawH) * 0.5);
        ctx.drawImage(processedCanvas, dx, dy, drawW, drawH);
        ctx.restore();

        if (cutGuide) {
            ctx.save();
            ctx.strokeStyle = '#64748b';
            ctx.lineWidth = Math.max(1, dpi / 150);
            ctx.setLineDash([Math.round(dpi * 0.06), Math.round(dpi * 0.04)]);
            drawRoundedRectPath(ctx, 1, 1, pxW - 2, pxH - 2, radPx);
            ctx.stroke();
            ctx.restore();
        }

        return c.toDataURL('image/jpeg', 0.95);
    }

    function downloadPdfBlobCleanName(doc, cleanFilename) {
        // Explicit Blob + MobileNative OS bridge guarantees clean space-separated filename (0% underscores) on APK, iOS & Web
        const blob = doc.output('blob');
        if (window.MobileNative) {
            MobileNative.triggerHapticFeedback('success');
            MobileNative.saveOrShareBlobClean(blob, cleanFilename, 'application/pdf', false);
            return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = cleanFilename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 12000);
    }

    async function shareOrDownloadPdfBlob(doc, cleanFilename) {
        const blob = doc.output('blob');
        if (window.MobileNative) {
            const res = await MobileNative.saveOrShareBlobClean(blob, cleanFilename, 'application/pdf', true);
            if (res !== 'aborted') {
                MobileNative.triggerHapticFeedback('success');
                setStatus(`Đã lưu / chia sẻ tệp PDF: ${cleanFilename}`);
                showToast(`Đã chia sẻ: ${cleanFilename}`);
            }
            return;
        }
        if (navigator.share && navigator.canShare && typeof File !== 'undefined') {
            try {
                const file = new File([blob], cleanFilename, { type: 'application/pdf' });
                if (navigator.canShare({ files: [file] })) {
                    await navigator.share({
                        files: [file],
                        title: cleanFilename.replace(/\.pdf$/i, '')
                    });
                    setStatus(`Đã chia sẻ tệp PDF: ${cleanFilename}`);
                    showToast(`Đã chia sẻ ${cleanFilename}!`);
                    return;
                }
            } catch (err) {
                if (err && err.name === 'AbortError') return;
            }
        }
        downloadPdfBlobCleanName(doc, cleanFilename);
        showToast(`Đã tải xuống: ${cleanFilename}`);
    }

    function buildMultiModeJsPdfDocument() {
        const orientOpt   = document.getElementById('mpOrient').value;
        const fitMode     = document.getElementById('mpFitMode').value;
        const marginMm    = Math.max(0, parseFloat(document.getElementById('mpMarginMm').value) || 0);
        const dpi         = parseInt(document.getElementById('mpDpi').value, 10) || 300;
        const compressLvl = document.getElementById('mpCompressMode')?.value || 'high_quality';
        const rangeStr    = document.getElementById('mpPageRange')?.value || '';
        const password    = document.getElementById('mpPdfPassword')?.value || '';
        const watermark   = document.getElementById('mpWatermarkText')?.value || '';

        const { jsPDF } = window.jspdf;
        const indices = window.PdfToolbox
            ? PdfToolbox.parsePageRange(rangeStr, appState.multiPages.length)
            : appState.multiPages.map((_, i) => i);

        let doc = null;

        indices.forEach((origIdx, outIdx) => {
            const page = appState.multiPages[origIdx];
            const c = page.processedCanvas;
            const imgRatio = c.width / Math.max(1, c.height);
            let pageOrient = orientOpt;
            if (orientOpt === 'auto') {
                pageOrient = c.width > c.height ? 'landscape' : 'portrait';
            }
            const stdW = pageOrient === 'landscape' ? 297 : 210;
            const stdH = pageOrient === 'landscape' ? 210 : 297;
            const stdRatio = stdW / stdH;

            // 100% Borderless Scanned Page Export (0% added outer white frame, 0% content stretch):
            // - Standard A4 pages (~1:1.414) fill exact 210x297 / 297x210 mm edge-to-edge (dx=0, dy=0)
            // - Custom free-ratio pages with marginMm === 0 size the PDF page media box to exact [pageW, pageW / imgRatio] mm!
            const isBorderless = marginMm <= 0.01;
            const isNearA4Ratio = Math.abs(imgRatio - stdRatio) / stdRatio <= 0.035;
            let pageW = stdW;
            let pageH = stdH;
            let pageFormat = 'a4';

            if (isBorderless && fitMode !== 'fill' && !isNearA4Ratio) {
                pageW = stdW;
                pageH = Math.max(40, Number((stdW / imgRatio).toFixed(2)));
                pageOrient = pageW > pageH ? 'landscape' : 'portrait';
                pageFormat = [pageW, pageH];
            }

            if (outIdx === 0) {
                doc = window.PdfToolbox
                    ? PdfToolbox.createConfiguredJsPdf(jsPDF, pageOrient, { userPassword: password, format: pageFormat })
                    : new jsPDF({ orientation: pageOrient, unit: 'mm', format: pageFormat, compress: true });
            } else {
                doc.addPage(pageFormat, pageOrient);
            }

            let drawW, drawH, dx, dy;
            if (fitMode === 'fill' || isBorderless) {
                drawW = pageW;
                drawH = pageH;
                dx = 0;
                dy = 0;
            } else {
                const availW = Math.max(10, pageW - marginMm * 2);
                const availH = Math.max(10, pageH - marginMm * 2);
                const boxRatio = availW / availH;
                if (imgRatio > boxRatio) {
                    drawW = availW;
                    drawH = availW / imgRatio;
                } else {
                    drawH = availH;
                    drawW = availH * imgRatio;
                }
                dx = (pageW - drawW) * 0.5;
                dy = (pageH - drawH) * 0.5;
            }

            const imgData = window.PdfToolbox
                ? PdfToolbox.composePageForPdfExport(c, origIdx, indices.length, {
                    dpi,
                    compressionLevel: compressLvl,
                    drawWmm: drawW,
                    drawHmm: drawH,
                    watermarkText: watermark,
                    signatures: appState.signatures,
                    isLastSelected: outIdx === indices.length - 1
                })
                : renderCardForPdfAtDpi(c, drawW, drawH, 0, dpi, false);

            doc.addImage(imgData, 'JPEG', dx, dy, drawW, drawH);
        });

        return doc;
    }

    function exportMultiModePDF(skipSavePrompt = false) {
        if (!appState.multiPages.length) {
            setStatus('Chưa có trang tài liệu nào để xuất PDF.', 'error');
            showToast('Hãy thêm ít nhất 1 trang tài liệu!');
            return;
        }
        if (!window.jspdf) {
            setStatus('Thư viện tạo PDF chưa sẵn sàng.', 'error');
            return;
        }
        if (!skipSavePrompt) {
            openSaveFileModal('a4_pdf');
            return;
        }

        const dpi = parseInt(document.getElementById('mpDpi').value, 10) || 300;
        const hasPwd = Boolean((document.getElementById('mpPdfPassword')?.value || '').trim());
        const cleanFilename = VisionAI.formatCleanPdfFilename(
            document.getElementById('mpPdfFilename').value,
            getDefaultTimestampBaseName()
        );
        updateCleanNameHints(true);
        setStatus(`Đang kết xuất PDF${hasPwd ? ' (Đã mã hóa mật khẩu)' : ''} (${dpi} DPI): "${cleanFilename}"...`, 'busy');

        setTimeout(() => {
            try {
                const doc = buildMultiModeJsPdfDocument();
                downloadPdfBlobCleanName(doc, cleanFilename);
                toggleMobileInspectorSheet(false);
                setStatus(`Đã lưu PDF thành công: "${cleanFilename}"${hasPwd ? ' 🔒 Đã khóa mật khẩu' : ''}.`);
                showToast(`✓ Đã lưu: ${cleanFilename}`);
            } catch (err) {
                console.error(err);
                setStatus('Lỗi xuất PDF: ' + err.message, 'error');
                showToast('Xuất PDF thất bại!');
            }
        }, 20);
    }

    function shareMultiModePDF() {
        if (!appState.multiPages.length) {
            showToast('Hãy thêm ít nhất 1 trang A4!');
            return;
        }
        refreshAutoTimestampFilename('a4', false);
        const cleanFilename = VisionAI.formatCleanPdfFilename(
            document.getElementById('mpPdfFilename').value,
            getDefaultTimestampBaseName()
        );
        updateCleanNameHints(true);
        setStatus(`Đang chuẩn bị chia sẻ tệp "${cleanFilename}"...`, 'busy');
        setTimeout(async () => {
            try {
                const doc = buildMultiModeJsPdfDocument();
                await shareOrDownloadPdfBlob(doc, cleanFilename);
            } catch (err) {
                setStatus('Lỗi chia sẻ PDF: ' + err.message, 'error');
            }
        }, 20);
    }

    function buildDualModeJsPdfDocument() {
        const dpi = appState.config.dpi;
        const layout = computeDualA4LayoutMm();
        const { jsPDF } = window.jspdf;
        const pwd = document.getElementById('dualPdfPassword')?.value || '';
        const orient = layout.isPortrait ? 'portrait' : 'landscape';

        const doc = window.PdfToolbox
            ? PdfToolbox.createConfiguredJsPdf(jsPDF, orient, { userPassword: pwd })
            : new jsPDF({ orientation: orient, unit: 'mm', format: 'a4', compress: true });

        if (appState.front.processedCanvas) {
            const imgData = renderCardForPdfAtDpi(
                appState.front.processedCanvas,
                layout.cardW, layout.cardH, layout.radiusMm, dpi, appState.config.cutGuide
            );
            doc.addImage(imgData, 'JPEG', layout.frontPos.x, layout.frontPos.y, layout.cardW, layout.cardH);
        }

        if (appState.back.processedCanvas) {
            const imgData = renderCardForPdfAtDpi(
                appState.back.processedCanvas,
                layout.cardW, layout.cardH, layout.radiusMm, dpi, appState.config.cutGuide
            );
            doc.addImage(imgData, 'JPEG', layout.backPos.x, layout.backPos.y, layout.cardW, layout.cardH);
        }

        return doc;
    }

    function exportDualModePDF(skipSavePrompt = false) {
        if (!appState.front.processedCanvas && !appState.back.processedCanvas) {
            setStatus('Vui lòng nạp ít nhất 1 mặt giấy tờ trước khi xuất PDF.', 'error');
            showToast('Chưa có ảnh giấy tờ để xuất PDF!');
            return;
        }
        if (!window.jspdf) {
            setStatus('Thư viện xuất PDF chưa sẵn sàng.', 'error');
            return;
        }
        if (!skipSavePrompt) {
            openSaveFileModal('dual_pdf');
            return;
        }

        const cleanFilename = VisionAI.formatCleanPdfFilename(
            document.getElementById('dualPdfFilename').value,
            getDefaultTimestampBaseName()
        );
        updateCleanNameHints(true);
        setStatus(`Đang kết xuất PDF chuẩn 1:1 (${appState.config.dpi} DPI): "${cleanFilename}"...`, 'busy');

        setTimeout(() => {
            try {
                const doc = buildDualModeJsPdfDocument();
                downloadPdfBlobCleanName(doc, cleanFilename);
                setStatus(`Đã lưu PDF thành công: "${cleanFilename}" (${appState.config.dpi} DPI).`);
                showToast(`✓ Đã lưu: ${cleanFilename}`);
            } catch (err) {
                console.error(err);
                setStatus('Lỗi xuất PDF: ' + err.message, 'error');
            }
        }, 20);
    }

    function shareDualModePDF() {
        if (!appState.front.processedCanvas && !appState.back.processedCanvas) {
            showToast('Chưa có ảnh giấy tờ để chia sẻ!');
            return;
        }
        refreshAutoTimestampFilename('dual', false);
        const cleanFilename = VisionAI.formatCleanPdfFilename(
            document.getElementById('dualPdfFilename').value,
            getDefaultTimestampBaseName()
        );
        updateCleanNameHints(true);
        setTimeout(async () => {
            try {
                const doc = buildDualModeJsPdfDocument();
                await shareOrDownloadPdfBlob(doc, cleanFilename);
            } catch (err) {
                setStatus('Lỗi chia sẻ PDF: ' + err.message, 'error');
            }
        }, 20);
    }

    function getA4PagePrintDataUrl(page) {
        const autoPrintCrisp = Boolean(document.getElementById('chkAutoPrintCrisp')?.checked);
        if (autoPrintCrisp && page.warpedCanvas && (page.bgMode === 'clear_natural' || page.bgMode === 'original')) {
            const printCanvas = VisionAI.enhanceDocumentCanvas(page.warpedCanvas, {
                fineRotate: page.fineRotate,
                bgMode: 'print_crisp',
                brightness: page.brightness,
                contrast: page.contrast,
                omniFix: page.omniFix
            });
            return printCanvas.toDataURL('image/jpeg', 0.96);
        }
        return page.dataUrl;
    }

    function prepareMultiModePrintArea() {
        const orientOpt = document.getElementById('mpOrient').value;
        const fitMode   = document.getElementById('mpFitMode').value;
        const marginMm  = Math.max(0, parseFloat(document.getElementById('mpMarginMm').value) || 0);
        const firstPage = appState.multiPages[0];
        const effectiveOrient = orientOpt === 'auto'
            ? (firstPage && firstPage.processedCanvas && firstPage.processedCanvas.width > firstPage.processedCanvas.height ? 'landscape' : 'portrait')
            : (orientOpt === 'landscape' ? 'landscape' : 'portrait');
        updateDynamicPrintPageStyle(effectiveOrient);

        const pageW = effectiveOrient === 'landscape' ? 297 : 210;
        const pageH = effectiveOrient === 'landscape' ? 210 : 297;
        const stdRatio = pageW / pageH;
        const isBorderless = marginMm <= 0.01;
        const printArea = document.getElementById('print-area');

        printArea.innerHTML = appState.multiPages.map(page => {
            const c = page.processedCanvas;
            const imgRatio = c.width / Math.max(1, c.height);
            const isNearA4 = Math.abs(imgRatio - stdRatio) / stdRatio <= 0.035;
            const printImgSrc = getA4PagePrintDataUrl(page);
            if (fitMode === 'fill' || (isBorderless && isNearA4)) {
                return `
                    <div class="print-sheet ${effectiveOrient}">
                        <img src="${printImgSrc}" style="width:100%; height:100%; object-fit:fill; display:block;">
                    </div>
                `;
            }
            const availW = pageW - marginMm * 2;
            const availH = pageH - marginMm * 2;
            let drawW, drawH;
            if (imgRatio > availW / availH) {
                drawW = availW;
                drawH = availW / imgRatio;
            } else {
                drawH = availH;
                drawW = availH * imgRatio;
            }
            const left = (pageW - drawW) * 0.5;
            const top  = (pageH - drawH) * 0.5;
            return `
                <div class="print-sheet ${effectiveOrient}">
                    <div class="print-card-box" style="left:${left}mm; top:${top}mm; width:${drawW}mm; height:${drawH}mm;">
                        <img src="${printImgSrc}" alt="">
                    </div>
                </div>
            `;
        }).join('');
    }

    function printMultiModeA4() {
        if (!appState.multiPages.length) {
            showToast('Hãy thêm ít nhất 1 trang A4 trước khi in!');
            return;
        }
        prepareMultiModePrintArea();
        const autoPrintCrisp = Boolean(document.getElementById('chkAutoPrintCrisp')?.checked);
        setStatus(`Đang mở hộp thoại in ${appState.multiPages.length} trang A4 tràn khít 100%${autoPrintCrisp ? ' (Đã tối ưu Màu chuẩn In sắc nét)' : ''}...`);
        setTimeout(() => window.print(), 90);
    }

    function printDualModeA4() {
        if (!appState.front.finalDataUrl && !appState.back.finalDataUrl) {
            showToast('Chưa có ảnh giấy tờ để in!');
            return;
        }
        const layout = computeDualA4LayoutMm();
        updateDynamicPrintPageStyle(layout.isPortrait ? 'portrait' : 'landscape');
        buildDualPrintAreaDom(layout, true);
        setStatus('Đang mở hộp thoại in A4 chuẩn 1:1 (Đã tối ưu Màu chuẩn In chống mờ & tối)...');
        setTimeout(() => window.print(), 90);
    }

    /* =========================================================================
       10. SMARTPHONE BOTTOM DOCK QUICK ACTIONS
       ========================================================================= */

    function mobileDockAddFile() {
        if (appState.mode === 'a4') {
            document.getElementById('a4FilesInput').click();
        } else {
            const target = getNextSmartDualTargetSide(appState.mobileDualPane === 'back' ? 'back' : 'front');
            document.getElementById('fileInput_' + target).click();
        }
    }

    function mobileDockOpenSettings() {
        if (appState.mode === 'a4') {
            toggleMobileInspectorSheet();
        } else {
            switchMobileDualPane('preview');
        }
    }

    function mobileDockTriggerScan() {
        if (appState.mode === 'a4') {
            triggerSmartCamera('a4');
        } else {
            const target = getNextSmartDualTargetSide(appState.mobileDualPane === 'back' ? 'back' : 'front');
            triggerSmartCamera(target);
        }
    }

    function mobileDockPrint() {
        if (appState.mode === 'a4') printMultiModeA4();
        else printDualModeA4();
    }

    function mobileDockExportPdf() {
        if (appState.mode === 'a4') exportMultiModePDF();
        else exportDualModePDF();
    }

    /* =========================================================================
       11. PURE-JS ISO/IEC 18004 QR CODE SVG GENERATOR (ZERO EXTERNAL DEPS)
       ========================================================================= */

    function buildIsoQrMatrix(text) {
        const bytes = Array.from(new TextEncoder().encode(text));
        // Version capacities for Byte Mode, ECC Level L (1..6)
        const V_TABLE = [
            null,
            { total: 26,  ec: 7,  cap: 17,  align: [] },
            { total: 44,  ec: 10, cap: 32,  align: [6, 18] },
            { total: 70,  ec: 15, cap: 53,  align: [6, 22] },
            { total: 100, ec: 20, cap: 78,  align: [6, 26] },
            { total: 134, ec: 26, cap: 106, align: [6, 30] },
            { total: 172, ec: 18, blocks: 2, cap: 134, align: [6, 34] }
        ];

        let ver = 1;
        while (ver <= 6 && bytes.length > V_TABLE[ver].cap) ver++;
        if (ver > 6) return null;

        const info = V_TABLE[ver];
        const numBlocks = info.blocks || 1;
        const dataCwTotal = info.total - info.ec * numBlocks;

        // Pack bit stream: Mode 0100 (4 bits) + Length (8 bits) + Bytes + Terminator + Pad 0xEC/0x11
        const bits = [];
        const pushBits = (val, len) => {
            for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
        };
        pushBits(0b0100, 4);
        pushBits(bytes.length, 8);
        bytes.forEach(b => pushBits(b, 8));
        const maxBits = dataCwTotal * 8;
        for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
        while (bits.length % 8 !== 0) bits.push(0);

        const dataBytes = [];
        for (let i = 0; i < bits.length; i += 8) {
            let b = 0;
            for (let k = 0; k < 8; k++) b = (b << 1) | bits[i + k];
            dataBytes.push(b);
        }
        let padToggle = true;
        while (dataBytes.length < dataCwTotal) {
            dataBytes.push(padToggle ? 0xEC : 0x11);
            padToggle = !padToggle;
        }

        // GF(256) with primitive polynomial 0x11D
        const exp = new Uint8Array(512);
        const log = new Uint8Array(256);
        let x = 1;
        for (let i = 0; i < 255; i++) {
            exp[i] = x;
            log[x] = i;
            x <<= 1;
            if (x & 0x100) x ^= 0x11D;
        }
        for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
        const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : exp[log[a] + log[b]]);

        // Generator polynomial of degree info.ec
        let gen = [1];
        for (let i = 0; i < info.ec; i++) {
            const next = new Array(gen.length + 1).fill(0);
            for (let j = 0; j < gen.length; j++) {
                next[j] ^= gen[j];
                next[j + 1] ^= gfMul(gen[j], exp[i]);
            }
            gen = next;
        }

        const rsEncode = (msg) => {
            const rem = new Uint8Array(info.ec);
            for (let i = 0; i < msg.length; i++) {
                const factor = msg[i] ^ rem[0];
                for (let j = 0; j < info.ec - 1; j++) rem[j] = rem[j + 1];
                rem[info.ec - 1] = 0;
                for (let j = 0; j < info.ec; j++) {
                    rem[j] ^= gfMul(gen[j + 1], factor);
                }
            }
            return Array.from(rem);
        };

        const blockLen = dataCwTotal / numBlocks;
        const dBlocks = [], eBlocks = [];
        for (let b = 0; b < numBlocks; b++) {
            const slice = dataBytes.slice(b * blockLen, (b + 1) * blockLen);
            dBlocks.push(slice);
            eBlocks.push(rsEncode(slice));
        }

        const finalCw = [];
        for (let i = 0; i < blockLen; i++) {
            for (let b = 0; b < numBlocks; b++) finalCw.push(dBlocks[b][i]);
        }
        for (let i = 0; i < info.ec; i++) {
            for (let b = 0; b < numBlocks; b++) finalCw.push(eBlocks[b][i]);
        }

        const size = ver * 4 + 17;
        const modules = Array.from({ length: size }, () => new Uint8Array(size));
        const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

        const setFunc = (r, c, val) => {
            if (r < 0 || r >= size || c < 0 || c >= size) return;
            modules[r][c] = val ? 1 : 0;
            isFunc[r][c] = 1;
        };

        const placeFinder = (r0, c0) => {
            for (let dr = -1; dr <= 7; dr++) {
                for (let dc = -1; dc <= 7; dc++) {
                    const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
                    const onRing = dr === 0 || dr === 6 || dc === 0 || dc === 6;
                    const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
                    setFunc(r0 + dr, c0 + dc, inOuter && (onRing || inCore));
                }
            }
        };

        placeFinder(0, 0);
        placeFinder(0, size - 7);
        placeFinder(size - 7, 0);

        for (let i = 8; i < size - 8; i++) {
            setFunc(6, i, i % 2 === 0);
            setFunc(i, 6, i % 2 === 0);
        }

        if (info.align.length) {
            for (const r of info.align) {
                for (const c of info.align) {
                    if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
                    for (let dr = -2; dr <= 2; dr++) {
                        for (let dc = -2; dc <= 2; dc++) {
                            setFunc(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
                        }
                    }
                }
            }
        }

        // Reserve format info & dark module
        for (let i = 0; i <= 8; i++) {
            if (i !== 6) {
                setFunc(8, i, false);
                setFunc(i, 8, false);
            }
        }
        for (let i = 0; i < 8; i++) {
            setFunc(8, size - 1 - i, false);
            setFunc(size - 1 - i, 8, false);
        }
        setFunc(size - 8, 8, true);

        // Zig-zag data placement
        let bitIdx = 0;
        const totalBits = finalCw.length * 8;
        let upward = true;
        for (let right = size - 1; right >= 1; right -= 2) {
            if (right === 6) right = 5;
            for (let vert = 0; vert < size; vert++) {
                const r = upward ? (size - 1 - vert) : vert;
                for (let j = 0; j < 2; j++) {
                    const c = right - j;
                    if (!isFunc[r][c]) {
                        let bit = 0;
                        if (bitIdx < totalBits) {
                            bit = (finalCw[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
                            bitIdx++;
                        }
                        // Apply Mask 0: (r + c) % 2 === 0
                        if ((r + c) % 2 === 0) bit ^= 1;
                        modules[r][c] = bit;
                    }
                }
            }
            upward = !upward;
        }

        // Format info for ECC Level L (01) + Mask 0 (000) -> BCH & XOR 0x5412 = 0x77C4
        const fmt = 0x77C4;
        const fmtBitsMsb = [];
        for (let i = 14; i >= 0; i--) fmtBitsMsb.push((fmt >> i) & 1);
        for (let i = 0; i <= 5; i++) setFunc(8, i, fmtBitsMsb[i]);
        setFunc(8, 7, fmtBitsMsb[6]);
        setFunc(8, 8, fmtBitsMsb[7]);
        setFunc(7, 8, fmtBitsMsb[8]);
        for (let i = 9; i < 15; i++) setFunc(14 - i, 8, fmtBitsMsb[i]);
        for (let i = 0; i < 7; i++) setFunc(size - 1 - i, 8, fmtBitsMsb[i]);
        for (let i = 7; i < 15; i++) setFunc(8, size - 15 + i, fmtBitsMsb[i]);

        return modules;
    }

    function renderQrSvgHtml(url) {
        const mat = buildIsoQrMatrix(url);
        if (!mat) {
            return `<div style="padding:18px; font-size:12px; color:#334155;">${escapeHtml(url)}</div>`;
        }
        const n = mat.length;
        const quiet = 3;
        const total = n + quiet * 2;
        let rects = '';
        for (let r = 0; r < n; r++) {
            for (let c = 0; c < n; c++) {
                if (mat[r][c]) {
                    rects += `<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1" rx="0.16"/>`;
                }
            }
        }
        return `<svg width="196" height="196" viewBox="0 0 ${total} ${total}" fill="#0b172a" xmlns="http://www.w3.org/2000/svg"><rect width="${total}" height="${total}" fill="#ffffff"/>${rects}</svg>`;
    }

    async function openQrConnectModal() {
        document.getElementById('qrModal').classList.remove('hidden');
        let urls = [window.location.href];
        const host = window.location.hostname || '';
        const isLocalLan =
            host === 'localhost' ||
            host === '127.0.0.1' ||
            /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);

        if (isLocalLan) {
            try {
                const resp = await fetch('./server-info.json', { cache: 'no-store' });
                if (resp.ok) {
                    const data = await resp.json();
                    if (Array.isArray(data.lanUrls) && data.lanUrls.length > 0) {
                        urls = data.lanUrls;
                    }
                }
            } catch (_) {
                // Static HTTP server fallback
            }
        }

        const primaryUrl = urls[0];
        document.getElementById('qrSvgContainer').innerHTML = renderQrSvgHtml(primaryUrl);
        document.getElementById('qrUrlList').innerHTML = urls.map(u => `
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 11px; border-radius:11px; background:var(--lg-fill-well); border:1px solid var(--lg-border-outer); font-size:12.5px; font-weight:700;">
                <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(u)}</span>
                <button class="btn btn-sm" onclick="navigator.clipboard?.writeText('${escapeHtml(u)}'); showToast('Đã sao chép địa chỉ HTTP!');">Chép</button>
            </div>
        `).join('');
    }

    function closeQrConnectModal() {
        document.getElementById('qrModal').classList.add('hidden');
    }

    /* =========================================================================
       11B. v3.0 STUDIO SUITE: OMNIFIX, ERASER, OCR 41 LANGS, IMAGE TRANSLATE,
            E-SIGNATURE, BI-DIRECTIONAL OFFICE CONVERT & VAULT CLOUD SYNC
       ========================================================================= */

    function downloadBlobCleanName(blob, cleanFilename) {
        const safeName = String(cleanFilename || 'Tai lieu scan A4').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
        if (window.MobileNative) {
            MobileNative.saveOrShareBlobClean(blob, safeName, blob?.type || 'application/octet-stream', false);
            return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = safeName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 12000);
    }

    function dataUrlToCanvas(dataUrl) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
                const c = document.createElement('canvas');
                c.width = img.naturalWidth || img.width || 1240;
                c.height = img.naturalHeight || img.height || 1754;
                const ctx = c.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, c.width, c.height);
                ctx.drawImage(img, 0, 0);
                resolve(c);
            };
            img.onerror = () => reject(new Error('Không thể khôi phục trang ảnh từ dữ liệu lưu trữ.'));
            img.src = dataUrl;
        });
    }

    /* --- 11B.1 OmniFix 6-Layer AI Cleaning & Before/After Split Slider --- */

    function toggleOmniFixDrawer() {
        const drawer = document.getElementById('omniFixDrawer');
        const btn = document.getElementById('btnToggleOmniFix');
        if (!drawer) return;
        const willOpen = drawer.classList.contains('hidden');
        drawer.classList.toggle('hidden', !willOpen);
        if (btn) btn.classList.toggle('btn-primary', willOpen);
    }

    function onOmniFixToggleChange() {
        const page = getSelectedA4Page();
        if (!page) return;
        page.omniFix = {
            removeShadowsAndGlare: Boolean(document.getElementById('chkOmniGlare')?.checked),
            removeCreasesAndStains: Boolean(document.getElementById('chkOmniCreases')?.checked),
            removeFingerOcclusion: Boolean(document.getElementById('chkOmniFinger')?.checked),
            removeBleedThrough: Boolean(document.getElementById('chkOmniBleed')?.checked),
            removeScreenMoire: Boolean(document.getElementById('chkOmniMoire')?.checked),
            removeHandwriting: Boolean(document.getElementById('chkOmniHandwriting')?.checked)
        };
        reprocessA4PageEnhancement(page);
        renderMultiPagesGrid();
        syncActiveA4StageUI();
    }

    function applyCurrentOmniFixToAllPages() {
        const active = getSelectedA4Page();
        if (!active || !appState.multiPages.length) return;
        const template = Object.assign({}, active.omniFix || {});
        appState.multiPages.forEach(p => {
            p.omniFix = Object.assign({}, template);
            reprocessA4PageEnhancement(p);
        });
        renderMultiPagesGrid();
        syncActiveA4StageUI();
        showToast(`Đã áp dụng OmniFix AI cho toàn bộ ${appState.multiPages.length} trang!`);
    }

    function updateCompareSplitVisual(pct) {
        const clamped = Math.max(4, Math.min(96, Number(pct) || 50));
        appState.compareSplitPct = clamped;
        const clip = document.getElementById('compareBeforeClip');
        const line = document.getElementById('compareDividerLine');
        if (clip) clip.style.clipPath = `inset(0 ${(100 - clamped).toFixed(2)}% 0 0)`;
        if (line) line.style.left = `${clamped.toFixed(2)}%`;
    }

    function toggleCompareSlider(forceState) {
        const page = getSelectedA4Page();
        if (!page) {
            showToast('Hãy thêm ít nhất 1 trang tài liệu để so sánh Trước/Sau!');
            return;
        }
        const next = typeof forceState === 'boolean' ? forceState : !appState.compareActive;
        appState.compareActive = next;
        const overlay = document.getElementById('compareSplitOverlay');
        const btn = document.getElementById('btnToggleCompare');
        if (overlay) overlay.classList.toggle('hidden', !next);
        if (btn) btn.classList.toggle('btn-primary', next);
        if (next) {
            syncActiveA4StageUI();
            updateCompareSplitVisual(appState.compareSplitPct);
            showToast('Kéo thanh trượt ‹ › để đối chiếu Trước và Sau làm sạch AI');
        }
    }

    function setupCompareSliderEvents() {
        const box = document.getElementById('a4PreviewStageBox');
        const line = document.getElementById('compareDividerLine');
        if (!box || !line) return;

        let dragging = false;
        const updateFromEvent = (e) => {
            const pt = e.touches ? e.touches[0] : e;
            const rect = box.getBoundingClientRect();
            if (!rect.width) return;
            const pct = ((pt.clientX - rect.left) / rect.width) * 100;
            updateCompareSplitVisual(pct);
        };

        const onStart = (e) => {
            if (!appState.compareActive) return;
            dragging = true;
            e.preventDefault();
            updateFromEvent(e);
        };
        const onMove = (e) => {
            if (!dragging) return;
            e.preventDefault();
            updateFromEvent(e);
        };
        const onEnd = () => { dragging = false; };

        line.addEventListener('mousedown', onStart);
        box.addEventListener('mousedown', (e) => { if (appState.compareActive) onStart(e); });
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onEnd);

        line.addEventListener('touchstart', onStart, { passive: false });
        box.addEventListener('touchstart', (e) => { if (appState.compareActive) onStart(e); }, { passive: false });
        window.addEventListener('touchmove', onMove, { passive: false });
        window.addEventListener('touchend', onEnd);
    }

    /* --- 11B.2 Smart Inpaint Eraser Modal (Remove Fingers, Stains, Staples) --- */

    let _eraserDrawing = false;
    let _eraserLastPt = null;

    function openEraserModal() {
        const page = getSelectedA4Page();
        if (!page || !page.warpedCanvas) {
            showToast('Hãy chọn 1 trang tài liệu trước khi mở Cọ tẩy AI!');
            return;
        }
        const work = document.getElementById('eraserWorkCanvas');
        work.width = page.warpedCanvas.width;
        work.height = page.warpedCanvas.height;
        work.getContext('2d').drawImage(page.warpedCanvas, 0, 0);
        appState.eraserUndoStack = [];
        document.getElementById('eraserModal').classList.remove('hidden');
    }

    function closeEraserModal() {
        _eraserDrawing = false;
        _eraserLastPt = null;
        appState.eraserUndoStack = [];
        document.getElementById('eraserModal')?.classList.add('hidden');
    }

    function undoEraserStroke() {
        if (!appState.eraserUndoStack.length) {
            showToast('Không còn thao tác tẩy nào để hoàn tác.');
            return;
        }
        const work = document.getElementById('eraserWorkCanvas');
        const snap = appState.eraserUndoStack.pop();
        work.getContext('2d').putImageData(snap, 0, 0);
    }

    function applyEraserResult() {
        const page = getSelectedA4Page();
        const work = document.getElementById('eraserWorkCanvas');
        if (!page || !work || !work.width) {
            closeEraserModal();
            return;
        }
        page.warpedCanvas = cloneCanvas(work);
        page._proxyCanvas = buildPreviewProxyCanvas(page.warpedCanvas, 920);
        reprocessA4PageEnhancement(page);
        refreshAutoTimestampFilename('a4', false);
        renderMultiPagesGrid();
        syncActiveA4StageUI();
        closeEraserModal();
        setStatus('Đã áp dụng Cọ tẩy thông minh AI và làm phẳng nền trang.');
        showToast('Đã lưu kết quả tẩy sạch!');
    }

    function setupEraserCanvasEvents() {
        const work = document.getElementById('eraserWorkCanvas');
        if (!work) return;

        const mapPointAndRadius = (e) => {
            const pt = e.touches ? e.touches[0] : e;
            const rect = work.getBoundingClientRect();
            const scaleX = work.width / Math.max(1, rect.width);
            const scaleY = work.height / Math.max(1, rect.height);
            const x = Math.max(0, Math.min(work.width - 1, (pt.clientX - rect.left) * scaleX));
            const y = Math.max(0, Math.min(work.height - 1, (pt.clientY - rect.top) * scaleY));
            const uiRadius = parseInt(document.getElementById('eraserRadiusSlider')?.value, 10) || 24;
            const radius = Math.max(6, Math.round(uiRadius * ((scaleX + scaleY) * 0.5)));
            return { x, y, radius };
        };

        const startStroke = (e) => {
            if (!work.width) return;
            e.preventDefault();
            const ctx = work.getContext('2d');
            if (appState.eraserUndoStack.length >= 10) appState.eraserUndoStack.shift();
            appState.eraserUndoStack.push(ctx.getImageData(0, 0, work.width, work.height));
            _eraserDrawing = true;
            const p = mapPointAndRadius(e);
            VisionAI.inpaintCanvasBrush(work, p.x, p.y, p.radius);
            _eraserLastPt = p;
        };

        const moveStroke = (e) => {
            if (!_eraserDrawing) return;
            e.preventDefault();
            const p = mapPointAndRadius(e);
            if (_eraserLastPt) {
                const dist = Math.hypot(p.x - _eraserLastPt.x, p.y - _eraserLastPt.y);
                const step = Math.max(3, p.radius * 0.36);
                const steps = Math.max(1, Math.ceil(dist / step));
                for (let i = 1; i <= steps; i++) {
                    const t = i / steps;
                    VisionAI.inpaintCanvasBrush(
                        work,
                        _eraserLastPt.x + (p.x - _eraserLastPt.x) * t,
                        _eraserLastPt.y + (p.y - _eraserLastPt.y) * t,
                        p.radius
                    );
                }
            } else {
                VisionAI.inpaintCanvasBrush(work, p.x, p.y, p.radius);
            }
            _eraserLastPt = p;
        };

        const endStroke = () => {
            _eraserDrawing = false;
            _eraserLastPt = null;
        };

        work.addEventListener('mousedown', startStroke);
        window.addEventListener('mousemove', moveStroke);
        window.addEventListener('mouseup', endStroke);
        work.addEventListener('touchstart', startStroke, { passive: false });
        window.addEventListener('touchmove', moveStroke, { passive: false });
        window.addEventListener('touchend', endStroke);
    }

    /* --- 11B.3 41-Language OCR & In-Place Image Translation Studio --- */

    function initOcrAndTranslateSelects() {
        const ocrSel = document.getElementById('ocrLangSelect');
        const trSel = document.getElementById('translateTargetSelect');
        if (ocrSel && window.OcrTranslate) {
            ocrSel.innerHTML = OcrTranslate.OCR_LANGUAGES.map(l =>
                `<option value="${escapeHtml(l.code)}">${escapeHtml(l.label)}</option>`
            ).join('');
        }
        if (trSel && window.OcrTranslate) {
            trSel.innerHTML = OcrTranslate.TRANSLATE_TARGETS.map(t =>
                `<option value="${escapeHtml(t.code)}">${escapeHtml(t.label)}</option>`
            ).join('');
            trSel.value = 'en';
        }
        const ocrArea = document.getElementById('ocrResultText');
        if (ocrArea) {
            ocrArea.addEventListener('input', () => {
                const page = getSelectedA4Page();
                if (page) page.ocrText = ocrArea.value;
            });
        }
    }

    function getActiveOcrTarget() {
        if (appState.mode === 'a4') {
            const page = getSelectedA4Page();
            return page ? { canvas: page.processedCanvas, page } : null;
        }
        const slot = appState[appState.activeStage]?.processedCanvas
            ? appState[appState.activeStage]
            : (appState.front.processedCanvas ? appState.front : appState.back);
        return slot && slot.processedCanvas ? { canvas: slot.processedCanvas, page: slot } : null;
    }

    function updateOcrProgressUI(visible, label = '', pct = 0) {
        const box = document.getElementById('ocrProgressBox');
        const lbl = document.getElementById('ocrProgressLabel');
        const pctEl = document.getElementById('ocrProgressPct');
        const fill = document.getElementById('ocrProgressFill');
        if (!box) return;
        box.classList.toggle('hidden', !visible);
        if (lbl) lbl.textContent = label;
        if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;
        if (fill) fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    }

    function openOcrModal() {
        const target = getActiveOcrTarget();
        if (!target) {
            showToast('Hãy nạp ít nhất 1 trang tài liệu trước khi chạy OCR & Dịch ảnh!');
            return;
        }
        const ocrArea = document.getElementById('ocrResultText');
        const chip = document.getElementById('ocrConfChip');
        if (ocrArea) ocrArea.value = target.page.ocrText || '';
        if (chip) {
            chip.textContent = target.page.ocrResult
                ? `Độ chính xác ${Math.round(target.page.ocrResult.confidence || 0)}%`
                : 'Sẵn sàng nhận diện (41 ngôn ngữ)';
        }
        document.getElementById('ocrModal').classList.remove('hidden');
    }

    function closeOcrModal() {
        document.getElementById('ocrModal')?.classList.add('hidden');
        updateOcrProgressUI(false);
    }

    async function runOcrOnCurrentPage() {
        const target = getActiveOcrTarget();
        if (!target || !window.OcrTranslate) {
            showToast('Chưa có trang tài liệu để nhận diện chữ.');
            return null;
        }
        const lang = document.getElementById('ocrLangSelect')?.value || 'vie+eng';
        const btn = document.getElementById('btnRunOcrPage');
        if (btn) btn.disabled = true;
        updateOcrProgressUI(true, 'Đang khởi chạy Engine OCR 41 ngôn ngữ...', 5);

        try {
            const res = await OcrTranslate.recognizeCanvasOcr(target.canvas, lang, (prog) => {
                updateOcrProgressUI(true, prog.status || 'Đang đọc chữ AI...', prog.pct || 25);
            });
            target.page.ocrResult = res;
            target.page.ocrText = res.fullText || '';
            document.getElementById('ocrResultText').value = target.page.ocrText;
            const chip = document.getElementById('ocrConfChip');
            if (chip) {
                chip.textContent = `Độ tin cậy ${Math.round(res.confidence || 0)}% • ${(res.lines || []).length} dòng`;
                chip.classList.add('loaded');
            }
            setStatus(`Đã nhận diện OCR thành công (${(res.lines || []).length} dòng văn bản).`);
            showToast('Đã trích xuất văn bản OCR thành công!');
            return res;
        } catch (err) {
            setStatus('Lỗi nhận diện OCR: ' + err.message, 'error');
            showToast('Lỗi OCR: ' + err.message);
            return null;
        } finally {
            if (btn) btn.disabled = false;
            setTimeout(() => updateOcrProgressUI(false), 600);
        }
    }

    async function runOcrOnAllPages() {
        if (!appState.multiPages.length || !window.OcrTranslate) {
            return runOcrOnCurrentPage();
        }
        const lang = document.getElementById('ocrLangSelect')?.value || 'vie+eng';
        const btn = document.getElementById('btnRunOcrAll');
        if (btn) btn.disabled = true;
        const combined = [];

        try {
            for (let i = 0; i < appState.multiPages.length; i++) {
                const p = appState.multiPages[i];
                const res = await OcrTranslate.recognizeCanvasOcr(p.processedCanvas, lang, (prog) => {
                    const totalPct = ((i + (prog.pct || 0) / 100) / appState.multiPages.length) * 100;
                    updateOcrProgressUI(true, `Trang ${i + 1}/${appState.multiPages.length}: ${prog.status}`, totalPct);
                });
                p.ocrResult = res;
                p.ocrText = res.fullText || '';
                combined.push(`--- TRANG ${i + 1}: ${p.name} ---\n${p.ocrText}`);
            }
            document.getElementById('ocrResultText').value = combined.join('\n\n');
            document.getElementById('ocrConfChip').textContent = `Đã OCR ${appState.multiPages.length} trang`;
            showToast(`Đã hoàn tất OCR toàn bộ ${appState.multiPages.length} trang!`);
        } catch (err) {
            showToast('Lỗi OCR hàng loạt: ' + err.message);
        } finally {
            if (btn) btn.disabled = false;
            setTimeout(() => updateOcrProgressUI(false), 600);
        }
    }

    function copyOcrText() {
        const text = (document.getElementById('ocrResultText')?.value || '').trim();
        if (!text) {
            showToast('Chưa có văn bản OCR để sao chép!');
            return;
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(() => showToast('Đã sao chép văn bản OCR vào Clipboard!'));
        }
    }

    async function runImageTranslation() {
        const target = getActiveOcrTarget();
        if (!target || !window.OcrTranslate) return;

        const btn = document.getElementById('btnRunImageTranslate');
        if (btn) btn.disabled = true;

        try {
            let ocrRes = target.page.ocrResult;
            if (!ocrRes || !Array.isArray(ocrRes.lines) || !ocrRes.lines.length) {
                ocrRes = await runOcrOnCurrentPage();
            }

            const manualText = (document.getElementById('ocrResultText')?.value || '').trim();
            const hasBoxes = ocrRes && Array.isArray(ocrRes.lines) && ocrRes.lines.length > 0;
            const sourceLines = hasBoxes
                ? ocrRes.lines.map(l => l.text)
                : manualText.split(/\r?\n/).map(s => s.trim()).filter(Boolean);

            if (!sourceLines.length) {
                showToast('Không tìm thấy dòng chữ nào trên trang để dịch!');
                return;
            }

            const targetLang = document.getElementById('translateTargetSelect')?.value || 'vi';
            const ocrCode = document.getElementById('ocrLangSelect')?.value || 'vie+eng';
            const langEntry = OcrTranslate.OCR_LANGUAGES.find(l => l.code === ocrCode);
            const sourceIso = ocrCode === 'vie+eng' ? 'auto' : (langEntry?.iso || 'auto');

            updateOcrProgressUI(true, 'Đang dịch thuật AI & phủ lớp chữ lên hình ảnh...', 55);
            const translatedLines = await OcrTranslate.translateTextLines(sourceLines, targetLang, sourceIso);
            document.getElementById('translatedResultText').value = translatedLines.join('\n');

            if (hasBoxes) {
                appState.lastTranslatedCanvas = OcrTranslate.renderTranslatedImageCanvas(
                    target.canvas,
                    ocrRes.lines,
                    translatedLines
                );
                document.getElementById('translatedImagePreview').src =
                    appState.lastTranslatedCanvas.toDataURL('image/jpeg', 0.93);
                document.getElementById('translatedImgWrap').classList.remove('hidden');
            }
            updateOcrProgressUI(true, 'Đã hoàn tất Hình ảnh dịch!', 100);
            showToast('Đã dịch văn bản & tạo Hình ảnh dịch thành công!');
        } catch (err) {
            setStatus('Lỗi dịch hình ảnh: ' + err.message, 'error');
            showToast('Lỗi dịch: ' + err.message);
        } finally {
            if (btn) btn.disabled = false;
            setTimeout(() => updateOcrProgressUI(false), 700);
        }
    }

    function applyTranslatedImageToPage() {
        const page = getSelectedA4Page();
        if (!page || !appState.lastTranslatedCanvas) {
            showToast('Chưa có ảnh dịch để áp dụng!');
            return;
        }
        page.warpedCanvas = cloneCanvas(appState.lastTranslatedCanvas);
        page.processedCanvas = cloneCanvas(appState.lastTranslatedCanvas);
        page.dataUrl = page.processedCanvas.toDataURL('image/jpeg', 0.94);
        renderMultiPagesGrid();
        syncActiveA4StageUI();
        closeOcrModal();
        showToast('Đã thay thế trang hiện tại bằng Hình ảnh đã dịch!');
    }

    function downloadTranslatedImage() {
        if (!appState.lastTranslatedCanvas) return;
        const base = document.getElementById('mpPdfFilename')?.value || 'Tai lieu scan A4';
        const cleanName = PdfToolbox.formatCleanFilename(
            base.replace(/\.pdf$/i, '') + ' Ban dich AI',
            'jpg',
            'Anh dich AI'
        );
        appState.lastTranslatedCanvas.toBlob((blob) => {
            if (blob) {
                downloadBlobCleanName(blob, cleanName);
                showToast(`Đã tải ảnh dịch: ${cleanName}`);
            }
        }, 'image/jpeg', 0.94);
    }

    /* --- 11B.4 Electronic Signature & Transparent Stamp Studio --- */

    let _sigDrawing = false;
    let _sigHasInk = false;
    let _sigLast = null;

    function setupSignaturePadEvents() {
        const pad = document.getElementById('sigPadCanvas');
        if (!pad) return;
        const ctx = pad.getContext('2d');
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3.0;
        ctx.strokeStyle = document.getElementById('sigInkColor')?.value || '#0f3d99';

        const getPt = (e) => {
            const pt = e.touches ? e.touches[0] : e;
            const rect = pad.getBoundingClientRect();
            return {
                x: (pt.clientX - rect.left) * (pad.width / Math.max(1, rect.width)),
                y: (pt.clientY - rect.top) * (pad.height / Math.max(1, rect.height))
            };
        };

        const down = (e) => {
            e.preventDefault();
            _sigDrawing = true;
            _sigHasInk = true;
            _sigLast = getPt(e);
            ctx.strokeStyle = document.getElementById('sigInkColor')?.value || '#0f3d99';
            ctx.beginPath();
            ctx.moveTo(_sigLast.x, _sigLast.y);
            ctx.lineTo(_sigLast.x + 0.1, _sigLast.y + 0.1);
            ctx.stroke();
        };

        const move = (e) => {
            if (!_sigDrawing) return;
            e.preventDefault();
            const cur = getPt(e);
            const midX = (_sigLast.x + cur.x) * 0.5;
            const midY = (_sigLast.y + cur.y) * 0.5;
            ctx.beginPath();
            ctx.moveTo(_sigLast.x, _sigLast.y);
            ctx.quadraticCurveTo(_sigLast.x, _sigLast.y, midX, midY);
            ctx.lineTo(cur.x, cur.y);
            ctx.stroke();
            _sigLast = cur;
        };

        const up = () => {
            _sigDrawing = false;
            _sigLast = null;
        };

        pad.addEventListener('mousedown', down);
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
        pad.addEventListener('touchstart', down, { passive: false });
        window.addEventListener('touchmove', move, { passive: false });
        window.addEventListener('touchend', up);
    }

    function openSignatureModal() {
        renderActiveSignaturesList();
        document.getElementById('signModal').classList.remove('hidden');
    }

    function closeSignatureModal() {
        document.getElementById('signModal')?.classList.add('hidden');
    }

    function updateSigPadColor() {
        const pad = document.getElementById('sigPadCanvas');
        if (!pad) return;
        pad.getContext('2d').strokeStyle = document.getElementById('sigInkColor')?.value || '#0f3d99';
    }

    function clearSigPad() {
        const pad = document.getElementById('sigPadCanvas');
        if (!pad) return;
        pad.getContext('2d').clearRect(0, 0, pad.width, pad.height);
        _sigHasInk = false;
    }

    async function handleSignatureImageUpload(event) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file || !window.PdfToolbox) return;

        try {
            const decoded = await decodeFileToCanvases(file, false);
            if (!decoded.length) return;
            const transparent = PdfToolbox.extractTransparentSignatureCanvas(decoded[0].canvas, 'original');
            const pad = document.getElementById('sigPadCanvas');
            const ctx = pad.getContext('2d');
            ctx.clearRect(0, 0, pad.width, pad.height);

            const ratio = Math.min((pad.width - 24) / transparent.width, (pad.height - 16) / transparent.height);
            const dw = Math.round(transparent.width * ratio);
            const dh = Math.round(transparent.height * ratio);
            ctx.drawImage(transparent, Math.round((pad.width - dw) * 0.5), Math.round((pad.height - dh) * 0.5), dw, dh);
            _sigHasInk = true;
            showToast('AI đã tách nền trắng chữ ký / con dấu thành công!');
        } catch (err) {
            showToast('Lỗi nạp ảnh chữ ký: ' + err.message);
        }
    }

    function cropSignatureAlphaBounds(srcCanvas) {
        const ctx = srcCanvas.getContext('2d');
        const { width, height } = srcCanvas;
        const data = ctx.getImageData(0, 0, width, height).data;
        let minX = width, minY = height, maxX = -1, maxY = -1;

        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                if (data[(y * width + x) * 4 + 3] > 16) {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }
        if (maxX < minX || maxY < minY) return null;
        const pad = 6;
        const x0 = Math.max(0, minX - pad);
        const y0 = Math.max(0, minY - pad);
        const cw = Math.min(width - x0, (maxX - minX + 1) + pad * 2);
        const ch = Math.min(height - y0, (maxY - minY + 1) + pad * 2);
        const out = document.createElement('canvas');
        out.width = cw;
        out.height = ch;
        out.getContext('2d').drawImage(srcCanvas, x0, y0, cw, ch, 0, 0, cw, ch);
        return out;
    }

    function renderActiveSignaturesList() {
        const box = document.getElementById('activeSignaturesList');
        if (!box) return;
        if (!appState.signatures.length) {
            box.innerHTML = '';
            return;
        }
        box.innerHTML = appState.signatures.map((s, idx) => `
            <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:6px 10px; border-radius:10px; background:var(--lg-fill-well); border:1px solid var(--lg-border-outer); font-size:12px;">
                <div style="display:flex; align-items:center; gap:8px;">
                    <img src="${s.dataUrl}" alt="Chữ ký ${idx + 1}" style="height:28px; max-width:90px; object-fit:contain; background:#fff; padding:2px 5px; border-radius:4px;">
                    <strong>Chữ ký #${idx + 1} (${escapeHtml(s.label)})</strong>
                </div>
                <button class="btn btn-sm btn-danger-soft" onclick="removeSignatureById('${s.id}')">Xóa</button>
            </div>
        `).join('');
    }

    function removeSignatureById(sigId) {
        appState.signatures = appState.signatures.filter(s => s.id !== sigId);
        renderActiveSignaturesList();
        syncActiveA4StageUI();
    }

    function addSignatureToDocument() {
        const pad = document.getElementById('sigPadCanvas');
        if (!_sigHasInk || !pad) {
            showToast('Vui lòng ký tên hoặc tải ảnh chữ ký / con dấu lên trước!');
            return;
        }
        const cropped = cropSignatureAlphaBounds(pad);
        if (!cropped) {
            showToast('Khung chữ ký đang trống!');
            return;
        }

        const posPreset = document.getElementById('sigPositionPreset')?.value || 'br';
        const posMap = {
            br: { xPct: 68, yPct: 80, posName: 'Góc phải dưới' },
            bl: { xPct: 8,  yPct: 80, posName: 'Góc trái dưới' },
            bc: { xPct: 38, yPct: 80, posName: 'Giữa dưới' },
            tr: { xPct: 68, yPct: 8,  posName: 'Góc phải trên' }
        };
        const pos = posMap[posPreset] || posMap.br;
        const targetRaw = document.getElementById('sigTargetPage')?.value || 'current';
        const widthPct = parseInt(document.getElementById('sigSizePct')?.value, 10) || 24;

        let targetPage = targetRaw;
        let pageLabel = 'Tất cả trang';
        if (targetRaw === 'last') {
            pageLabel = 'Trang cuối';
        } else if (targetRaw === 'current') {
            const page = getSelectedA4Page();
            const idx = page ? Math.max(0, appState.multiPages.indexOf(page)) : 0;
            targetPage = idx;
            pageLabel = `Trang ${idx + 1}`;
        }

        const dataUrl = cropped.toDataURL('image/png');

        appState.signatures.push({
            id: 'sig_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
            label: `${pageLabel} • ${pos.posName}`,
            dataUrl,
            imgElement: cropped,
            targetPage,
            xPct: pos.xPct,
            yPct: pos.yPct,
            widthPct
        });

        clearSigPad();
        renderActiveSignaturesList();
        syncActiveA4StageUI();
        closeSignatureModal();
        showToast('Đã gắn chữ ký điện tử vào hồ sơ PDF!');
    }

    /* --- 11B.5 Bi-Directional Format Exporters (.DOC, .XLS, .JPG, .TXT — 0% Underscores) --- */

    function collectExportablePages() {
        if (appState.mode === 'a4' && appState.multiPages.length) {
            const rangeStr = document.getElementById('mpPageRange')?.value || '';
            const indices = window.PdfToolbox
                ? PdfToolbox.parsePageRange(rangeStr, appState.multiPages.length)
                : appState.multiPages.map((_, i) => i);
            return indices.map(i => appState.multiPages[i]);
        }
        const dualPages = [];
        if (appState.front.processedCanvas) {
            dualPages.push({
                name: 'Mat truoc',
                processedCanvas: appState.front.processedCanvas,
                dataUrl: appState.front.finalDataUrl || appState.front.processedCanvas.toDataURL('image/jpeg', 0.93),
                ocrText: appState.front.ocrText || '',
                ocrResult: appState.front.ocrResult || null
            });
        }
        if (appState.back.processedCanvas) {
            dualPages.push({
                name: 'Mat sau',
                processedCanvas: appState.back.processedCanvas,
                dataUrl: appState.back.finalDataUrl || appState.back.processedCanvas.toDataURL('image/jpeg', 0.93),
                ocrText: appState.back.ocrText || '',
                ocrResult: appState.back.ocrResult || null
            });
        }
        return dualPages;
    }

    function getCleanExportBaseName() {
        const raw = appState.mode === 'a4'
            ? document.getElementById('mpPdfFilename')?.value
            : document.getElementById('dualPdfFilename')?.value;
        return String(raw || getDefaultTimestampBaseName()).replace(/\.(pdf|docx?|xlsx?|jpe?g|png|txt)$/i, '');
    }

    function exportCurrentToWord(skipSavePrompt = false) {
        const pages = collectExportablePages();
        if (!pages.length || !window.PdfToolbox) {
            showToast('Hãy thêm ít nhất 1 trang tài liệu trước khi xuất Word!');
            return;
        }
        if (!skipSavePrompt) {
            openSaveFileModal('word');
            return;
        }
        const cleanName = PdfToolbox.formatCleanFilename(getCleanExportBaseName(), 'doc', getDefaultTimestampBaseName());
        const html = PdfToolbox.buildWordDocumentHtml(pages, cleanName.replace(/\.doc$/i, ''), true);
        const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
        downloadBlobCleanName(blob, cleanName);
        setStatus(`Đã lưu tệp Word thành công: "${cleanName}".`);
        showToast(`✓ Đã lưu Word: ${cleanName}`);
    }

    function exportCurrentToExcel(skipSavePrompt = false) {
        const pages = collectExportablePages();
        if (!pages.length || !window.PdfToolbox) {
            showToast('Hãy thêm ít nhất 1 trang tài liệu trước khi xuất Excel!');
            return;
        }
        if (!skipSavePrompt) {
            openSaveFileModal('excel');
            return;
        }
        const cleanName = PdfToolbox.formatCleanFilename(getCleanExportBaseName(), 'xls', getDefaultTimestampBaseName());
        const xml = PdfToolbox.buildExcelSpreadsheetXml(pages);
        const blob = new Blob(['\ufeff', xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
        downloadBlobCleanName(blob, cleanName);
        setStatus(`Đã lưu bảng tính Excel: "${cleanName}".`);
        showToast(`✓ Đã lưu Excel: ${cleanName}`);
    }

    function exportCurrentToImages(fmt = 'jpeg', skipSavePrompt = false) {
        const pages = collectExportablePages();
        if (!pages.length || !window.PdfToolbox) {
            showToast('Hãy thêm ít nhất 1 trang tài liệu trước khi xuất ảnh!');
            return;
        }
        if (!skipSavePrompt) {
            openSaveFileModal(fmt === 'png' ? 'a4_png' : 'a4_jpg');
            return;
        }
        const ext = fmt === 'png' ? 'png' : 'jpg';
        const mime = fmt === 'png' ? 'image/png' : 'image/jpeg';
        const base = getCleanExportBaseName();

        pages.forEach((p, idx) => {
            const suffix = pages.length > 1 ? `${base} Trang ${idx + 1}` : base;
            const cleanName = PdfToolbox.formatCleanFilename(suffix, ext, getDefaultTimestampBaseName());
            p.processedCanvas.toBlob((blob) => {
                if (blob) downloadBlobCleanName(blob, cleanName);
            }, mime, 0.95);
        });
        showToast(`✓ Đã lưu ${pages.length} tệp ảnh (.${ext})!`);
    }

    function exportCurrentToTxt(skipSavePrompt = false) {
        const pages = collectExportablePages();
        if (!pages.length || !window.PdfToolbox) {
            showToast('Hãy thêm ít nhất 1 trang tài liệu trước khi xuất văn bản!');
            return;
        }
        const editorTxt = (document.getElementById('ocrResultText')?.value || '').trim();
        const combined = pages.map((p, idx) => {
            const t = (p.ocrText || '').trim();
            return t ? (pages.length > 1 ? `=== Trang ${idx + 1} ===\n${t}` : t) : '';
        }).filter(Boolean).join('\n\n') || editorTxt;

        if (!combined) {
            showToast('Trang chưa chạy OCR — Hãy bấm Nhận Diện Trang Này để trích xuất chữ!');
            openOcrModal();
            return;
        }
        if (!skipSavePrompt) {
            openSaveFileModal('txt');
            return;
        }
        const cleanName = PdfToolbox.formatCleanFilename(getCleanExportBaseName(), 'txt', getDefaultTimestampBaseName());
        const blob = new Blob(['\ufeff', combined], { type: 'text/plain;charset=utf-8' });
        downloadBlobCleanName(blob, cleanName);
        showToast(`✓ Đã lưu văn bản: ${cleanName}`);
    }

    /* --- 11B.6 Folder Document Vault (IndexedDB) & Phone <-> PC Cloud Sync --- */

    function buildCurrentProjectSyncPayload() {
        const isDualActive = appState.mode === 'dual' && Boolean(appState.front.processedCanvas || appState.back.processedCanvas);
        if (isDualActive) {
            const dualPages = [];
            if (appState.front.processedCanvas) {
                dualPages.push({
                    name: 'Mat truoc CCCD',
                    dualSide: 'front',
                    detectedLabel: appState.front.detectedLabel || 'Mặt Trước',
                    dataUrl: appState.front.finalDataUrl || appState.front.processedCanvas.toDataURL('image/jpeg', 0.95),
                    ocrText: appState.front.ocrText || ''
                });
            }
            if (appState.back.processedCanvas) {
                dualPages.push({
                    name: 'Mat sau CCCD',
                    dualSide: 'back',
                    detectedLabel: appState.back.detectedLabel || 'Mặt Sau',
                    dataUrl: appState.back.finalDataUrl || appState.back.processedCanvas.toDataURL('image/jpeg', 0.95),
                    ocrText: appState.back.ocrText || ''
                });
            }
            const vaultModalOpen = !document.getElementById('vaultSyncModal')?.classList.contains('hidden');
            const folder = vaultModalOpen
                ? (document.getElementById('vaultSaveFolder')?.value || 'id_cards')
                : 'id_cards';
            return {
                title: getCleanExportBaseName(),
                folder,
                projectMode: 'dual',
                dualOrientation: appState.orientation,
                dualConfig: { ...appState.config },
                pages: dualPages
            };
        }

        const pages = collectExportablePages();
        const folder = document.getElementById('vaultSaveFolder')?.value || 'contracts';
        return {
            title: getCleanExportBaseName(),
            folder,
            projectMode: 'a4',
            pages: pages.map((p, idx) => ({
                name: (p.name || `Trang ${idx + 1}`).replace(/_+/g, ' '),
                dataUrl: p.dataUrl || p.processedCanvas.toDataURL('image/jpeg', 0.92),
                ocrText: p.ocrText || ''
            }))
        };
    }

    async function restoreProjectFromSyncPayload(docPayload) {
        if (!docPayload || !Array.isArray(docPayload.pages) || !docPayload.pages.length) {
            throw new Error('Hồ sơ không có trang dữ liệu nào.');
        }

        if (docPayload.projectMode === 'dual') {
            appState.front = createEmptyDualSlot();
            appState.back = createEmptyDualSlot();
            clearSlotCanvasUI('front');
            clearSlotCanvasUI('back');

            if (docPayload.dualConfig && typeof docPayload.dualConfig === 'object') {
                Object.assign(appState.config, docPayload.dualConfig);
                const presetSel = document.getElementById('cfgPreset');
                if (presetSel && appState.config.preset) presetSel.value = appState.config.preset;
                const wIn = document.getElementById('cfgWidthMm');
                const hIn = document.getElementById('cfgHeightMm');
                if (wIn) wIn.value = appState.config.widthMm;
                if (hIn) hIn.value = appState.config.heightMm;
            }
            if (docPayload.dualOrientation) {
                setA4Orientation(docPayload.dualOrientation === 'landscape' ? 'landscape' : 'portrait');
            }

            for (let i = 0; i < docPayload.pages.length; i++) {
                const item = docPayload.pages[i];
                const side = item.dualSide === 'back' || (i === 1 && docPayload.pages[0].dualSide !== 'back') ? 'back' : 'front';
                const canvas = await dataUrlToCanvas(item.dataUrl);
                const slot = appState[side];
                const fullCorners = [
                    { x: 0, y: 0 },
                    { x: canvas.width - 1, y: 0 },
                    { x: canvas.width - 1, y: canvas.height - 1 },
                    { x: 0, y: canvas.height - 1 }
                ];
                slot.originalCanvas = cloneCanvas(canvas);
                slot.rawCanvas = cloneCanvas(canvas);
                slot.warpedCanvas = cloneCanvas(canvas);
                slot.processedCanvas = cloneCanvas(canvas);
                slot.corners = fullCorners;
                slot.quadDetected = true;
                slot.bgMode = 'original';
                slot.fineRotate = 0;
                slot.brightness = 0;
                slot.contrast = 0;
                slot.filename = String(item.name || '').replace(/_+/g, ' ');
                slot.detectedLabel = item.detectedLabel || (side === 'front' ? 'Mặt Trước' : 'Mặt Sau');
                syncSlotControlsUI(side);
                reprocessSlotAndRender(side);
            }

            const dualIn = document.getElementById('dualPdfFilename');
            if (dualIn && docPayload.title) {
                dualIn.value = VisionAI.formatCleanPdfFilename(docPayload.title, 'Giay to scan A4');
                updateCleanNameHints(true);
            }
            switchAppMode('dual');
            renderA4PreviewAndPrintDom();
            return;
        }

        if (appState.mode !== 'a4') switchAppMode('a4');
        appState.multiPages = [];
        appState.selectedPageId = null;

        for (let i = 0; i < docPayload.pages.length; i++) {
            const item = docPayload.pages[i];
            const canvas = await dataUrlToCanvas(item.dataUrl);
            const cleanPageName = String(item.name || `Trang ${i + 1}`).replace(/_+/g, ' ');
            const corners = [
                { x: 0, y: 0 },
                { x: canvas.width - 1, y: 0 },
                { x: canvas.width - 1, y: canvas.height - 1 },
                { x: 0, y: canvas.height - 1 }
            ];
            const pageObj = {
                id: 'a4_' + Date.now() + '_' + i + '_' + Math.random().toString(36).slice(2, 6),
                name: cleanPageName,
                originalCanvas: cloneCanvas(canvas),
                rawCanvas: cloneCanvas(canvas),
                warpedCanvas: cloneCanvas(canvas),
                processedCanvas: canvas,
                beforeDataUrl: item.dataUrl,
                dataUrl: item.dataUrl,
                corners,
                aiConfidence: 1.0,
                paperType: 'a4',
                aspectMode: 'a4_auto',
                fineRotate: 0,
                bgMode: 'original',
                brightness: 0,
                contrast: 0,
                omniFix: {
                    removeShadowsAndGlare: false,
                    removeCreasesAndStains: false,
                    removeFingerOcclusion: false,
                    removeBleedThrough: false,
                    removeScreenMoire: false,
                    removeHandwriting: false
                },
                ocrResult: item.ocrText ? { fullText: item.ocrText, confidence: 100, lines: [], words: [] } : null,
                ocrText: item.ocrText || '',
                maxEdge: getMaxWorkingPixels()
            };
            appState.multiPages.push(pageObj);
        }

        appState.selectedPageId = appState.multiPages[0].id;
        const mpIn = document.getElementById('mpPdfFilename');
        if (mpIn && docPayload.title) {
            mpIn.value = VisionAI.formatCleanPdfFilename(docPayload.title, 'Tai lieu scan A4');
            updateCleanNameHints(true);
        }
        renderMultiPagesGrid();
        syncActiveA4StageUI();
    }

    function openVaultSyncModal(tab = 'vault') {
        document.getElementById('vaultSyncModal').classList.remove('hidden');
        switchVaultSyncTab(tab);
    }

    function closeVaultSyncModal() {
        document.getElementById('vaultSyncModal')?.classList.add('hidden');
        if (window.VaultSync) VaultSync.stopP2PSyncHost();
        document.getElementById('syncHostBox')?.classList.add('hidden');
    }

    function switchVaultSyncTab(tab) {
        const isVault = tab !== 'sync';
        document.getElementById('btnTabVault')?.classList.toggle('active', isVault);
        document.getElementById('btnTabSync')?.classList.toggle('active', !isVault);
        document.getElementById('paneVaultList')?.classList.toggle('hidden', !isVault);
        document.getElementById('paneCloudSync')?.classList.toggle('hidden', isVault);
        if (isVault) refreshVaultListUI();
    }

    function selectVaultFolderFilter(folderId) {
        appState.activeVaultFolder = folderId || 'all';
        refreshVaultListUI();
    }

    async function saveCurrentProjectToVaultQuick() {
        if (!window.VaultSync) return;
        const payload = buildCurrentProjectSyncPayload();
        if (!payload.pages.length) {
            showToast('Hãy thêm ít nhất 1 trang tài liệu trước khi lưu vào Kho!');
            return;
        }
        const saved = await VaultSync.saveDocumentToVault(payload);
        await refreshVaultListUI();
        await renderDocsHubGrid();
        setStatus(`Đã lưu hồ sơ "${saved.title}" (${saved.pageCount} trang) vào Kho lưu trữ.`);
        showToast(`Đã lưu vào Kho: ${saved.title}`);
    }

    async function refreshVaultListUI() {
        if (!window.VaultSync) return;
        const bar = document.getElementById('vaultFolderFilterBar');
        const listEl = document.getElementById('vaultDocsContainer');
        const q = document.getElementById('vaultSearchInput')?.value || '';

        if (bar) {
            bar.innerHTML = VaultSync.FOLDERS.map(f => `
                <button class="btn btn-sm ${appState.activeVaultFolder === f.id ? 'btn-primary' : ''}" onclick="selectVaultFolderFilter('${f.id}')">
                    ${escapeHtml(f.label)}
                </button>
            `).join('');
        }
        if (!listEl) return;

        const docs = await VaultSync.listVaultDocuments(appState.activeVaultFolder, q);
        if (!docs.length) {
            listEl.innerHTML = `
                <div style="grid-column:1/-1; text-align:center; padding:24px 12px; color:var(--text-muted); font-size:12.5px; background:var(--lg-fill-well); border-radius:12px; border:1px dashed var(--lg-border-outer);">
                    Chưa có hồ sơ nào trong thư mục này. Bấm <strong>Lưu Kho</strong> để quản lý lâu dài hoặc tìm kiếm theo nội dung chữ OCR.
                </div>
            `;
            return;
        }

        listEl.innerHTML = docs.map(d => {
            const folderObj = VaultSync.FOLDERS.find(f => f.id === d.folder);
            const dateStr = new Date(d.updatedAt || Date.now()).toLocaleDateString('vi-VN');
            return `
                <div class="vault-doc-card">
                    ${d.thumbDataUrl ? `<img class="vault-doc-thumb" src="${d.thumbDataUrl}" alt="">` : '<div class="vault-doc-thumb"></div>'}
                    <div style="flex:1; min-width:0; display:flex; flex-direction:column; gap:3px;">
                        <strong style="font-size:12.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${escapeHtml(d.title)}">${escapeHtml(d.title)}</strong>
                        <span style="font-size:11px; color:var(--text-muted);">${d.pageCount} trang • ${escapeHtml(folderObj?.label || d.folder)} • ${dateStr}</span>
                        <div style="display:flex; gap:6px; margin-top:3px;">
                            <button class="btn btn-sm btn-primary" style="padding:3px 9px;" onclick="openDocumentFromVault('${d.docId}')">Mở</button>
                            <button class="btn btn-sm btn-danger-soft" style="padding:3px 9px;" onclick="deleteDocumentFromVault('${d.docId}')">Xóa</button>
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    }

    async function openDocumentFromVault(docId) {
        if (!window.VaultSync) return;
        const doc = await VaultSync.getVaultDocument(docId);
        if (!doc) {
            showToast('Không tìm thấy hồ sơ này trong Kho.');
            return;
        }
        await restoreProjectFromSyncPayload(doc);
        closeVaultSyncModal();
        switchMainNav('studio');
        setStatus(`Đã mở hồ sơ "${doc.title}" (${doc.pageCount} trang) từ Kho lưu trữ.`);
        showToast(`Đã mở: ${doc.title}`);
    }

    async function deleteDocumentFromVault(docId) {
        if (!window.VaultSync) return;
        if (typeof VaultSync.moveDocumentToTrash === 'function') {
            await VaultSync.moveDocumentToTrash(docId);
        } else {
            await VaultSync.deleteVaultDocument(docId);
        }
        await refreshVaultListUI();
        await renderDocsHubGrid();
        await syncSettingsModalUI();
        showToast('Đã chuyển hồ sơ vào Thùng rác thông minh (lưu giữ 30 ngày).');
    }

    async function startCloudSyncSendSession() {
        if (!window.VaultSync) return;
        const payload = buildCurrentProjectSyncPayload();
        if (!payload.pages.length) {
            showToast('Hãy chụp quét hoặc mở ít nhất 1 trang trước khi tạo Mã đồng bộ 6 số!');
            return;
        }
        const hostBox = document.getElementById('syncHostBox');
        const codeEl = document.getElementById('syncGeneratedCode');
        const statusEl = document.getElementById('syncHostStatus');
        const qrWrap = document.getElementById('syncHostQrWrap');

        hostBox.classList.remove('hidden');
        codeEl.textContent = '...';
        statusEl.textContent = 'Đang khởi tạo kênh đồng bộ P2P mã hóa...';

        try {
            const { code } = await VaultSync.startP2PSyncHost(payload, (msg) => {
                if (statusEl) statusEl.textContent = msg;
            });
            codeEl.textContent = `${code.slice(0, 3)} ${code.slice(3)}`;
            const syncUrl = `${window.location.origin}${window.location.pathname}?sync=${code}`;
            if (qrWrap) qrWrap.innerHTML = renderQrSvgHtml(syncUrl);
            showToast(`Mã đồng bộ của bạn: ${code}`);
        } catch (err) {
            statusEl.textContent = err.message;
            showToast('Lỗi tạo mã đồng bộ: ' + err.message);
        }
    }

    async function connectAndReceiveCloudSync() {
        if (!window.VaultSync) return;
        const code = document.getElementById('syncReceiveCodeInput')?.value || '';
        const statusEl = document.getElementById('syncReceiveStatus');
        if (statusEl) statusEl.textContent = 'Đang kết nối tới Điện thoại...';

        try {
            const payload = await VaultSync.receiveP2PSyncFromPhone(code, (msg) => {
                if (statusEl) statusEl.textContent = msg;
            });
            await restoreProjectFromSyncPayload(payload);
            await VaultSync.saveDocumentToVault(payload);
            await renderDocsHubGrid();
            if (statusEl) statusEl.textContent = '✓ Đã nhận thành công toàn bộ trang quét!';
            closeVaultSyncModal();
            switchMainNav('studio');
            setStatus(`Đã đồng bộ "${payload.title || 'Hồ sơ quét'}" (${payload.pages.length} trang) từ Điện thoại sang Máy tính.`);
            showToast(`Đã nhận ${payload.pages.length} trang từ Điện thoại!`);
        } catch (err) {
            if (statusEl) statusEl.textContent = err.message;
            showToast(err.message);
        }
    }

    function exportCloudBackupFile() {
        if (!window.VaultSync || !window.PdfToolbox) return;
        const payload = buildCurrentProjectSyncPayload();
        if (!payload.pages.length) {
            showToast('Hãy mở ít nhất 1 trang tài liệu trước khi xuất gói Đám mây!');
            return;
        }
        const json = VaultSync.exportCloudPackageJson(payload);
        const cleanBase = PdfToolbox.formatCleanFilename(payload.title, 'json', 'Goi dong bo ScannerRin')
            .replace(/\.json$/i, '.scanrin.json');
        const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
        downloadBlobCleanName(blob, cleanBase);
        showToast(`Đã tải gói đồng bộ Đám mây: ${cleanBase}`);
    }

    async function handleImportCloudPackage(event) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file || !window.VaultSync) return;

        try {
            const rawText = await file.text();
            const doc = VaultSync.parseCloudPackageJson(rawText);
            await restoreProjectFromSyncPayload(doc);
            await VaultSync.saveDocumentToVault(doc);
            await renderDocsHubGrid();
            closeVaultSyncModal();
            switchMainNav('studio');
            showToast(`Đã khôi phục hồ sơ "${doc.title || 'Đám mây'}" (${doc.pages.length} trang)!`);
        } catch (err) {
            showToast('Lỗi đọc gói Đám mây: ' + err.message);
        }
    }

    /* =========================================================================
       11C. v5.0 MOBILE APP DOWNLOAD CENTER, INSTALL BANNER & HARDWARE BACK KEY
       ========================================================================= */

    function closeTopActiveOverlay() {
        const lockEl = document.getElementById('appLockOverlay');
        if (lockEl && !lockEl.classList.contains('hidden')) {
            return true;
        }
        const modalClosePairs = [
            ['saveFileModal', closeSaveFileModal],
            ['annotateModal', closeAnnotateModal],
            ['settingsModal', closeSettingsModal],
            ['cropModal', closeCropModal],
            ['cameraModal', closeCameraModal],
            ['eraserModal', closeEraserModal],
            ['ocrModal', closeOcrModal],
            ['signModal', closeSignatureModal],
            ['vaultSyncModal', closeVaultSyncModal],
            ['downloadAppModal', closeDownloadAppModal],
            ['updateAppModal', closeUpdateAppModal],
            ['qrModal', closeQrConnectModal]
        ];
        for (const [id, closeFn] of modalClosePairs) {
            const el = document.getElementById(id);
            if (el && !el.classList.contains('hidden')) {
                closeFn();
                return true;
            }
        }
        const sheet = document.getElementById('a4InspectorSheet');
        if (sheet && sheet.classList.contains('sheet-open')) {
            toggleMobileInspectorSheet(false);
            return true;
        }
        return false;
    }

    function syncMobileAppInstallUI() {
        const info = window.MobileNative
            ? MobileNative.getMobilePlatformInfo()
            : { os: appState.device.platform, isStandalone: false };

        document.documentElement.setAttribute('data-standalone', info.isStandalone ? 'true' : 'false');

        const banner = document.getElementById('mobileInstallBanner');
        const sub = document.getElementById('mobileBannerSubtext');
        if (!banner) return;

        let dismissed = false;
        try { dismissed = sessionStorage.getItem('srp_banner_dismissed') === '1'; } catch (_) {}

        if (appState.device.effectiveLayout === 'mobile' && !info.isStandalone && !dismissed) {
            banner.classList.remove('hidden');
            if (sub) {
                sub.textContent = info.os === 'ios'
                    ? 'Cài ứng dụng toàn màn hình trên iPhone / iPad (Offline 100%)'
                    : 'Tải file cài đặt Android (.APK) hoặc cài nhanh 1-chạm Offline';
            }
        } else {
            banner.classList.add('hidden');
        }
    }

    function dismissMobileInstallBanner() {
        try { sessionStorage.setItem('srp_banner_dismissed', '1'); } catch (_) {}
        document.getElementById('mobileInstallBanner')?.classList.add('hidden');
    }

    function switchDownloadAppTab(tab) {
        const isAndroid = tab !== 'ios';
        document.getElementById('btnAppTabAndroid')?.classList.toggle('active', isAndroid);
        document.getElementById('btnAppTabIos')?.classList.toggle('active', !isAndroid);
        document.getElementById('paneDownloadAndroid')?.classList.toggle('mobile-tab-hidden', !isAndroid);
        document.getElementById('paneDownloadIos')?.classList.toggle('mobile-tab-hidden', isAndroid);
    }

    function openDownloadAppModal(preferredTab) {
        const info = window.MobileNative
            ? MobileNative.getMobilePlatformInfo()
            : { os: appState.device.platform, canOneTapPwaInstall: false, publicAppUrl: 'https://rinpt95.github.io' };

        const autoTab = preferredTab || (info.os === 'ios' ? 'ios' : 'android');
        switchDownloadAppTab(autoTab);

        const chip = document.getElementById('detectedOsChip');
        if (chip) {
            chip.textContent = info.os === 'ios'
                ? '🍎 Đã nhận diện: iPhone / iPad (iOS)'
                : (info.os === 'android' ? '🤖 Đã nhận diện: Điện thoại Android' : '💻 Máy tính PC — Quét QR tải App');
        }

        const qrBox = document.getElementById('downloadAppQrBox');
        if (qrBox) {
            const base = (window.location.protocol === 'http:' || window.location.protocol === 'https:')
                ? `${window.location.origin}${window.location.pathname}`
                : info.publicAppUrl;
            const targetUrl = `${base.replace(/\/index\.html$/i, '/')}?download=app`;
            qrBox.innerHTML = renderQrSvgHtml(targetUrl);
        }

        const warnEl = document.getElementById('inAppBrowserWarning');
        if (warnEl) {
            warnEl.classList.toggle('hidden', !info.isInAppWebView);
        }

        document.getElementById('downloadAppModal')?.classList.remove('hidden');
    }

    function closeDownloadAppModal() {
        document.getElementById('downloadAppModal')?.classList.add('hidden');
    }

    function downloadAndroidApkNow() {
        if (window.MobileNative) {
            MobileNative.triggerHapticFeedback('light');
            MobileNative.triggerAndroidApkDownload();
        }
        setStatus('Đang tải bộ cài đặt ứng dụng Android (ScannerRin.apk)...');
        showToast('Đang tải ScannerRin.apk — Mở tệp vừa tải để cài đặt!');
    }

    async function installOneTapMobileApp() {
        if (window.MobileNative) {
            const accepted = await MobileNative.triggerOneTapPwaInstall();
            if (accepted) {
                closeDownloadAppModal();
                showToast('Đã cài đặt ứng dụng ScannerRin ra Màn hình chính!');
                return;
            }
            const info = MobileNative.getMobilePlatformInfo();
            if (info.os === 'android') {
                downloadAndroidApkNow();
                return;
            }
            if (info.os === 'ios') {
                switchDownloadAppTab('ios');
                showToast('Trên iPhone/iPad: Bấm Tải Gói Cài Đặt iOS hoặc chọn Chia sẻ -> Thêm vào MH chính!');
                return;
            }
        }
        showToast('Trên trình duyệt hiện tại: Hãy bấm Tải File Cài Đặt Android (.APK) hoặc quét QR bằng điện thoại!');
    }

    function installIosAppProfileNow() {
        if (window.MobileNative) {
            MobileNative.triggerHapticFeedback('light');
            MobileNative.triggerIosProfileInstall();
        }
        setStatus('Đang tải gói cài đặt ứng dụng iOS — Bấm Cho phép rồi mở Cài đặt iPhone -> Đã tải về hồ sơ.');
        showToast('Bấm "Cho phép" rồi mở Cài đặt iPhone → Đã tải về hồ sơ → Cài đặt!');
    }

    /* =========================================================================
       11D. APP INFO (VERSION & COPYRIGHT) + IN-APP ONLINE AUTO-UPDATER CONTROLLER
       ========================================================================= */

    const _localDefaultReleaseDate = '2026-12-25';
    const _localVersionHistory = [
        {
            version: '5.3.0',
            releasedAt: '2026-12-25',
            items: [
                'Tăng tốc toàn diện hiệu năng quét & biên tập (x100 lần tốc độ nội suy Bicubic LUT không cấp phát bộ nhớ tạm, Camera AI 60 FPS mượt mà và thanh trượt chỉnh ảnh phản hồi tức thì).',
                'AI tự trích xuất & khôi phục ảnh chụp tài liệu bất kỳ thành PDF rõ nét nhất, tự động cân bằng sáng tối hai chiều chống chói lóa/thiếu sáng và bổ sung chế độ Màu chuẩn In sắc nét (chống mờ & tối nội dung khi in).',
                'Đổi mục Hành động thành Công cụ, tự động đặt tên tệp Tài liệu Scan A4 - dd/mm/yyyy HH:mm sau khi quét hoặc chỉnh sửa và cho phép tùy chỉnh tên tệp linh hoạt ngay khi bấm Lưu.'
            ]
        },
        {
            version: '5.2.0',
            releasedAt: '2026-12-20',
            items: [
                'Nâng cấp chất lượng quét A4 Studio HD sắc nét, làm sạch đồng đều nền giấy 4 góc giữ nguyên mực ký màu và xuất file PDF/In tràn khít 100% trang giấy gốc (0% viền trắng thừa bên ngoài).',
                'Cải tiến AI quét từng mặt CCCD tự động phân loại & điền chuẩn 2 mặt (Mặt Trước: Ảnh đại diện, Mã QR; Mặt Sau: Chip SIM đồng, Dấu mộc đỏ/đen, Dải mã vạch/MRZ dưới) không ghi đè mặt đã quét.',
                'Tự động cắt sát sạch viền nền CCCD, bo góc tròn mượt chuẩn thẻ 3.18 mm và bổ sung nút chọn Xếp hàng dọc / Xếp hàng ngang CCCD khi in & xuất file.'
            ]
        },
        {
            version: '5.1.0',
            releasedAt: '2026-12-20',
            items: [
                'Bổ sung thanh thao tác nhanh (Lưu PDF • Chia sẻ • In 1:1 • Lưu Ảnh • Lưu Kho) hiển thị tức thì ngay sau khi quét xong Tài liệu A4, CCCD, Hộ chiếu, +10 trang và OCR.',
                'Khắc phục triệt để lỗi méo tỷ lệ khi quét CCCD/Hộ chiếu: chuẩn hóa hình học khung thẻ thực 85.6 × 53.98 mm (0% biến dạng khi xem trong ứng dụng, lưu PDF/ảnh, chia sẻ và in 1:1), tài liệu quét mặc định chuẩn A4 rõ nét không chói sáng.',
                'Tự động nhận diện kích thước từng dòng điện thoại (iOS & Android) và khóa cứng khung giao diện chống tràn ngang hoặc xê dịch màn hình.'
            ]
        },
        {
            version: '5.0.0',
            releasedAt: '2026-12-20',
            items: [
                'Đổi tên thương hiệu thành ScannerRin kèm biểu tượng 3D Liquid Glass mới và giao diện Kính Đêm Sâu khúc xạ quang học mượt mà.',
                'Bổ sung Trung tâm Hành động 3 ngăn (Quét, Biên tập, Chia sẻ) mở khóa 100% tính năng: Hộ chiếu, +10 trang, Tô sáng, Làm mờ, Ẩn chi tiết, Chèn văn bản và nén PDF 3 mức chuẩn RinPDF.',
                'Tích hợp Cài đặt bảo mật Khóa Ứng dụng mã hóa SHA-256, Xác thực sinh trắc học (Face ID / Vân tay) và Thùng rác thông minh khôi phục 30 ngày.'
            ]
        },
        {
            version: '4.2.0',
            releasedAt: '2026-12-20',
            items: [
                'Tối ưu chất lượng quét rõ nét tự nhiên (làm sáng nhẹ chống chói lóa, giữ nét chữ đậm sắc sảo).',
                'AI tự nhận diện Mặt Trước (Ảnh đại diện / Mã QR) & Mặt Sau CCCD (Chip SIM / Dấu mộc đỏ hoặc đen).',
                'Thiết kế mới logo Liquid Glass bo góc đồng bộ, làm rõ nhãn Quét & Ghép A4 / Ghép 2 Mặt & CCCD và rút gọn lịch sử phiên bản.'
            ]
        },
        {
            version: '4.1.0',
            releasedAt: '2026-12-20',
            items: [
                'Mở rộng giao diện Camera Quét AI lên Full màn hình 100% kèm khung dẫn hướng 4 góc trực quan.',
                'Nâng cấp thuật toán bắt 4 góc tài liệu chống bắt nhầm nền sàn và lọc mượt chống rung tay.',
                'Chuẩn hóa tên ứng dụng hiển thị thuần túy bên ngoài và gom Bản quyền vào mục Thông tin phần mềm.'
            ]
        },
        {
            version: '4.0.0',
            releasedAt: '2026-12-20',
            items: [
                'Phát hành gói cài đặt ứng dụng độc lập cho Android (.APK) và iPhone/iPad (iOS) chạy Offline 100%.',
                'Bổ sung chế độ chụp quét hàng loạt nhiều trang (Batch Scan), bật đèn Flash và cập nhật phần mềm trực tiếp trong ứng dụng.'
            ]
        },
        {
            version: '3.0.0',
            releasedAt: '2026-12-19',
            items: [
                'Bổ sung bộ làm sạch ảnh AI OmniFix 6 lớp (xóa bóng, vết nhăn, mảng sáng, che ngón tay) và cọ tẩy vết bẩn.',
                'Tích hợp OCR nhận diện chữ 41 ngôn ngữ, dịch văn bản trên ảnh, ký số điện tử, khóa mật khẩu PDF và đồng bộ ĐT - PC.'
            ]
        },
        {
            version: '2.0.0',
            releasedAt: '2026-12-19',
            items: [
                'Triển khai nền tảng Web công khai đa thiết bị với giao diện tùy biến thông minh riêng cho Máy tính và Điện thoại.',
                'Nâng cấp xuất tệp PDF đặt tên khoảng trắng sạch sẽ (tự động loại bỏ hoàn toàn dấu gạch dưới).'
            ]
        },
        {
            version: '1.0.0',
            releasedAt: '2026-12-18',
            items: [
                'Phiên bản khởi đầu: Quét & ghép tài liệu A4, ghép giấy tờ 2 mặt chuẩn kích thước milimet 1:1 với giao diện Liquid Glass.'
            ]
        }
    ];
    const _localDefaultChangelog = _localVersionHistory[0].items;
    let _githubBannerDismissed = false;

    function buildEffectiveVersionHistory(res) {
        const remoteHist = Array.isArray(res?.remote?.history) && res.remote.history.length
            ? res.remote.history
            : null;
        const baseMap = new Map();
        for (const entry of _localVersionHistory) {
            baseMap.set(entry.version, entry);
        }
        if (remoteHist) {
            for (const entry of remoteHist) {
                if (entry && entry.version && Array.isArray(entry.items) && entry.items.length) {
                    baseMap.set(String(entry.version), {
                        version: String(entry.version),
                        releasedAt: String(entry.releasedAt || _localDefaultReleaseDate),
                        items: entry.items.map(s => String(s || '').replace(/\b(từ|trên)\s+GitHub\b/gi, 'trực tuyến').replace(/\bGitHub\b/gi, 'hệ thống').trim())
                    });
                }
            }
        }
        if (res?.hasUpdate && res?.remote?.version && !baseMap.has(res.remote.version)) {
            const extraItems = Array.isArray(res.remote.changelog) && res.remote.changelog.length
                ? res.remote.changelog
                : ['Bản cập nhật nâng cấp hiệu năng và tính năng mới.'];
            baseMap.set(res.remote.version, {
                version: res.remote.version,
                releasedAt: res.remote.releasedAt || _localDefaultReleaseDate,
                items: extraItems.map(s => String(s || '').replace(/\b(từ|trên)\s+GitHub\b/gi, 'trực tuyến').replace(/\bGitHub\b/gi, 'hệ thống').trim())
            });
        }
        const merged = Array.from(baseMap.values());
        merged.sort((a, b) => (window.AutoUpdater ? AutoUpdater.compareSemver(b.version, a.version) : b.version.localeCompare(a.version)));
        return merged;
    }

    function renderUpdateChangelogItems(historyOrItems, releaseDate) {
        const listEl = document.getElementById('updChangelogList');
        const dateEl = document.getElementById('updReleaseDateText');
        const aboutVer = document.getElementById('aboutVersionBadge');
        if (aboutVer) aboutVer.textContent = `Phiên bản ${APP_VERSION}`;
        if (dateEl) dateEl.textContent = releaseDate || _localDefaultReleaseDate;
        if (!listEl) return;

        const history = (Array.isArray(historyOrItems) && historyOrItems.length && typeof historyOrItems[0] === 'object')
            ? historyOrItems
            : _localVersionHistory;

        listEl.innerHTML = history.map((entry) => {
            const isCur = entry.version === APP_VERSION;
            const badgeTxt = isCur ? `Phiên bản ${entry.version} (Hiện tại)` : `Phiên bản ${entry.version}`;
            const bullets = (entry.items || [])
                .map((line) => `<li>${escapeHtml(String(line || ''))}</li>`)
                .join('');
            return `
                <div class="ver-history-card${isCur ? ' is-current' : ''}">
                    <div class="ver-history-head">
                        <span class="ver-history-tag">${escapeHtml(badgeTxt)}</span>
                        <span class="ver-history-date">${escapeHtml(String(entry.releasedAt || ''))}</span>
                    </div>
                    <ul class="changelog-clean-list">${bullets}</ul>
                </div>`;
        }).join('');
    }

    function applyUpdateCheckResultToUI(res) {
        const aboutVer = document.getElementById('aboutVersionBadge');
        const curEl = document.getElementById('updCurrentVerText');
        const latEl = document.getElementById('updLatestVerText');
        const badgeEl = document.getElementById('updStatusBadge');
        const msgEl = document.getElementById('updMessageBanner');
        const hdrDot = document.getElementById('updateHeaderBtnDot');
        const hdrLbl = document.getElementById('updateHeaderBtnLabel');
        const bannerEl = document.getElementById('githubUpdateBanner');
        const bannerTitle = document.getElementById('githubUpdateBannerTitle');
        const btnApply = document.getElementById('btnApplyUpdateNow');
        const btnApk = document.getElementById('btnUpdateApkPackage');

        const hasUpd = Boolean(res && res.ok && res.hasUpdate);
        const rawLatest = (res && res.latestVersion) ? res.latestVersion : APP_VERSION;
        const latestVer = (window.AutoUpdater && AutoUpdater.compareSemver(rawLatest, APP_VERSION) < 0)
            ? APP_VERSION
            : rawLatest;

        if (aboutVer) aboutVer.textContent = `Phiên bản ${APP_VERSION}`;
        if (curEl) curEl.textContent = APP_VERSION;
        if (latEl) latEl.textContent = latestVer;

        if (badgeEl) {
            if (!res || !res.ok) {
                badgeEl.textContent = 'Chế độ Offline';
            } else if (hasUpd) {
                badgeEl.textContent = `Có bản mới ${latestVer}`;
            } else {
                badgeEl.textContent = 'Đang là bản mới nhất';
            }
        }

        if (msgEl) {
            if (!res || !res.ok) {
                msgEl.textContent = res?.error || 'Thiết bị đang ngoại tuyến. Mọi tính năng quét, ghép PDF và nhận diện CCCD vẫn hoạt động Offline 100%.';
                msgEl.style.borderColor = 'var(--lg-border-outer)';
            } else if (hasUpd) {
                msgEl.textContent = `🎉 Đã có bản cập nhật mới ScannerRin (${latestVer})! Bấm nút bên dưới để nâng cấp trực tiếp trong 2 giây (giữ nguyên 100% tài liệu trong Kho hồ sơ).`;
                msgEl.style.borderColor = 'rgba(16, 185, 129, 0.55)';
            } else {
                msgEl.textContent = `✓ Phần mềm ScannerRin (Phiên bản ${APP_VERSION}) đang ở phiên bản mới nhất.`;
                msgEl.style.borderColor = 'var(--lg-border-outer)';
            }
        }

        const effectiveHistory = buildEffectiveVersionHistory(res);
        renderUpdateChangelogItems(
            effectiveHistory,
            hasUpd && res?.remote?.releasedAt ? res.remote.releasedAt : _localDefaultReleaseDate
        );

        hdrDot?.classList.toggle('hidden', !hasUpd);
        if (hdrLbl) hdrLbl.textContent = hasUpd ? 'Thông tin (Mới)' : 'Thông tin';

        if (bannerEl) {
            if (hasUpd && !_githubBannerDismissed) {
                if (bannerTitle) {
                    bannerTitle.textContent = `Đã có bản cập nhật phần mềm mới (${latestVer})!`;
                }
                bannerEl.classList.remove('hidden');
            } else {
                bannerEl.classList.add('hidden');
            }
        }

        if (btnApply) {
            btnApply.classList.toggle('hidden', !hasUpd);
            if (hasUpd) {
                btnApply.textContent = `⚡ CẬP NHẬT NGAY LÊN BẢN ${latestVer} (2 GIÂY)`;
            }
        }

        const isAndroidDevice = appState.device.platform === 'android' ||
            Boolean(window.MobileNative && MobileNative.isNativeCapacitor());
        if (btnApk) {
            btnApk.classList.toggle('hidden', !(hasUpd && isAndroidDevice));
        }
    }

    function openUpdateAppModal(forceManualCheck = false) {
        const cached = window.AutoUpdater ? AutoUpdater.getLastUpdateCheck() : null;
        if (cached) {
            applyUpdateCheckResultToUI(cached);
        } else {
            const aboutVer = document.getElementById('aboutVersionBadge');
            const curEl = document.getElementById('updCurrentVerText');
            const latEl = document.getElementById('updLatestVerText');
            if (aboutVer) aboutVer.textContent = `Phiên bản ${APP_VERSION}`;
            if (curEl) curEl.textContent = APP_VERSION;
            if (latEl) latEl.textContent = APP_VERSION;
            renderUpdateChangelogItems(_localVersionHistory, _localDefaultReleaseDate);
        }
        document.getElementById('updateAppModal')?.classList.remove('hidden');

        if (forceManualCheck || !cached) {
            checkGithubUpdateNow(Boolean(forceManualCheck)).catch(() => {});
        }
    }

    function closeUpdateAppModal() {
        document.getElementById('updateAppModal')?.classList.add('hidden');
    }

    function dismissGithubUpdateBanner() {
        _githubBannerDismissed = true;
        document.getElementById('githubUpdateBanner')?.classList.add('hidden');
    }

    async function checkGithubUpdateNow(isManual = true) {
        if (!window.AutoUpdater) return null;
        const btnCheck = document.getElementById('btnManualCheckUpdate');
        const btnLbl = document.getElementById('btnManualCheckUpdateLabel');
        if (isManual && btnCheck) {
            btnCheck.disabled = true;
            if (btnLbl) btnLbl.textContent = 'Đang kiểm tra cập nhật...';
        }
        try {
            const res = await AutoUpdater.checkForGithubUpdate(APP_VERSION, {
                includeGithubApi: Boolean(isManual)
            });
            applyUpdateCheckResultToUI(res);
            if (isManual) {
                if (!res || !res.ok) {
                    showToast(res?.error || 'Không kết nối được máy chủ cập nhật lúc này.');
                } else if (res.hasUpdate) {
                    showToast(`🎉 Đã tìm thấy phiên bản phần mềm mới (${res.latestVersion})!`);
                } else {
                    showToast(`✓ Bạn đang dùng phiên bản mới nhất (${APP_VERSION})!`);
                }
            }
            return res;
        } finally {
            if (isManual && btnCheck) {
                btnCheck.disabled = false;
                if (btnLbl) btnLbl.textContent = 'Kiểm Tra Cập Nhật Phần Mềm';
            }
        }
    }

    async function simulateGithubUpdatePreview(mockVer = '5.3.0') {
        if (!window.AutoUpdater) return null;
        _githubBannerDismissed = false;
        const res = await AutoUpdater.checkForGithubUpdate(APP_VERSION, {
            mockRemoteManifest: {
                version: mockVer,
                releasedAt: '2026-12-25',
                changelog: [
                    'Tối ưu chất lượng quét tài liệu A4 và nhận diện CCCD 2 mặt thế hệ mới.',
                    'Đồng bộ trực tiếp bản cập nhật phần mềm mới ngay trong ứng dụng chỉ với 1 chạm (giữ nguyên 100% Kho hồ sơ).'
                ]
            }
        });
        applyUpdateCheckResultToUI(res);
        return res;
    }

    async function executeInAppUpdateNow() {
        if (window.MobileNative) MobileNative.triggerHapticFeedback('medium');
        const target = window.AutoUpdater ? AutoUpdater.getLastUpdateCheck()?.remote : null;
        setStatus('Đang tải bản cập nhật phần mềm mới & làm mới ứng dụng (giữ nguyên dữ liệu Kho hồ sơ)...');
        showToast('⚡ Đang cập nhật phần mềm lên phiên bản mới nhất...');
        if (window.AutoUpdater) {
            await AutoUpdater.applyInAppWebOrOtaUpdate(target);
        }
    }

    function downloadUpdatedApkFromGithub() {
        if (window.MobileNative) MobileNative.triggerHapticFeedback('light');
        const target = window.AutoUpdater ? AutoUpdater.getLastUpdateCheck()?.remote : null;
        if (window.AutoUpdater) {
            AutoUpdater.triggerApkInPlaceUpgrade(target);
        }
        setStatus('Đang tải gói cài đặt ScannerRin.apk mới nhất để cài đè giữ nguyên dữ liệu...');
        showToast('Đang tải ScannerRin.apk bản mới — Mở tệp vừa tải để cài đè nâng cấp!');
    }

    async function forceRefreshCurrentAppCache() {
        showToast('Đang làm mới bộ nhớ đệm mã nguồn ứng dụng...');
        if (window.AutoUpdater) {
            await AutoUpdater.applyInAppWebOrOtaUpdate({ version: APP_VERSION });
        } else {
            window.location.reload();
        }
    }

    /* =========================================================================
       11E. SCANNERRIN v5.0 — 3-PILLAR HUB, ACTION CENTER, MULTI-MODE CAMERA,
            ANNOTATION STUDIO, SETTINGS & PASSCODE / BIOMETRIC LOCK
       ========================================================================= */

    function switchMainNav(nav) {
        const targetNav = (nav === 'studio' || nav === 'actions') ? nav : 'docs';
        appState.mainNav = targetNav;

        const mapViews = [
            ['viewDocsHub', 'btnNavDocs', 'docs'],
            ['viewStudioWorkspace', 'btnNavStudio', 'studio'],
            ['viewActionsHub', 'btnNavActions', 'actions']
        ];
        for (const [viewId, btnId, key] of mapViews) {
            const active = key === targetNav;
            document.getElementById(viewId)?.classList.toggle('hidden', !active);
            const btn = document.getElementById(btnId);
            if (btn) {
                btn.classList.toggle('active', active);
                btn.setAttribute('aria-selected', String(active));
            }
        }

        document.getElementById('dockWingDocs')?.classList.toggle('active', targetNav === 'docs');
        document.getElementById('dockWingActions')?.classList.toggle('active', targetNav === 'actions');
        toggleMobileInspectorSheet(false);

        if (targetNav === 'docs') {
            syncDocsActiveSessionBanner();
            renderDocsHubGrid();
        }
    }

    function syncDocsActiveSessionBanner() {
        const banner = document.getElementById('docsActiveSessionBanner');
        const txt = document.getElementById('docsActiveSessionText');
        if (!banner || !txt) return;

        const a4Count = appState.multiPages.length;
        const hasDual = Boolean(appState.front.processedCanvas || appState.back.processedCanvas);

        if (a4Count > 0) {
            const cleanName = document.getElementById('mpCleanNamePreview')?.textContent || 'Hồ sơ A4 đang mở';
            txt.textContent = `Phiên đang mở: ${cleanName} (${a4Count} trang)`;
            banner.classList.remove('hidden');
        } else if (hasDual) {
            const sides = (appState.front.processedCanvas ? 1 : 0) + (appState.back.processedCanvas ? 1 : 0);
            txt.textContent = `Phiên ghép giấy tờ 2 mặt / CCCD đang mở (${sides}/2 mặt)`;
            banner.classList.remove('hidden');
        } else {
            banner.classList.add('hidden');
        }
    }

    function selectDocsHubFolder(folderId) {
        appState.docsHubFolder = folderId || 'all';
        renderDocsHubGrid();
    }

    async function renderDocsHubGrid() {
        if (!window.VaultSync) return;
        const chipsEl = document.getElementById('docsHubFolderChips');
        const wrapEl = document.getElementById('docsHubSavedWrap');
        const countEl = document.getElementById('docsHubSavedCount');
        const listEl = document.getElementById('docsHubListContainer');
        const query = document.getElementById('docsHubSearchInput')?.value || '';

        if (chipsEl) {
            chipsEl.innerHTML = VaultSync.FOLDERS.map(f => `
                <button type="button" class="btn btn-sm ${appState.docsHubFolder === f.id ? 'btn-primary' : ''}" onclick="selectDocsHubFolder('${f.id}')">
                    ${escapeHtml(f.label)}
                </button>
            `).join('');
        }
        if (!listEl || !wrapEl) return;

        const docs = await VaultSync.listVaultDocuments(appState.docsHubFolder || 'all', query);
        if (countEl) countEl.textContent = String(docs.length);

        if (!docs.length && !query.trim() && (appState.docsHubFolder || 'all') === 'all') {
            wrapEl.classList.add('hidden');
            listEl.innerHTML = '';
            return;
        }

        wrapEl.classList.remove('hidden');
        if (!docs.length) {
            listEl.innerHTML = `
                <div style="grid-column:1/-1; text-align:center; padding:22px 14px; color:var(--text-muted); font-size:13px; background:var(--lg-fill-well); border-radius:16px; border:1px dashed var(--lg-border);">
                    Không tìm thấy tài liệu nào khớp từ khóa tìm kiếm.
                </div>
            `;
            return;
        }

        listEl.innerHTML = docs.map(d => {
            const folderObj = VaultSync.FOLDERS.find(f => f.id === d.folder);
            const dateStr = new Date(d.updatedAt || Date.now()).toLocaleDateString('vi-VN');
            return `
                <div class="sr-doc-card">
                    ${d.thumbDataUrl ? `<img class="sr-doc-thumb" src="${d.thumbDataUrl}" alt="">` : '<div class="sr-doc-thumb"></div>'}
                    <div style="flex:1; min-width:0; display:flex; flex-direction:column; gap:4px;">
                        <strong style="font-size:13.8px; color:var(--text-primary); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${escapeHtml(d.title)}">${escapeHtml(d.title)}</strong>
                        <span style="font-size:11.5px; color:var(--text-muted);">${d.pageCount} trang • ${escapeHtml(folderObj?.label || d.folder)} • ${dateStr}</span>
                        <div style="display:flex; gap:6px; margin-top:4px;">
                            <button type="button" class="btn btn-sm btn-primary" onclick="openDocumentFromVault('${d.docId}')">Mở &amp; Biên tập</button>
                            <button type="button" class="btn btn-sm btn-danger-soft" onclick="deleteDocumentFromVault('${d.docId}')">Xóa</button>
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    }

    function onDocsHubPrimaryScan() {
        detectDeviceProfile();
        if (appState.device.effectiveLayout === 'mobile') {
            selectCameraPresetMode('doc', false);
            triggerSmartCamera('a4');
        } else {
            switchAppMode('a4');
            switchMainNav('studio');
        }
    }

    function onDocsHubImportFiles() {
        document.getElementById('a4FilesInput')?.click();
    }

    function switchActionsHubTab(tab) {
        const t = (tab === 'edit' || tab === 'share') ? tab : 'scan';
        appState.actionsTab = t;
        document.getElementById('btnActTabScan')?.classList.toggle('active', t === 'scan');
        document.getElementById('btnActTabEdit')?.classList.toggle('active', t === 'edit');
        document.getElementById('btnActTabShare')?.classList.toggle('active', t === 'share');
        document.getElementById('actionsPaneScan')?.classList.toggle('hidden', t !== 'scan');
        document.getElementById('actionsPaneEdit')?.classList.toggle('hidden', t !== 'edit');
        document.getElementById('actionsPaneShare')?.classList.toggle('hidden', t !== 'share');
    }

    function hasAnyWorkingDocument() {
        return appState.multiPages.length > 0 ||
            Boolean(appState.front.processedCanvas || appState.back.processedCanvas);
    }

    function consumePendingPostImportAction() {
        const act = appState.pendingPostImportAction;
        if (!act) return;
        appState.pendingPostImportAction = null;
        setTimeout(() => runActionHubItem(act), 110);
    }

    function runActionHubItem(actionKey) {
        detectDeviceProfile();
        const isMobile = appState.device.effectiveLayout === 'mobile';

        // 1. SCAN TAB ITEMS
        if (actionKey === 'scan_doc') {
            switchAppMode('a4');
            if (isMobile) {
                openCameraModal('a4', 'doc');
            } else {
                switchMainNav('studio');
                document.getElementById('a4FilesInput')?.click();
            }
            return;
        }
        if (actionKey === 'scan_id') {
            onPresetChange('cccd_exact');
            document.getElementById('cfgPreset').value = 'cccd_exact';
            switchAppMode('dual');
            if (isMobile) {
                openCameraModal(getNextSmartDualTargetSide('front'), 'id_card');
            } else {
                switchMainNav('studio');
                document.getElementById('quickBatchInput')?.click();
            }
            return;
        }
        if (actionKey === 'scan_passport') {
            onPresetChange('passport');
            document.getElementById('cfgPreset').value = 'passport';
            switchAppMode('dual');
            if (isMobile) {
                openCameraModal('front', 'passport');
            } else {
                switchMainNav('studio');
                document.getElementById('fileInput_front')?.click();
            }
            return;
        }
        if (actionKey === 'scan_batch10') {
            switchAppMode('a4');
            if (isMobile) {
                openCameraModal('a4', 'batch10');
            } else {
                switchMainNav('studio');
                document.getElementById('a4FilesInput')?.click();
            }
            return;
        }
        if (actionKey === 'scan_ocr') {
            switchAppMode('a4');
            if (isMobile) {
                appState.pendingPostImportAction = 'edit_ocr';
                openCameraModal('a4', 'ocr');
            } else if (hasAnyWorkingDocument()) {
                switchMainNav('studio');
                openOcrModal();
            } else {
                appState.pendingPostImportAction = 'edit_ocr';
                document.getElementById('a4FilesInput')?.click();
            }
            return;
        }

        // For EDIT & SHARE items: ensure at least 1 page/card is loaded; if not, prompt file import & auto-chain!
        if (!hasAnyWorkingDocument()) {
            appState.pendingPostImportAction = actionKey;
            showToast('Hãy chọn tệp hoặc ảnh tài liệu để thực hiện tính năng này!');
            document.getElementById('a4FilesInput')?.click();
            return;
        }

        switchMainNav('studio');

        // 2. EDIT TAB ITEMS
        switch (actionKey) {
            case 'edit_ocr':
                openOcrModal();
                break;
            case 'edit_color':
                if (appState.mode === 'a4' && appState.multiPages.length) {
                    document.getElementById('omniFixDrawer')?.classList.remove('hidden');
                    document.getElementById('a4PageBgMode')?.focus();
                    showToast('Chọn chế độ lọc màu hoặc bật làm sạch AI OmniFix!');
                } else {
                    document.getElementById('bgMode_front')?.focus();
                }
                break;
            case 'edit_rotate':
                if (appState.mode === 'a4' && appState.multiPages.length) {
                    rotateSelectedA4(90);
                    showToast('Đã xoay trang +90° (có thể bấm Căn Chữ để chỉnh nghiêng 0.05°)!');
                } else {
                    const s = appState.front.rawCanvas ? 'front' : 'back';
                    rotateCard90(s, 90);
                }
                break;
            case 'edit_crop':
                if (appState.mode === 'a4' && appState.multiPages.length) {
                    openSelectedA4CropModal();
                } else {
                    const s = appState.front.rawCanvas ? 'front' : 'back';
                    openCropModal(s);
                }
                break;
            case 'edit_sign':
                openSignatureModal();
                break;
            case 'edit_highlight':
                openAnnotateModal('highlight');
                break;
            case 'edit_blur':
                openAnnotateModal('blur');
                break;
            case 'edit_hide':
                openAnnotateModal('hide');
                break;
            case 'edit_text':
                openAnnotateModal('text');
                break;

            // 3. SHARE TAB ITEMS
            case 'share_no_watermark':
                clearWatermarkAndNotify();
                break;
            case 'share_pdf':
                if (appState.mode === 'dual' && !appState.multiPages.length) {
                    exportDualModePDF();
                } else {
                    exportMultiModePDF();
                }
                break;
            case 'share_jpg':
                exportCurrentToImages('jpeg');
                break;
            case 'share_office':
                exportCurrentToWord();
                break;
            case 'share_password':
                if (appState.device.effectiveLayout === 'mobile' && appState.mode === 'a4') {
                    toggleMobileInspectorSheet(true);
                }
                setTimeout(() => {
                    const pwdEl = document.getElementById(appState.mode === 'dual' && !appState.multiPages.length ? 'dualPdfPassword' : 'mpPdfPassword');
                    pwdEl?.focus();
                    showToast('Nhập mật khẩu khóa PDF 128-bit rồi bấm Xuất File PDF!');
                }, 120);
                break;
            case 'share_print':
                if (appState.mode === 'dual' && !appState.multiPages.length) {
                    printDualModeA4();
                } else {
                    printMultiModeA4();
                }
                break;
            case 'share_email':
                shareDocumentViaEmailOrSystem();
                break;
            default:
                break;
        }
    }

    function clearWatermarkAndNotify() {
        const wm = document.getElementById('mpWatermarkText');
        if (wm) wm.value = '';
        showToast('✓ Đã xóa sạch hình mờ — Đang xuất bản PDF tinh khôi 100%!');
        if (appState.mode === 'dual' && !appState.multiPages.length) {
            exportDualModePDF();
        } else {
            exportMultiModePDF();
        }
    }

    async function shareDocumentViaEmailOrSystem() {
        if (appState.mode === 'dual' && !appState.multiPages.length) {
            shareDualModePDF();
            return;
        }
        if (!appState.multiPages.length) {
            showToast('Hãy thêm ít nhất 1 trang tài liệu trước khi gửi E-mail!');
            return;
        }
        const cleanFilename = VisionAI.formatCleanPdfFilename(
            document.getElementById('mpPdfFilename')?.value || 'Tai lieu scan A4',
            'Tai lieu scan A4'
        );
        if (appState.device.supportsWebShareFiles || (window.MobileNative && MobileNative.isNativeCapacitor())) {
            shareMultiModePDF();
            return;
        }
        exportMultiModePDF();
        const subj = encodeURIComponent(`Tài liệu ScannerRin: ${cleanFilename.replace(/\.pdf$/i, '')}`);
        const body = encodeURIComponent(`Xin gửi đính kèm tệp tài liệu "${cleanFilename}" vừa quét và xử lý bằng ứng dụng ScannerRin.`);
        setTimeout(() => {
            window.location.href = `mailto:?subject=${subj}&body=${body}`;
        }, 450);
    }

    /* --- Multi-Mode Camera Preset, Auto/Manual, 3x3 Grid & 1/2-Sided ID Controllers --- */

    function selectCameraPresetMode(modeKey, updateHud = true) {
        const valid = ['passport', 'doc', 'id_card', 'batch10', 'ocr'];
        const m = valid.includes(modeKey) ? modeKey : 'doc';
        appState.cameraPresetMode = m;
        appState.cameraIdStep = 1;

        for (const k of valid) {
            document.getElementById('camMode_' + k)?.classList.toggle('active', k === m);
        }

        const guideBox = document.getElementById('cameraGuideBox');
        const idPill = document.getElementById('camIdSidePill');
        const batchChk = document.getElementById('toggleBatchScan');

        if (guideBox) {
            guideBox.classList.toggle('is-id-card', m === 'id_card');
            guideBox.classList.toggle('is-passport', m === 'passport');
            guideBox.classList.toggle('guide-card', m === 'id_card' || m === 'passport');
        }
        if (idPill) {
            idPill.classList.toggle('hidden', m !== 'id_card');
        }
        if (batchChk) {
            batchChk.checked = (m === 'batch10');
        }

        if (m === 'id_card') {
            appState.cameraTarget = 'front';
            onPresetChange('cccd_exact');
            const sel = document.getElementById('cfgPreset');
            if (sel) sel.value = 'cccd_exact';
        } else if (m === 'passport') {
            appState.cameraTarget = 'front';
            onPresetChange('passport');
            const sel = document.getElementById('cfgPreset');
            if (sel) sel.value = 'passport';
        } else {
            appState.cameraTarget = 'a4';
        }

        if (updateHud) {
            const hud = document.getElementById('cameraHudStatus');
            if (hud) {
                const msgMap = {
                    passport: 'Đưa trang Hộ chiếu (125 × 88 mm) vào khung xanh dẫn hướng...',
                    doc: 'Đang chờ tài liệu — Đưa 4 góc trang giấy A4 vào khung...',
                    id_card: appState.cameraIdSides === 'both'
                        ? 'Thẻ căn cước (2 mặt): Đưa Mặt 1 vào khung xanh chữ nhật...'
                        : 'Thẻ căn cước (1 mặt): Đưa thẻ vào khung xanh chữ nhật...',
                    batch10: 'Chế độ +10 trang: Chụp liên tục nhiều tờ & tự động ghép PDF...',
                    ocr: 'Quét & Trích xuất văn bản OCR 41 ngôn ngữ — Giữ rõ nét chữ...'
                };
                hud.textContent = msgMap[m] || msgMap.doc;
            }
        }
    }

    function setCameraAutoMode(isAuto) {
        appState.cameraAutoMode = Boolean(isAuto);
        const autoChk = document.getElementById('toggleAutoShutter');
        if (autoChk) autoChk.checked = appState.cameraAutoMode;
        document.getElementById('btnCamAutoMode')?.classList.toggle('active', appState.cameraAutoMode);
        document.getElementById('btnCamManualMode')?.classList.toggle('active', !appState.cameraAutoMode);
        showToast(appState.cameraAutoMode ? 'Đã bật Tự động bắt 4 góc & tự chụp' : 'Đã chuyển sang Chụp thủ công');
    }

    function toggleCameraGridOverlay() {
        appState.cameraGridOn = !appState.cameraGridOn;
        document.getElementById('cameraGridLines')?.classList.toggle('hidden', !appState.cameraGridOn);
        document.getElementById('btnCameraGrid')?.classList.toggle('torch-active', appState.cameraGridOn);
    }

    function setCameraIdSidesMode(sidesMode) {
        appState.cameraIdSides = sidesMode === 'one' ? 'one' : 'both';
        appState.cameraIdStep = 1;
        document.getElementById('btnCamIdOneSide')?.classList.toggle('active', appState.cameraIdSides === 'one');
        document.getElementById('btnCamIdBothSides')?.classList.toggle('active', appState.cameraIdSides === 'both');
        const hud = document.getElementById('cameraHudStatus');
        if (hud) {
            hud.textContent = appState.cameraIdSides === 'both'
                ? 'Thẻ căn cước (Cả hai mặt): Đưa Mặt 1 vào khung xanh...'
                : 'Thẻ căn cước (Một mặt): Đưa thẻ vào khung xanh...';
        }
    }

    function openGalleryFromCameraModal() {
        const mode = appState.cameraPresetMode;
        closeCameraModal();
        if (mode === 'id_card') {
            switchAppMode('dual');
            switchMainNav('studio');
            document.getElementById(appState.cameraIdSides === 'both' ? 'quickBatchInput' : 'fileInput_front')?.click();
        } else if (mode === 'passport') {
            switchAppMode('dual');
            switchMainNav('studio');
            document.getElementById('fileInput_front')?.click();
        } else {
            if (mode === 'ocr') appState.pendingPostImportAction = 'edit_ocr';
            document.getElementById('a4FilesInput')?.click();
        }
    }

    /* --- Interactive Annotation Studio (#annotateModal: Highlight, Blur, Hide, Text + 100%-400% Zoom) --- */

    function getActiveEditableTarget() {
        if (appState.mode === 'a4' && appState.multiPages.length) {
            const page = getSelectedA4Page();
            if (page && page.processedCanvas) {
                return { kind: 'a4', page, canvas: page.processedCanvas };
            }
        }
        const side = (appState.activeStage === 'back' && appState.back.processedCanvas)
            ? 'back'
            : (appState.front.processedCanvas ? 'front' : (appState.back.processedCanvas ? 'back' : null));
        if (side) {
            return { kind: 'dual', side, slot: appState[side], canvas: appState[side].processedCanvas };
        }
        if (appState.multiPages.length) {
            const page = getSelectedA4Page();
            if (page && page.processedCanvas) return { kind: 'a4', page, canvas: page.processedCanvas };
        }
        return null;
    }

    function openAnnotateModal(initialTool = 'highlight') {
        const target = getActiveEditableTarget();
        if (!target || !window.EditorSuite) {
            showToast('Hãy mở hoặc quét ít nhất 1 trang tài liệu trước khi biên tập!');
            return;
        }
        const workCanvas = document.getElementById('annotateWorkCanvas');
        if (!workCanvas) return;

        workCanvas.width = target.canvas.width;
        workCanvas.height = target.canvas.height;
        const ctx = workCanvas.getContext('2d');
        ctx.drawImage(target.canvas, 0, 0);

        appState.annotate.target = target;
        appState.annotate.baseCanvas = cloneCanvas(target.canvas);
        appState.annotate.undoStack = [];
        appState.annotate.dragStart = null;
        appState.annotate.zoomPct = 100;

        const zSlider = document.getElementById('annotateZoomSlider');
        const zVal = document.getElementById('annotateZoomVal');
        if (zSlider) zSlider.value = '100';
        if (zVal) zVal.textContent = '100%';
        applyAnnotateCanvasZoomCss(100);

        setAnnotateTool(initialTool);
        document.getElementById('annotateModal')?.classList.remove('hidden');
    }

    function closeAnnotateModal() {
        document.getElementById('annotateModal')?.classList.add('hidden');
        appState.annotate.dragStart = null;
    }

    function setAnnotateTool(tool) {
        const valid = ['highlight', 'blur', 'hide', 'text'];
        const t = valid.includes(tool) ? tool : 'highlight';
        appState.annotate.tool = t;

        for (const k of valid) {
            document.getElementById('btnAnnoTool_' + k)?.classList.toggle('active', k === t);
        }
        document.getElementById('annoOptsHighlight')?.classList.toggle('hidden', t !== 'highlight');
        document.getElementById('annoOptsBlur')?.classList.toggle('hidden', t !== 'blur');
        document.getElementById('annoOptsHide')?.classList.toggle('hidden', t !== 'hide');
        document.getElementById('annoOptsText')?.classList.toggle('hidden', t !== 'text');
    }

    function setHighlightColor(colorKey) {
        appState.annotate.highlightColor = colorKey || 'yellow';
        ['yellow', 'emerald', 'cyan', 'rose'].forEach(k => {
            document.getElementById('hlSwatch_' + k)?.classList.toggle('active', k === appState.annotate.highlightColor);
        });
    }

    function applyAnnotateCanvasZoomCss(pct) {
        const workCanvas = document.getElementById('annotateWorkCanvas');
        if (!workCanvas) return;
        const baseDisplayW = Math.min(720, Math.max(300, (window.innerWidth || 900) - 90));
        const scaledW = Math.round((baseDisplayW * pct) / 100);
        workCanvas.style.width = `${scaledW}px`;
        workCanvas.style.height = 'auto';
    }

    function onAnnotateZoomChange(val) {
        const pct = Math.max(100, Math.min(400, parseInt(val, 10) || 100));
        appState.annotate.zoomPct = pct;
        const zVal = document.getElementById('annotateZoomVal');
        if (zVal) zVal.textContent = `${pct}%`;
        applyAnnotateCanvasZoomCss(pct);
    }

    function pushAnnotateUndoSnapshot() {
        const workCanvas = document.getElementById('annotateWorkCanvas');
        if (!workCanvas) return;
        if (appState.annotate.undoStack.length >= 15) {
            appState.annotate.undoStack.shift();
        }
        appState.annotate.undoStack.push(cloneCanvas(workCanvas));
    }

    function undoAnnotateStep() {
        const workCanvas = document.getElementById('annotateWorkCanvas');
        if (!workCanvas || !appState.annotate.undoStack.length) {
            showToast('Không còn bước nào để hoàn tác.');
            return;
        }
        const prev = appState.annotate.undoStack.pop();
        workCanvas.width = prev.width;
        workCanvas.height = prev.height;
        workCanvas.getContext('2d').drawImage(prev, 0, 0);
        appState.annotate.baseCanvas = cloneCanvas(workCanvas);
    }

    function setupAnnotateCanvasEvents() {
        const canvas = document.getElementById('annotateWorkCanvas');
        if (!canvas) return;

        const toCanvasPoint = (e) => {
            const rect = canvas.getBoundingClientRect();
            const pt = e.touches && e.touches.length ? e.touches[0] : (e.changedTouches && e.changedTouches.length ? e.changedTouches[0] : e);
            const sx = canvas.width / Math.max(1, rect.width);
            const sy = canvas.height / Math.max(1, rect.height);
            return {
                x: Math.max(0, Math.min(canvas.width - 1, Math.round((pt.clientX - rect.left) * sx))),
                y: Math.max(0, Math.min(canvas.height - 1, Math.round((pt.clientY - rect.top) * sy)))
            };
        };

        const onDown = (e) => {
            if (!window.EditorSuite) return;
            if (e.cancelable) e.preventDefault();
            const pt = toCanvasPoint(e);

            if (appState.annotate.tool === 'text') {
                const rawText = (document.getElementById('annoTextValue')?.value || '').trim();
                if (!rawText) {
                    document.getElementById('annoTextValue')?.focus();
                    showToast('Hãy nhập nội dung văn bản ở ô phía trên rồi chạm vào vị trí cần chèn!');
                    return;
                }
                pushAnnotateUndoSnapshot();
                const scaleFactor = Math.max(1, canvas.width / 900);
                const fontSize = Math.round((parseInt(document.getElementById('annoTextSize')?.value, 10) || 28) * scaleFactor);
                const color = document.getElementById('annoTextColor')?.value || '#0f172a';
                const bgStyle = document.getElementById('annoTextBg')?.value || 'none';
                EditorSuite.renderTextAnnotationOnCanvas(canvas.getContext('2d'), {
                    text: rawText,
                    x: pt.x,
                    y: pt.y,
                    fontSize,
                    color,
                    bgStyle
                });
                appState.annotate.baseCanvas = cloneCanvas(canvas);
                showToast('✓ Đã chèn văn bản vào trang!');
                return;
            }

            appState.annotate.dragStart = pt;
            appState.annotate.baseCanvas = cloneCanvas(canvas);
        };

        const onMove = (e) => {
            if (!appState.annotate.dragStart || !appState.annotate.baseCanvas) return;
            if (e.cancelable) e.preventDefault();
            const cur = toCanvasPoint(e);
            const s = appState.annotate.dragStart;
            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(appState.annotate.baseCanvas, 0, 0);

            const rx = Math.min(s.x, cur.x);
            const ry = Math.min(s.y, cur.y);
            const rw = Math.abs(cur.x - s.x);
            const rh = Math.abs(cur.y - s.y);

            ctx.save();
            const tool = appState.annotate.tool;
            if (tool === 'highlight') {
                const pal = EditorSuite.HIGHLIGHT_PALETTE[appState.annotate.highlightColor] || EditorSuite.HIGHLIGHT_PALETTE.yellow;
                ctx.fillStyle = `rgba(${pal.r}, ${pal.g}, ${pal.b}, 0.35)`;
                ctx.strokeStyle = pal.hex;
            } else if (tool === 'blur') {
                ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
                ctx.strokeStyle = '#38bdf8';
            } else {
                ctx.fillStyle = 'rgba(251, 55, 136, 0.22)';
                ctx.strokeStyle = '#fb3788';
            }
            ctx.lineWidth = Math.max(2, canvas.width / 420);
            ctx.fillRect(rx, ry, rw, rh);
            ctx.strokeRect(rx, ry, rw, rh);
            ctx.restore();
        };

        const onUp = (e) => {
            if (!appState.annotate.dragStart || !appState.annotate.baseCanvas || !window.EditorSuite) return;
            const cur = toCanvasPoint(e);
            const s = appState.annotate.dragStart;
            appState.annotate.dragStart = null;

            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(appState.annotate.baseCanvas, 0, 0);

            if (Math.abs(cur.x - s.x) < 4 || Math.abs(cur.y - s.y) < 4) return;

            pushAnnotateUndoSnapshot();
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const rect = { x0: s.x, y0: s.y, x1: cur.x, y1: cur.y };
            const tool = appState.annotate.tool;

            if (tool === 'highlight') {
                EditorSuite.applyHighlightRectBuffer(imgData.data, canvas.width, canvas.height, rect, appState.annotate.highlightColor);
            } else if (tool === 'blur') {
                const blurMode = document.getElementById('annoBlurModeSelect')?.value || 'mosaic';
                const strength = parseInt(document.getElementById('annoBlurStrength')?.value, 10) || 14;
                EditorSuite.applyPrivacyBlurRectBuffer(imgData.data, canvas.width, canvas.height, rect, blurMode, strength);
            } else if (tool === 'hide') {
                const hideMode = document.getElementById('annoHideModeSelect')?.value || 'paper_auto';
                EditorSuite.applyHideRedactRectBuffer(imgData.data, canvas.width, canvas.height, rect, hideMode);
            }

            ctx.putImageData(imgData, 0, 0);
            appState.annotate.baseCanvas = cloneCanvas(canvas);
        };

        canvas.addEventListener('mousedown', onDown);
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
        canvas.addEventListener('touchstart', onDown, { passive: false });
        window.addEventListener('touchmove', onMove, { passive: false });
        window.addEventListener('touchend', onUp);
    }

    function applyAnnotateModalResult() {
        const workCanvas = document.getElementById('annotateWorkCanvas');
        const target = appState.annotate.target;
        if (!workCanvas || !target) return;

        if (target.kind === 'a4' && target.page) {
            target.page.processedCanvas = cloneCanvas(workCanvas);
            target.page.warpedCanvas = cloneCanvas(workCanvas);
            target.page._proxyCanvas = buildPreviewProxyCanvas(target.page.warpedCanvas, 920);
            target.page.bgMode = 'original';
            target.page.brightness = 0;
            target.page.contrast = 0;
            target.page.fineRotate = 0;
            target.page.dataUrl = target.page.processedCanvas.toDataURL('image/jpeg', 0.96);
            refreshAutoTimestampFilename('a4', false);
            renderMultiPagesGrid();
            syncActiveA4StageUI();
        } else if (target.kind === 'dual' && target.slot) {
            target.slot.processedCanvas = cloneCanvas(workCanvas);
            target.slot.warpedCanvas = cloneCanvas(workCanvas);
            target.slot.bgMode = 'original';
            target.slot.brightness = 0;
            target.slot.contrast = 0;
            target.slot.fineRotate = 0;
            target.slot.finalDataUrl = target.slot.processedCanvas.toDataURL('image/jpeg', 0.95);
            const stageCanvas = document.getElementById('canvas_' + target.side);
            if (stageCanvas) {
                stageCanvas.width = target.slot.processedCanvas.width;
                stageCanvas.height = target.slot.processedCanvas.height;
                stageCanvas.getContext('2d').drawImage(target.slot.processedCanvas, 0, 0);
            }
            refreshAutoTimestampFilename('dual', false);
            syncSlotControlsUI(target.side);
            renderA4PreviewAndPrintDom();
        }

        closeAnnotateModal();
        setStatus('Đã lưu các chỉnh sửa biên tập (Tô sáng / Làm mờ / Ẩn chi tiết / Văn bản) lên trang tài liệu.');
        showToast('✓ Đã áp dụng biên tập lên trang!');
    }

    /* --- Settings Modal (#settingsModal), App Passcode Lock, Biometric & Smart Trash --- */

    const APP_LOCK_STORAGE_KEY = 'scannerrin_applock_v5';

    function getAppLockConfig() {
        try {
            const raw = localStorage.getItem(APP_LOCK_STORAGE_KEY);
            if (!raw) return { enabled: false, salt: '', hash: '', biometricEnabled: false, credentialId: '' };
            const parsed = JSON.parse(raw);
            return {
                enabled: Boolean(parsed.enabled && parsed.salt && parsed.hash),
                salt: String(parsed.salt || ''),
                hash: String(parsed.hash || ''),
                biometricEnabled: Boolean(parsed.biometricEnabled && parsed.credentialId),
                credentialId: String(parsed.credentialId || '')
            };
        } catch (_) {
            return { enabled: false, salt: '', hash: '', biometricEnabled: false, credentialId: '' };
        }
    }

    function saveAppLockConfig(cfg) {
        try {
            localStorage.setItem(APP_LOCK_STORAGE_KEY, JSON.stringify(cfg));
        } catch (_) {}
    }

    async function openSettingsModal(expandTrash = false) {
        document.getElementById('settingsModal')?.classList.remove('hidden');
        if (expandTrash) {
            document.getElementById('smartTrashListBox')?.classList.remove('hidden');
        }
        await syncSettingsModalUI();
    }

    function closeSettingsModal() {
        document.getElementById('settingsModal')?.classList.add('hidden');
        document.getElementById('appPasscodeSetupBox')?.classList.add('hidden');
    }

    async function syncSettingsModalUI() {
        const cfg = getAppLockConfig();
        const chkLock = document.getElementById('chkAppPasscodeLock');
        const btnLockNow = document.getElementById('btnLockAppNow');
        const chkBio = document.getElementById('chkBiometricLock');
        const themeLbl = document.getElementById('settingsThemeLabel');

        if (chkLock) chkLock.checked = cfg.enabled;
        if (btnLockNow) btnLockNow.classList.toggle('hidden', !cfg.enabled);
        if (chkBio) chkBio.checked = cfg.biometricEnabled;
        if (themeLbl) {
            themeLbl.textContent = appState.theme === 'dark'
                ? 'Đang dùng: Kính Đêm Sâu (Prismatic Obsidian)'
                : 'Đang dùng: Kính Pha Lê Sáng (Crystal Daylight)';
        }

        if (window.EditorSuite) {
            const bioSub = document.getElementById('biometricSupportSubtext');
            const avail = await EditorSuite.isPlatformBiometricAvailable();
            if (bioSub) {
                bioSub.textContent = avail
                    ? 'Thiết bị hỗ trợ Face ID / Touch ID / Vân tay phần cứng trực tiếp'
                    : 'Mở khóa bằng Face ID / Vân tay (yêu cầu bật Khóa Ứng dụng trước)';
            }
        }

        if (window.VaultSync && typeof VaultSync.getVaultStorageStats === 'function') {
            const stats = await VaultSync.getVaultStorageStats();
            const sizeStr = window.PdfToolbox && PdfToolbox.formatFileSizeAuto
                ? PdfToolbox.formatFileSizeAuto(stats.approxBytes)
                : `${Math.round(stats.approxBytes / 1024)} KB`;
            const statsEl = document.getElementById('storageStatsText');
            const trashBadge = document.getElementById('trashCountBadge');
            if (statsEl) {
                statsEl.textContent = `${stats.activeCount} hồ sơ đang lưu (${stats.totalPages} trang) • Dung lượng: ${sizeStr}`;
            }
            if (trashBadge) {
                trashBadge.textContent = `${stats.trashCount} mục`;
            }
            await renderSmartTrashListUI();
        }
    }

    async function renderSmartTrashListUI() {
        const container = document.getElementById('smartTrashItemsContainer');
        if (!container || !window.VaultSync || typeof VaultSync.listTrashDocuments !== 'function') return;

        const items = await VaultSync.listTrashDocuments();
        if (!items.length) {
            container.innerHTML = `<div style="font-size:12px; color:var(--text-muted); text-align:center; padding:10px;">Thùng rác đang trống.</div>`;
            return;
        }
        container.innerHTML = items.map(item => `
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 10px; border-radius:10px; background:var(--lg-fill); border:1px solid var(--lg-border-outer);">
                <div style="min-width:0;">
                    <strong style="font-size:12.5px; color:var(--text-primary); display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(item.title)}</strong>
                    <span style="font-size:11px; color:var(--text-muted);">${item.pageCount} trang • Còn ${item.daysRemaining} ngày</span>
                </div>
                <button type="button" class="btn btn-sm btn-emerald" onclick="restoreTrashDocUI('${item.docId}')">Khôi phục</button>
            </div>
        `).join('');
    }

    function toggleSmartTrashSection() {
        const box = document.getElementById('smartTrashListBox');
        if (!box) return;
        box.classList.toggle('hidden');
        if (!box.classList.contains('hidden')) {
            renderSmartTrashListUI();
        }
    }

    async function restoreTrashDocUI(docId) {
        if (!window.VaultSync || typeof VaultSync.restoreDocumentFromTrash !== 'function') return;
        await VaultSync.restoreDocumentFromTrash(docId);
        await renderDocsHubGrid();
        await refreshVaultListUI();
        await syncSettingsModalUI();
        showToast('✓ Đã khôi phục hồ sơ từ Thùng rác thông minh!');
    }

    async function emptySmartTrashUI() {
        if (!window.VaultSync || typeof VaultSync.emptySmartTrash !== 'function') return;
        const removed = await VaultSync.emptySmartTrash();
        await syncSettingsModalUI();
        showToast(removed > 0 ? `Đã dọn vĩnh viễn ${removed} hồ sơ trong Thùng rác.` : 'Thùng rác đã sạch.');
    }

    async function clearAllMyDataUI() {
        if (!window.VaultSync || typeof VaultSync.clearAllVaultData !== 'function') return;
        await VaultSync.clearAllVaultData();
        clearAllMultiPages();
        await renderDocsHubGrid();
        await refreshVaultListUI();
        await syncSettingsModalUI();
        showToast('Đã xóa sạch toàn bộ dữ liệu hồ sơ lưu trên thiết bị.');
    }

    function onToggleAppLockSwitch(checked) {
        const cfg = getAppLockConfig();
        const setupBox = document.getElementById('appPasscodeSetupBox');
        if (checked) {
            setupBox?.classList.remove('hidden');
            document.getElementById('appNewPasscodeInput')?.focus();
        } else {
            cfg.enabled = false;
            cfg.biometricEnabled = false;
            saveAppLockConfig(cfg);
            setupBox?.classList.add('hidden');
            syncSettingsModalUI();
            showToast('Đã tắt Khóa Ứng dụng.');
        }
    }

    function saveAppPasscodeNow() {
        if (!window.EditorSuite) return;
        const inp = document.getElementById('appNewPasscodeInput');
        const val = (inp?.value || '').trim();
        try {
            const rec = EditorSuite.createPasscodeRecord(val);
            const prev = getAppLockConfig();
            saveAppLockConfig({
                ...prev,
                enabled: true,
                salt: rec.salt,
                hash: rec.hash
            });
            if (inp) inp.value = '';
            document.getElementById('appPasscodeSetupBox')?.classList.add('hidden');
            syncSettingsModalUI();
            showToast('🔒 Đã thiết lập mã Khóa Ứng dụng thành công!');
        } catch (err) {
            showToast(err.message);
        }
    }

    function lockAppNow(silent = false) {
        const cfg = getAppLockConfig();
        if (!cfg.enabled) return;
        closeSettingsModal();
        const overlay = document.getElementById('appLockOverlay');
        const pinInp = document.getElementById('appLockPinInput');
        const errMsg = document.getElementById('appLockErrorMsg');
        const bioBtn = document.getElementById('btnUnlockBiometric');
        if (pinInp) pinInp.value = '';
        errMsg?.classList.add('hidden');
        if (bioBtn) bioBtn.classList.toggle('hidden', !cfg.biometricEnabled);
        overlay?.classList.remove('hidden');
        if (!silent) showToast('🔒 Ứng dụng đã khóa bảo mật.');
    }

    function unlockAppWithPasscode() {
        if (!window.EditorSuite) return;
        const cfg = getAppLockConfig();
        const pinInp = document.getElementById('appLockPinInput');
        const errMsg = document.getElementById('appLockErrorMsg');
        const entered = (pinInp?.value || '').trim();

        if (EditorSuite.verifyPasscodeRecord(entered, cfg.salt, cfg.hash)) {
            if (pinInp) pinInp.value = '';
            errMsg?.classList.add('hidden');
            document.getElementById('appLockOverlay')?.classList.add('hidden');
            if (window.MobileNative) MobileNative.triggerHapticFeedback('success');
            showToast('✓ Đã mở khóa ScannerRin!');
        } else {
            errMsg?.classList.remove('hidden');
            if (window.MobileNative) MobileNative.triggerHapticFeedback('error');
        }
    }

    async function onToggleBiometricSwitch(checked) {
        if (!window.EditorSuite) return;
        const cfg = getAppLockConfig();
        const chk = document.getElementById('chkBiometricLock');

        if (!checked) {
            cfg.biometricEnabled = false;
            saveAppLockConfig(cfg);
            showToast('Đã tắt xác thực sinh trắc học.');
            return;
        }

        if (!cfg.enabled) {
            if (chk) chk.checked = false;
            document.getElementById('chkAppPasscodeLock').checked = true;
            document.getElementById('appPasscodeSetupBox')?.classList.remove('hidden');
            showToast('Hãy đặt mã PIN Khóa Ứng dụng trước khi bật Face ID / Vân tay!');
            return;
        }

        try {
            const credId = await EditorSuite.registerPlatformBiometric();
            cfg.biometricEnabled = true;
            cfg.credentialId = credId;
            saveAppLockConfig(cfg);
            showToast('✓ Đã kích hoạt mở khóa bằng Face ID / Vân tay!');
        } catch (err) {
            if (chk) chk.checked = false;
            showToast(err.message || 'Thiết bị hiện tại chưa hỗ trợ sinh trắc học trực tiếp.');
        }
    }

    async function unlockAppWithBiometric() {
        if (!window.EditorSuite) return;
        const cfg = getAppLockConfig();
        try {
            const ok = await EditorSuite.verifyPlatformBiometric(cfg.credentialId);
            if (ok) {
                document.getElementById('appLockOverlay')?.classList.add('hidden');
                showToast('✓ Đã xác thực sinh trắc học thành công!');
            }
        } catch (_) {
            showToast('Không xác thực được sinh trắc học — Vui lòng nhập mã khóa.');
        }
    }

    function togglePrivacyPolicyCard() {
        document.getElementById('privacyTermsCard')?.classList.toggle('hidden');
    }

    async function shareScannerRinApp() {
        const shareUrl = (window.location.protocol === 'http:' || window.location.protocol === 'https:')
            ? window.location.origin + window.location.pathname
            : 'https://rinpt95.github.io';
        if (navigator.share) {
            try {
                await navigator.share({
                    title: 'ScannerRin — Quét A4 AI, Ghép CCCD 2 Mặt & PDF Offline',
                    text: 'Ứng dụng ScannerRin quét tài liệu A4 rõ nét, ghép CCCD 2 mặt, tô sáng, làm mờ bảo mật & OCR 41 ngôn ngữ Offline 100%:',
                    url: shareUrl
                });
                return;
            } catch (_) {}
        }
        try {
            await navigator.clipboard.writeText(shareUrl);
            showToast(`Đã sao chép liên kết chia sẻ ScannerRin: ${shareUrl}`);
        } catch (_) {
            showToast(`Liên kết ứng dụng ScannerRin: ${shareUrl}`);
        }
    }

    /* =========================================================================
       11F. v5.1 IMMEDIATE POST-SCAN ACTION CONTROLLERS (TRUE-ASPECT CCCD & OCR)
       ========================================================================= */

    function syncDualPostScanActionBar() {
        const dualSection = document.getElementById('viewDualMode');
        const bar = document.getElementById('dualPostScanActionBar');
        const wMm = Math.max(20, Number(appState.config.widthMm) || 85.6);
        const hMm = Math.max(20, Number(appState.config.heightMm) || 53.98);

        if (dualSection) {
            dualSection.style.setProperty('--dual-card-aspect', `${wMm} / ${hMm}`);
        }
        if (!bar) return;

        const hasFront = Boolean(appState.front.processedCanvas && appState.front.finalDataUrl);
        const hasBack = Boolean(appState.back.processedCanvas && appState.back.finalDataUrl);
        bar.classList.toggle('hidden', !hasFront && !hasBack);
        if (!hasFront && !hasBack) return;

        const isPassport = appState.config.preset === 'passport';
        const titleEl = document.getElementById('dualQuickTitleText');
        const badgeEl = document.getElementById('dualQuickRatioBadge');
        if (titleEl) {
            const sideCount = (hasFront ? 1 : 0) + (hasBack ? 1 : 0);
            titleEl.textContent = isPassport
                ? `Kết quả quét Hộ chiếu (${sideCount} mặt • Đúng tỷ lệ thực)`
                : `Kết quả quét CCCD (${sideCount}/2 mặt • Đúng tỷ lệ thực 100%)`;
        }
        if (badgeEl) {
            badgeEl.textContent = `${wMm} × ${hMm} mm (1:1 trên A4)`;
        }

        const syncMiniSlot = (sideKey, hasCard, slotObj) => {
            const cap = sideKey === 'front' ? 'Front' : 'Back';
            const imgEl = document.getElementById('dualQuickThumb' + cap);
            const btnAdd = document.getElementById('btnDualQuickAdd' + cap);
            const slotWrap = document.getElementById('dualQuickSlot' + cap);
            const frameEl = slotWrap ? slotWrap.querySelector('.dual-mini-card-frame') : null;
            const lblEl = slotWrap ? slotWrap.querySelector('.dual-mini-card-label') : null;

            if (frameEl) frameEl.classList.toggle('has-card', hasCard);
            if (lblEl) {
                const baseTitle = sideKey === 'front' ? '1. Mặt Trước' : '2. Mặt Sau';
                lblEl.textContent = hasCard && slotObj.detectedLabel
                    ? `${baseTitle} • ${slotObj.detectedLabel}`
                    : baseTitle;
            }
            if (imgEl) {
                if (hasCard) {
                    imgEl.src = slotObj.finalDataUrl;
                    imgEl.classList.remove('hidden');
                } else {
                    imgEl.removeAttribute('src');
                    imgEl.classList.add('hidden');
                }
            }
            if (btnAdd) {
                btnAdd.classList.toggle('hidden', hasCard);
            }
        };

        syncMiniSlot('front', hasFront, appState.front);
        syncMiniSlot('back', hasBack, appState.back);
    }

    function focusDualSideForEdit(side) {
        const targetSide = side === 'back' ? 'back' : 'front';
        const slot = appState[targetSide];
        if (!slot.processedCanvas) {
            triggerDualQuickAddSide(targetSide);
            return;
        }
        appState.activeStage = targetSide;
        if (appState.device.effectiveLayout === 'mobile') {
            switchMobileDualPane(targetSide);
        }
        document.getElementById('cardPanel_' + targetSide)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    function triggerDualQuickAddSide(side) {
        const targetSide = side === 'back' ? 'back' : 'front';
        appState.activeStage = targetSide;
        detectDeviceProfile();
        if (appState.device.effectiveLayout === 'mobile') {
            appState.cameraIdSides = 'one';
            openCameraModal(targetSide, appState.config.preset === 'passport' ? 'passport' : 'id_card');
        } else {
            document.getElementById('fileInput_' + targetSide)?.click();
        }
    }

    function buildDualComposedSheetCanvas(dpi = 300) {
        const hasFront = Boolean(appState.front.processedCanvas);
        const hasBack = Boolean(appState.back.processedCanvas);
        if (!hasFront && !hasBack) return null;

        const layout = computeDualA4LayoutMm();
        const pxPerMm = dpi / 25.4;

        // If both sides exist, compose a crisp high-DPI true-ratio 2-face card sheet (or 1:1 card if single side)
        const cardPxW = Math.max(200, Math.round(layout.cardW * pxPerMm));
        const cardPxH = Math.max(120, Math.round(layout.cardH * pxPerMm));
        const radPx = layout.radiusMm > 0 ? Math.round(layout.radiusMm * pxPerMm) : 0;
        const padPx = Math.round(5 * pxPerMm);
        const gapPx = Math.round(Math.max(5, appState.config.gapMm) * pxPerMm);

        let sheetW, sheetH;
        const cardsToDraw = [];
        if (hasFront && hasBack) {
            if (layout.arrange !== 'horizontal') {
                sheetW = cardPxW + padPx * 2;
                sheetH = cardPxH * 2 + gapPx + padPx * 2;
                cardsToDraw.push({ canvas: appState.front.processedCanvas, x: padPx, y: padPx });
                cardsToDraw.push({ canvas: appState.back.processedCanvas, x: padPx, y: padPx + cardPxH + gapPx });
            } else {
                sheetW = cardPxW * 2 + gapPx + padPx * 2;
                sheetH = cardPxH + padPx * 2;
                cardsToDraw.push({ canvas: appState.front.processedCanvas, x: padPx, y: padPx });
                cardsToDraw.push({ canvas: appState.back.processedCanvas, x: padPx + cardPxW + gapPx, y: padPx });
            }
        } else {
            const single = hasFront ? appState.front.processedCanvas : appState.back.processedCanvas;
            sheetW = cardPxW + padPx * 2;
            sheetH = cardPxH + padPx * 2;
            cardsToDraw.push({ canvas: single, x: padPx, y: padPx });
        }

        const out = document.createElement('canvas');
        out.width = sheetW;
        out.height = sheetH;
        const ctx = out.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, sheetW, sheetH);

        for (const item of cardsToDraw) {
            ctx.save();
            if (radPx > 1) {
                drawRoundedRectPath(ctx, item.x, item.y, cardPxW, cardPxH, radPx);
                ctx.clip();
            }
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            // Aspect-preserving contain fit (0% distortion!)
            const sw = Math.max(1, item.canvas.width);
            const sh = Math.max(1, item.canvas.height);
            const sc = Math.min(cardPxW / sw, cardPxH / sh);
            const dw = Math.round(sw * sc);
            const dh = Math.round(sh * sc);
            ctx.drawImage(
                item.canvas,
                item.x + Math.round((cardPxW - dw) * 0.5),
                item.y + Math.round((cardPxH - dh) * 0.5),
                dw,
                dh
            );
            ctx.restore();

            ctx.save();
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
            ctx.lineWidth = Math.max(1, Math.round(dpi / 200));
            drawRoundedRectPath(ctx, item.x, item.y, cardPxW, cardPxH, radPx);
            ctx.stroke();
            ctx.restore();
        }
        return out;
    }

    function exportDualComposedImage(skipSavePrompt = false) {
        const composed = buildDualComposedSheetCanvas(300);
        if (!composed || !window.PdfToolbox) {
            showToast('Chưa có ảnh CCCD / giấy tờ để lưu!');
            return;
        }
        if (!skipSavePrompt) {
            openSaveFileModal('dual_jpg');
            return;
        }
        const cleanName = PdfToolbox.formatCleanFilename(getCleanExportBaseName(), 'jpg', getDefaultTimestampBaseName());
        composed.toBlob((blob) => {
            if (!blob) return;
            downloadBlobCleanName(blob, cleanName);
            setStatus(`Đã lưu ảnh CCCD đúng tỷ lệ thực: "${cleanName}".`);
            showToast(`✓ Đã lưu ảnh: ${cleanName}`);
        }, 'image/jpeg', 0.95);
    }

    function shareDualComposedImage() {
        const composed = buildDualComposedSheetCanvas(300);
        if (!composed || !window.PdfToolbox) {
            showToast('Chưa có ảnh CCCD / giấy tờ để chia sẻ!');
            return;
        }
        refreshAutoTimestampFilename('dual', false);
        const cleanName = PdfToolbox.formatCleanFilename(getCleanExportBaseName(), 'jpg', getDefaultTimestampBaseName());
        composed.toBlob(async (blob) => {
            if (!blob) return;
            if (window.MobileNative) {
                const res = await MobileNative.saveOrShareBlobClean(blob, cleanName, 'image/jpeg', true);
                if (res !== 'aborted') {
                    MobileNative.triggerHapticFeedback('success');
                    showToast(`✓ Đã chia sẻ ảnh: ${cleanName}`);
                }
                return;
            }
            if (navigator.share && navigator.canShare && typeof File !== 'undefined') {
                try {
                    const file = new File([blob], cleanName, { type: 'image/jpeg' });
                    if (navigator.canShare({ files: [file] })) {
                        await navigator.share({ files: [file], title: cleanName.replace(/\.jpg$/i, '') });
                        showToast(`✓ Đã chia sẻ ảnh: ${cleanName}`);
                        return;
                    }
                } catch (err) {
                    if (err && err.name === 'AbortError') return;
                }
            }
            downloadBlobCleanName(blob, cleanName);
            showToast(`Đã tải ảnh CCCD: ${cleanName}`);
        }, 'image/jpeg', 0.95);
    }

    function exportCurrentOcrOrPagePdf() {
        if (appState.mode === 'dual' && !appState.multiPages.length) {
            exportDualModePDF();
        } else {
            exportMultiModePDF();
        }
    }

    async function shareOcrTextOrPdf() {
        const txt = (document.getElementById('ocrResultText')?.value || '').trim();
        if (txt && navigator.share && (!appState.device.supportsWebShareFiles)) {
            try {
                await navigator.share({ title: getCleanExportBaseName(), text: txt });
                showToast('✓ Đã chia sẻ văn bản OCR!');
                return;
            } catch (err) {
                if (err && err.name === 'AbortError') return;
            }
        }
        if (appState.mode === 'dual' && !appState.multiPages.length) {
            shareDualModePDF();
        } else {
            shareMultiModePDF();
        }
    }

    function printFromOcrModal() {
        closeOcrModal();
        if (appState.mode === 'dual' && !appState.multiPages.length) {
            printDualModeA4();
        } else {
            printMultiModeA4();
        }
    }

    /* =========================================================================
       12. KEYBOARD SHORTCUTS, SERVICE WORKER & BOOTSTRAP
       ========================================================================= */

    window.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
            if (appState.mode === 'dual') {
                const layout = computeDualA4LayoutMm();
                updateDynamicPrintPageStyle(appState.orientation);
                buildDualPrintAreaDom(layout, true);
            } else {
                prepareMultiModePrintArea();
            }
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
            e.preventDefault();
            if (appState.mode === 'dual') exportDualModePDF(false);
            else exportMultiModePDF(false);
        } else if (e.key === 'Escape') {
            closeTopActiveOverlay();
        }
    });

    window.addEventListener('DOMContentLoaded', () => {
        try {
            const savedTheme = localStorage.getItem('scannerrin_theme_v5');
            if (savedTheme === 'dark' || savedTheme === 'light') {
                appState.theme = savedTheme;
            } else {
                appState.theme = 'dark';
            }
            document.documentElement.setAttribute('data-theme', appState.theme);
        } catch (_) {
            document.documentElement.setAttribute('data-theme', 'dark');
        }

        detectDeviceProfile();
        window.addEventListener('resize', () => {
            detectDeviceProfile();
        });
        window.addEventListener('orientationchange', () => {
            setTimeout(detectDeviceProfile, 80);
        });
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', () => {
                detectDeviceProfile();
            });
        }

        if (window.MobileNative) {
            MobileNative.syncNativeStatusBar(appState.theme);
            MobileNative.bindInstallPromptListeners(() => syncMobileAppInstallUI());
            MobileNative.registerHardwareBackHandler(closeTopActiveOverlay);
        }

        setupA4Dropzone();
        setupStageDragDrop('front');
        setupStageDragDrop('back');
        setupGlobalPasteHandler();
        setupCropModalEvents();
        setupCompareSliderEvents();
        setupEraserCanvasEvents();
        setupAnnotateCanvasEvents();
        setupSignaturePadEvents();
        initOcrAndTranslateSelects();
        renderUpdateChangelogItems(_localDefaultChangelog, _localDefaultReleaseDate);

        // Sanitize filename underscores on blur as well as live preview
        ['mpPdfFilename', 'dualPdfFilename'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('blur', () => updateCleanNameHints(true));
        });

        refreshAutoTimestampFilename('both', true);
        updateDynamicPrintPageStyle('portrait');
        renderMultiPagesGrid();
        renderA4PreviewAndPrintDom();
        renderDocsHubGrid();
        syncDocsActiveSessionBanner();

        // Enforce App Passcode Lock on startup if user enabled it in Settings
        if (getAppLockConfig().enabled) {
            lockAppNow(true);
        }

        let hasPreviewUpdateParam = false;

        // Handle URL actions: ?sync=123456, ?download=app, ?updated=..., ?preview_update=..., ?action=scan_a4, ?action=dual_card
        try {
            const params = new URLSearchParams(window.location.search);
            const syncParam = params.get('sync');
            const actionParam = params.get('action');
            const downloadParam = params.get('download');
            const updatedParam = params.get('updated');
            const previewUpdParam = params.get('preview_update');

            if (updatedParam) {
                const cleanVer = String(updatedParam).replace(/[^0-9.a-zA-Z_-]/g, '').slice(0, 20);
                setTimeout(() => {
                    showToast(`✓ Đã cập nhật phần mềm lên phiên bản ${cleanVer || APP_VERSION} thành công!`);
                }, 280);
                try {
                    const cleanUrl = new URL(window.location.href);
                    cleanUrl.searchParams.delete('updated');
                    window.history.replaceState({}, document.title, cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
                } catch (_) {}
            }

            if (previewUpdParam && /^\d+\.\d+\.\d+$/.test(previewUpdParam.trim())) {
                hasPreviewUpdateParam = true;
                simulateGithubUpdatePreview(previewUpdParam.trim()).catch(() => {});
            }

            if (syncParam && /^\d{6}$/.test(syncParam.trim())) {
                openVaultSyncModal('sync');
                const inp = document.getElementById('syncReceiveCodeInput');
                if (inp) inp.value = syncParam.trim();
                setTimeout(() => connectAndReceiveCloudSync(), 350);
            } else if (downloadParam === 'app') {
                setTimeout(() => openDownloadAppModal(), 180);
            } else if (actionParam === 'dual_card') {
                switchAppMode('dual');
                switchMainNav('studio');
            } else if (actionParam === 'scan_a4' && appState.device.effectiveLayout === 'mobile') {
                setTimeout(() => triggerSmartCamera('a4'), 250);
            }
        } catch (_) {}

        // Register Offline Service Worker on Web/PWA (skip inside Native Capacitor APK/IPA where assets are already local)
        const isNativeBundle = window.MobileNative && MobileNative.isNativeCapacitor();
        if (!isNativeBundle && 'serviceWorker' in navigator && window.isSecureContext) {
            navigator.serviceWorker.register('./sw.js').catch(() => {});
        }

        // Silent non-blocking update check 1.5s after startup
        if (!hasPreviewUpdateParam) {
            setTimeout(() => {
                checkGithubUpdateNow(false).catch(() => {});
            }, 1500);
        }
    });

    // Expose public UI handlers explicitly on window for HTML inline events
    Object.assign(window, {
        switchAppMode,
        cycleLayoutMode,
        toggleGlassTheme,
        switchMobileDualPane,
        toggleMobileInspectorSheet,
        updateCleanNameHints,
        refreshAutoTimestampFilename,
        onManualFilenameInput,
        openSaveFileModal,
        closeSaveFileModal,
        onSaveModalNameInput,
        onSaveModalKeydown,
        resetSaveModalTimestampName,
        confirmSaveFileModal,
        applyPrintCrispModeQuick,
        handleA4FilesUpload,
        ingestA4Files,
        addA4ScannedPage,
        selectA4Page,
        openSelectedA4CropModal,
        autoRedetectSelectedA4,
        autoDeskewSelectedA4,
        rotateSelectedA4,
        restoreSelectedA4,
        onSelectedA4AspectChange,
        onSelectedA4FilterChange,
        onSelectedA4FineRotate,
        onSelectedA4Sliders,
        commitSelectedA4Slider,
        resetSelectedA4Slider,
        moveMultiPage,
        rotateMultiPage,
        toggleMultiPageWhiteBg,
        deleteMultiPage,
        clearAllMultiPages,
        cleanAllMultiPages,
        applyGlobalFilterToAllMultiPages,
        exportMultiModePDF,
        shareMultiModePDF,
        printMultiModeA4,
        selectActiveStage,
        handleSingleFileUpload,
        handleQuickBatchUpload,
        runAutoTightCrop,
        runAutoDeskew,
        restoreOriginalCard,
        rotateCard90,
        onFineRotateChange,
        onBgModeChange,
        onAdjustSlider,
        commitDualSlider,
        resetSingleSlider,
        swapFrontAndBack,
        setA4Orientation,
        onPresetChange,
        onDimensionManualInput,
        onScalePercentChange,
        onConfigParamChange,
        exportDualModePDF,
        shareDualModePDF,
        printDualModeA4,
        triggerSmartCamera,
        handleNativeCameraCapture,
        openNativeHdCameraFromModal,
        openCameraModal,
        toggleCameraViewFitMode,
        switchCameraFacing,
        toggleCameraTorch,
        undoLastBatchCapture,
        finishBatchCameraSession,
        closeCameraModal,
        captureCameraFrame,
        openCropModal,
        openMultiPageCropModal,
        closeCropModal,
        autoDetectCornersInModal,
        setFullCornersInModal,
        rotateCropModalSource,
        applyCropModalResult,
        renderCropLivePreview,
        mobileDockAddFile,
        mobileDockOpenSettings,
        mobileDockTriggerScan,
        mobileDockPrint,
        mobileDockExportPdf,
        openQrConnectModal,
        closeQrConnectModal,
        buildIsoQrMatrix,
        // v3.0 Studio Extensions
        toggleOmniFixDrawer,
        onOmniFixToggleChange,
        applyCurrentOmniFixToAllPages,
        toggleCompareSlider,
        openEraserModal,
        closeEraserModal,
        undoEraserStroke,
        applyEraserResult,
        openOcrModal,
        closeOcrModal,
        runOcrOnCurrentPage,
        runOcrOnAllPages,
        copyOcrText,
        runImageTranslation,
        applyTranslatedImageToPage,
        downloadTranslatedImage,
        openSignatureModal,
        closeSignatureModal,
        updateSigPadColor,
        clearSigPad,
        handleSignatureImageUpload,
        addSignatureToDocument,
        removeSignatureById,
        exportCurrentToWord,
        exportCurrentToExcel,
        exportCurrentToImages,
        exportCurrentToTxt,
        openVaultSyncModal,
        closeVaultSyncModal,
        switchVaultSyncTab,
        selectVaultFolderFilter,
        saveCurrentProjectToVaultQuick,
        refreshVaultListUI,
        openDocumentFromVault,
        deleteDocumentFromVault,
        startCloudSyncSendSession,
        connectAndReceiveCloudSync,
        exportCloudBackupFile,
        handleImportCloudPackage,
        // v4.0 Mobile App Extensions (iOS & Android)
        openDownloadAppModal,
        closeDownloadAppModal,
        switchDownloadAppTab,
        downloadAndroidApkNow,
        installOneTapMobileApp,
        installIosAppProfileNow,
        dismissMobileInstallBanner,
        closeTopActiveOverlay,
        // v4.0 In-App Auto-Updater
        openUpdateAppModal,
        closeUpdateAppModal,
        checkGithubUpdateNow,
        executeInAppUpdateNow,
        downloadUpdatedApkFromGithub,
        forceRefreshCurrentAppCache,
        dismissGithubUpdateBanner,
        simulateGithubUpdatePreview,
        // v5.0 ScannerRin 3-Pillar Hub, Actions Center, Multi-Mode Camera, Annotation & App Security
        switchMainNav,
        syncDocsActiveSessionBanner,
        selectDocsHubFolder,
        renderDocsHubGrid,
        onDocsHubPrimaryScan,
        onDocsHubImportFiles,
        switchActionsHubTab,
        runActionHubItem,
        clearWatermarkAndNotify,
        shareDocumentViaEmailOrSystem,
        selectCameraPresetMode,
        setCameraAutoMode,
        toggleCameraGridOverlay,
        setCameraIdSidesMode,
        openGalleryFromCameraModal,
        openAnnotateModal,
        closeAnnotateModal,
        setAnnotateTool,
        setHighlightColor,
        onAnnotateZoomChange,
        undoAnnotateStep,
        applyAnnotateModalResult,
        openSettingsModal,
        closeSettingsModal,
        syncSettingsModalUI,
        toggleSmartTrashSection,
        restoreTrashDocUI,
        emptySmartTrashUI,
        clearAllMyDataUI,
        onToggleAppLockSwitch,
        saveAppPasscodeNow,
        lockAppNow,
        unlockAppWithPasscode,
        onToggleBiometricSwitch,
        unlockAppWithBiometric,
        togglePrivacyPolicyCard,
        shareScannerRinApp,
        // v5.1 & v5.2 Immediate Post-Scan Action Bars, Single-Side CCCD Pairing & Horizontal/Vertical CCCD Arrangement
        syncDualPostScanActionBar,
        focusDualSideForEdit,
        triggerDualQuickAddSide,
        exportDualComposedImage,
        shareDualComposedImage,
        exportCurrentOcrOrPagePdf,
        shareOcrTextOrPdf,
        printFromOcrModal,
        setDualCardArrangement,
        getNextSmartDualTargetSide,
        ingestAndAutoRouteCccdCanvas,
        computeDualA4LayoutMm
    });
})();
