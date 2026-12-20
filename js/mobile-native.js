/**
 * ScanRinPro v4.0.0 — iOS & Android Native / Standalone Mobile Bridge
 * [LOCKED & VERIFIED] Tier 2 Mobile OS Hardware, Filesystem, Installer & Back-Button Engine
 *
 * Bridges:
 * 1. Capacitor Native Runtime (Android .APK & iOS .IPA): Filesystem + Native Share Sheet,
 *    Haptics tactile feedback, StatusBar styling, and Android Hardware Back-Button trapping.
 * 2. iOS Standalone Home-Screen App & Apple WebClip (.mobileconfig): Web Share Level 2
 *    file export (prevents WKWebView blob: navigation trap) + direct iOS profile installer.
 * 3. Android WebAPK 1-Tap Install (beforeinstallprompt) + Direct Signed .APK Downloader.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.MobileNative = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const APK_DOWNLOAD_URL = './downloads/ScanRinPro.apk';
    const IOS_PROFILE_URL = './downloads/ScanRinPro-iOS.mobileconfig';
    const PUBLIC_APP_URL = 'https://rinpt95.github.io';

    let _deferredInstallPrompt = null;
    let _installStateCallback = null;

    function sanitizeCleanFilename(rawName, fallback = 'Tai lieu scan A4.pdf') {
        const cleaned = String(rawName || '')
            .replace(/_+/g, ' ')
            .replace(/[\\/:*?"<>|\x00-\x1F]+/g, ' ')
            .replace(/\s+/g, ' ')
            .replace(/\s+(\.[a-zA-Z0-9]{1,12})$/, '$1')
            .trim();
        return cleaned || fallback.replace(/_+/g, ' ');
    }

    function isInAppSocialWebView(uaInput) {
        const ua = String(uaInput ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '') ?? '');
        return /\b(Zalo|ZaloTheme|FBAN|FBAV|FB_IAB|Messenger|Instagram|BytedanceWebview|TikTok|Line\/)\b/i.test(ua);
    }

    function isNativeCapacitor() {
        return Boolean(
            typeof window !== 'undefined' &&
            window.Capacitor &&
            typeof window.Capacitor.isNativePlatform === 'function' &&
            window.Capacitor.isNativePlatform()
        );
    }

    function getNativePlatform() {
        if (!isNativeCapacitor()) return null;
        try {
            return window.Capacitor.getPlatform(); // 'android' | 'ios'
        } catch (_) {
            return null;
        }
    }

    function isStandaloneInstalledApp() {
        if (isNativeCapacitor()) return true;
        if (typeof window === 'undefined') return false;
        if (window.navigator && window.navigator.standalone === true) return true;
        if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
        try {
            const params = new URLSearchParams(window.location.search || '');
            if (params.get('source') === 'ios_app' || params.get('source') === 'pwa') return true;
        } catch (_) {}
        return false;
    }

    function detectHostOs(uaInput, platformInput, maxTouchPointsInput) {
        const nativePlat = getNativePlatform();
        if (nativePlat === 'ios' || nativePlat === 'android') return nativePlat;

        const ua = String(uaInput ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '') ?? '');
        const plat = String(platformInput ?? (typeof navigator !== 'undefined' ? navigator.platform : '') ?? '');
        const touches = Number(maxTouchPointsInput ?? (typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0) ?? 0);

        if (/iPhone|iPad|iPod/i.test(ua) || (plat === 'MacIntel' && touches > 1)) {
            return 'ios';
        }
        if (/Android/i.test(ua)) {
            return 'android';
        }
        return 'desktop';
    }

    function getMobilePlatformInfo() {
        const os = detectHostOs();
        return {
            os,
            isNative: isNativeCapacitor(),
            nativePlatform: getNativePlatform(),
            isStandalone: isStandaloneInstalledApp(),
            isInAppWebView: isInAppSocialWebView(),
            canOneTapPwaInstall: Boolean(_deferredInstallPrompt),
            apkDownloadUrl: APK_DOWNLOAD_URL,
            iosProfileUrl: IOS_PROFILE_URL,
            publicAppUrl: PUBLIC_APP_URL
        };
    }

    function blobToBase64Payload(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
                const res = String(reader.result || '');
                const commaIdx = res.indexOf(',');
                resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
            };
            reader.onerror = () => reject(new Error('Không thể đọc dữ liệu tệp để ghi vào bộ nhớ máy.'));
            reader.readAsDataURL(blob);
        });
    }

    /**
     * Saves or shares an exported Blob reliably across:
     * - Native Android .APK & Native iOS .IPA (Capacitor Filesystem + Share Sheet)
     * - iOS Home-Screen Standalone WebApp (Web Share API Level 2 -> Save to Files / Zalo / AirDrop)
     * - Standard Desktop & Mobile Web Browsers (<a download>)
     * Always enforces 0% '_' underscores in cleanFilename.
     */
    async function saveOrShareBlobClean(blob, cleanFilename, mimeType = 'application/octet-stream', preferShare = false) {
        const safeName = sanitizeCleanFilename(cleanFilename, 'Tai lieu scan A4.pdf');
        const effectiveMime = mimeType || blob?.type || 'application/octet-stream';

        // 1. Native Capacitor Android (.APK) or iOS (.IPA) App
        if (isNativeCapacitor() && window.Capacitor?.Plugins?.Filesystem) {
            const { Filesystem, Share } = window.Capacitor.Plugins;
            const base64Data = await blobToBase64Payload(blob);

            const cacheWrite = await Filesystem.writeFile({
                path: safeName,
                data: base64Data,
                directory: 'CACHE',
                recursive: true
            });

            // Best-effort copy into Documents/ScanRinPro on Android/iOS when permitted
            try {
                await Filesystem.writeFile({
                    path: 'ScanRinPro/' + safeName,
                    data: base64Data,
                    directory: 'DOCUMENTS',
                    recursive: true
                });
            } catch (_) {}

            const fileUri = cacheWrite?.uri || (await Filesystem.getUri({ path: safeName, directory: 'CACHE' }))?.uri;
            if (Share && fileUri) {
                try {
                    await Share.share({
                        title: safeName.replace(/\.[^.]+$/, ''),
                        text: safeName,
                        url: fileUri,
                        dialogTitle: 'Lưu vào máy hoặc Chia sẻ (' + safeName + ')'
                    });
                    return 'native_shared';
                } catch (err) {
                    if (err && /cancel|dismiss|abort/i.test(String(err.message || err))) {
                        return 'native_saved_documents';
                    }
                }
            }
            return 'native_saved_documents';
        }

        // 2. iOS Standalone Home Screen App or explicit Share request
        const os = detectHostOs();
        const useWebShare = preferShare || (os === 'ios' && isStandaloneInstalledApp());
        if (useWebShare && typeof navigator !== 'undefined' && navigator.share && navigator.canShare && typeof File !== 'undefined') {
            try {
                const fileObj = new File([blob], safeName, { type: effectiveMime });
                if (navigator.canShare({ files: [fileObj] })) {
                    await navigator.share({
                        files: [fileObj],
                        title: safeName.replace(/\.[^.]+$/, '')
                    });
                    return 'web_shared';
                }
            } catch (err) {
                if (err && err.name === 'AbortError') return 'aborted';
                // Fall through to standard anchor download if Web Share failed
            }
        }

        // 3. Standard Browser Download (<a download>)
        if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = safeName;
            link.rel = 'noopener';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(url), 15000);
            return 'browser_download';
        }

        return 'noop';
    }

    function triggerHapticFeedback(type = 'light') {
        try {
            if (isNativeCapacitor() && window.Capacitor?.Plugins?.Haptics) {
                const { Haptics } = window.Capacitor.Plugins;
                if (type === 'success' && Haptics.notification) {
                    Haptics.notification({ type: 'SUCCESS' }).catch(() => {});
                } else if (Haptics.impact) {
                    Haptics.impact({ style: type === 'medium' ? 'MEDIUM' : 'LIGHT' }).catch(() => {});
                }
                return;
            }
            if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                navigator.vibrate(type === 'success' ? [16, 28, 22] : 12);
            }
        } catch (_) {}
    }

    function syncNativeStatusBar(theme = 'light') {
        if (!isNativeCapacitor() || !window.Capacitor?.Plugins?.StatusBar) return;
        try {
            const { StatusBar } = window.Capacitor.Plugins;
            if (StatusBar.setOverlaysWebView) {
                StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
            }
            if (StatusBar.setBackgroundColor) {
                StatusBar.setBackgroundColor({ color: theme === 'dark' ? '#091220' : '#eaf0f7' }).catch(() => {});
            }
            if (StatusBar.setStyle) {
                StatusBar.setStyle({ style: theme === 'dark' ? 'DARK' : 'LIGHT' }).catch(() => {});
            }
        } catch (_) {}
    }

    function registerHardwareBackHandler(closeTopOverlayFn) {
        if (typeof window === 'undefined') return;

        // Native Capacitor Android hardware back button & edge-swipe back
        if (isNativeCapacitor() && window.Capacitor?.Plugins?.App) {
            try {
                window.Capacitor.Plugins.App.addListener('backButton', ({ canGoBack }) => {
                    const closedModal = typeof closeTopOverlayFn === 'function' ? closeTopOverlayFn() : false;
                    if (closedModal) return;
                    if (canGoBack) {
                        window.history.back();
                    } else if (window.Capacitor.Plugins.App.minimizeApp) {
                        window.Capacitor.Plugins.App.minimizeApp();
                    }
                });
            } catch (_) {}
        }
    }

    function bindInstallPromptListeners(onStateChange) {
        _installStateCallback = onStateChange || null;
        if (typeof window === 'undefined') return;

        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            _deferredInstallPrompt = e;
            if (_installStateCallback) _installStateCallback(getMobilePlatformInfo());
        });

        window.addEventListener('appinstalled', () => {
            _deferredInstallPrompt = null;
            triggerHapticFeedback('success');
            if (_installStateCallback) _installStateCallback(getMobilePlatformInfo());
        });
    }

    async function triggerOneTapPwaInstall() {
        if (!_deferredInstallPrompt) return false;
        try {
            _deferredInstallPrompt.prompt();
            const choice = await _deferredInstallPrompt.userChoice;
            if (choice && choice.outcome === 'accepted') {
                _deferredInstallPrompt = null;
            }
            if (_installStateCallback) _installStateCallback(getMobilePlatformInfo());
            return Boolean(choice && choice.outcome === 'accepted');
        } catch (_) {
            return false;
        }
    }

    function triggerAndroidApkDownload() {
        if (typeof document === 'undefined') return;
        const link = document.createElement('a');
        link.href = APK_DOWNLOAD_URL;
        link.setAttribute('download', 'ScanRinPro v4.0.apk');
        link.rel = 'noopener';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }

    function triggerIosProfileInstall() {
        if (typeof window === 'undefined') return;
        // IMPORTANT: Direct navigation without 'download' attribute triggers Apple iOS Settings Profile prompt!
        window.location.href = IOS_PROFILE_URL;
    }

    return {
        APK_DOWNLOAD_URL,
        IOS_PROFILE_URL,
        PUBLIC_APP_URL,
        sanitizeCleanFilename,
        isInAppSocialWebView,
        isNativeCapacitor,
        getNativePlatform,
        isStandaloneInstalledApp,
        detectHostOs,
        getMobilePlatformInfo,
        saveOrShareBlobClean,
        triggerHapticFeedback,
        syncNativeStatusBar,
        registerHardwareBackHandler,
        bindInstallPromptListeners,
        triggerOneTapPwaInstall,
        triggerAndroidApkDownload,
        triggerIosProfileInstall
    };
});
