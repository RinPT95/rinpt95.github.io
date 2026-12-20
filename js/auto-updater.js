/**
 * ScanRinPro v4.0.0 — In-App GitHub Auto-Update Engine (iOS, Android .APK & Web/PC)
 * [LOCKED & VERIFIED] Tier 2 Dual-Channel Software Update & Safe Cache-Purge Module
 *
 * Architecture:
 * 1. Primary Channel (0 Rate-Limit): https://rinpt95.github.io/version.json?t=...
 * 2. Fallback Channel (Direct GitHub Releases REST API):
 *    https://api.github.com/repos/RinPT95/ScanRinPro/releases/latest
 * 3. Safe Update Execution:
 *    - Web / iOS Standalone App / PWA: Purges stale CacheStorage & activates new Service Worker
 *      while preserving 100% of IndexedDB Document Vault ('ScanRinProVault_v3') & user settings.
 *    - Android Native .APK: Supports both Instant Live OTA Sync (2s) and Signed .APK In-Place Upgrade
 *      (same package 'com.rinpham.scanrinpro' -> overwrites cleanly with 0 duplicate app icons).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.AutoUpdater = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const GITHUB_VERSION_JSON_URL = 'https://rinpt95.github.io/version.json';
    const GITHUB_RELEASES_API_URL = 'https://api.github.com/repos/RinPT95/ScanRinPro/releases/latest';
    const DEFAULT_WEB_URL = 'https://rinpt95.github.io/';
    const DEFAULT_APK_URL = 'https://rinpt95.github.io/downloads/ScanRinPro.apk';
    const DEFAULT_IOS_PROFILE_URL = 'https://rinpt95.github.io/downloads/ScanRinPro-iOS.mobileconfig';

    let _lastCheckResult = null;

    function parseSemver(verInput) {
        const cleaned = String(verInput || '0.0.0')
            .trim()
            .replace(/^v/i, '')
            .split(/[-+]/)[0];
        const parts = cleaned.split('.').map((n) => {
            const parsed = parseInt(n, 10);
            return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
        });
        const major = parts[0] || 0;
        const minor = parts[1] || 0;
        const patch = parts[2] || 0;
        return {
            major,
            minor,
            patch,
            clean: `${major}.${minor}.${patch}`,
            versionCode: major * 100 + minor * 10 + patch
        };
    }

    function compareSemver(verA, verB) {
        const a = parseSemver(verA);
        const b = parseSemver(verB);
        if (a.major !== b.major) return a.major > b.major ? 1 : -1;
        if (a.minor !== b.minor) return a.minor > b.minor ? 1 : -1;
        if (a.patch !== b.patch) return a.patch > b.patch ? 1 : -1;
        return 0;
    }

    function normalizeManifestObject(raw) {
        if (!raw || typeof raw !== 'object') return null;
        const sem = parseSemver(raw.version || '0.0.0');
        if (sem.major === 0 && sem.minor === 0 && sem.patch === 0) return null;

        const changelog = Array.isArray(raw.changelog)
            ? raw.changelog.map((s) => String(s || '').trim()).filter(Boolean)
            : [];

        return {
            version: sem.clean,
            versionCode: Number(raw.versionCode) || sem.versionCode,
            releasedAt: String(raw.releasedAt || '').slice(0, 10) || new Date().toISOString().slice(0, 10),
            webUrl: String(raw.webUrl || DEFAULT_WEB_URL),
            apkUrl: String(raw.apkUrl || DEFAULT_APK_URL),
            iosProfileUrl: String(raw.iosProfileUrl || DEFAULT_IOS_PROFILE_URL),
            releasePageUrl: String(raw.releasePageUrl || `https://github.com/RinPT95/ScanRinPro/releases/tag/v${sem.clean}`),
            changelog: changelog.length ? changelog : [`Bản phát hành ScanRinPro v${sem.clean} trên GitHub`],
            source: raw.source || 'github_pages_manifest'
        };
    }

    function parseGithubReleaseApiPayload(rel) {
        if (!rel || typeof rel !== 'object') return null;
        const tag = String(rel.tag_name || rel.name || '').trim();
        const sem = parseSemver(tag);
        if (sem.major === 0 && sem.minor === 0 && sem.patch === 0) return null;

        const bodyLines = String(rel.body || '').split(/\r?\n/);
        const bullets = [];
        let sectionCount = 0;
        for (const rawLine of bodyLines) {
            const ln = rawLine.trim();
            if (/^##\s+/.test(ln)) {
                sectionCount++;
                if (sectionCount > 1 && bullets.length > 0) break;
                continue;
            }
            if (/^[-*]\s+/.test(ln)) {
                const text = ln
                    .replace(/^[-*]\s+/, '')
                    .replace(/\*\*([^*]+)\*\*/g, '$1')
                    .replace(/`([^`]+)`/g, '$1')
                    .trim();
                if (text) bullets.push(text);
            }
        }

        let apkAssetUrl = DEFAULT_APK_URL;
        if (Array.isArray(rel.assets)) {
            const apkAsset = rel.assets.find((a) => a && /\.apk$/i.test(String(a.name || '')));
            if (apkAsset && apkAsset.browser_download_url) {
                apkAssetUrl = apkAsset.browser_download_url;
            }
        }

        return normalizeManifestObject({
            version: sem.clean,
            versionCode: sem.versionCode,
            releasedAt: String(rel.published_at || rel.created_at || '').slice(0, 10),
            webUrl: DEFAULT_WEB_URL,
            apkUrl: apkAssetUrl,
            iosProfileUrl: DEFAULT_IOS_PROFILE_URL,
            releasePageUrl: String(rel.html_url || `https://github.com/RinPT95/ScanRinPro/releases/tag/v${sem.clean}`),
            changelog: bullets,
            source: 'github_releases_api'
        });
    }

    async function fetchJsonWithTimeout(url, headers = {}, timeoutMs = 6500) {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
        try {
            const resp = await fetch(url, {
                method: 'GET',
                cache: 'no-store',
                headers,
                signal: ctrl ? ctrl.signal : undefined
            });
            if (!resp.ok) return null;
            return await resp.json();
        } catch (_) {
            return null;
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    /**
     * Checks GitHub for a newer release of ScanRinPro.
     * options:
     *  - includeGithubApi: boolean (check GitHub Releases API in addition to version.json)
     *  - mockRemoteManifest: optional object for deterministic self-test / UI simulation
     */
    async function checkForGithubUpdate(currentVersion, options = {}) {
        const curSem = parseSemver(currentVersion || '4.0.0');

        if (options.mockRemoteManifest) {
            const mocked = normalizeManifestObject(options.mockRemoteManifest);
            const hasUpdate = mocked ? compareSemver(mocked.version, curSem.clean) > 0 : false;
            _lastCheckResult = {
                ok: Boolean(mocked),
                offline: false,
                hasUpdate,
                currentVersion: curSem.clean,
                latestVersion: mocked ? mocked.version : curSem.clean,
                remote: mocked,
                checkedAt: Date.now()
            };
            return _lastCheckResult;
        }

        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            return {
                ok: false,
                offline: true,
                hasUpdate: false,
                currentVersion: curSem.clean,
                latestVersion: curSem.clean,
                remote: null,
                error: 'Thiết bị đang ngoại tuyến (Offline). Hãy bật Wi-Fi hoặc 4G để kiểm tra cập nhật trên GitHub.'
            };
        }

        const candidates = [];
        const bust = Date.now();
        const primaryUrl = options.manifestUrl || `${GITHUB_VERSION_JSON_URL}?t=${bust}`;

        // 1. Primary Zero-Rate-Limit GitHub Pages Manifest
        const manifestJson = await fetchJsonWithTimeout(primaryUrl);
        const normPrimary = normalizeManifestObject(manifestJson);
        if (normPrimary) candidates.push(normPrimary);

        // 2. GitHub Releases API (always checked on manual user check or if primary manifest unavailable)
        if (options.includeGithubApi || !normPrimary) {
            const relJson = await fetchJsonWithTimeout(GITHUB_RELEASES_API_URL, {
                Accept: 'application/vnd.github+json'
            });
            const normRel = parseGithubReleaseApiPayload(relJson);
            if (normRel) candidates.push(normRel);
        }

        // 3. Local ./version.json fallback when running on local LAN HTTP server
        if (!candidates.length && typeof window !== 'undefined' && window.location && window.location.protocol !== 'file:') {
            const localJson = await fetchJsonWithTimeout(`./version.json?t=${bust}`, {}, 3000);
            const normLocal = normalizeManifestObject(localJson);
            if (normLocal) candidates.push(normLocal);
        }

        if (!candidates.length) {
            return {
                ok: false,
                offline: true,
                hasUpdate: false,
                currentVersion: curSem.clean,
                latestVersion: curSem.clean,
                remote: null,
                error: 'Không kết nối được máy chủ GitHub lúc này. Vui lòng kiểm tra mạng Internet.'
            };
        }

        // Pick candidate with highest semantic version
        candidates.sort((a, b) => compareSemver(b.version, a.version));
        const best = candidates[0];
        const cmp = compareSemver(best.version, curSem.clean);
        const hasUpdate = cmp > 0;

        _lastCheckResult = {
            ok: true,
            offline: false,
            hasUpdate,
            currentVersion: curSem.clean,
            latestVersion: hasUpdate ? best.version : curSem.clean,
            remote: best,
            checkedAt: Date.now()
        };
        return _lastCheckResult;
    }

    function getLastUpdateCheck() {
        return _lastCheckResult;
    }

    /**
     * Purges stale Service Worker caches (preserving 100% of IndexedDB Vault documents & user settings)
     * and reloads into the newest version cleanly across iOS Standalone, Android WebAPK, and PC.
     */
    async function applyInAppWebOrOtaUpdate(targetInfo = null) {
        if (typeof window === 'undefined') return;
        const targetVer = targetInfo?.version || _lastCheckResult?.latestVersion || String(Date.now());

        // 1. Activate waiting Service Worker & clear stale CacheStorage entries (NEVER touches IndexedDB!)
        try {
            if ('serviceWorker' in navigator) {
                const regs = await navigator.serviceWorker.getRegistrations();
                for (const reg of regs) {
                    try {
                        await reg.update();
                        if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
                        if (reg.active) reg.active.postMessage({ type: 'PURGE_OLD_CACHES' });
                    } catch (_) {}
                }
            }
            if ('caches' in window) {
                const keys = await caches.keys();
                await Promise.all(
                    keys
                        .filter((k) => k.startsWith('scanrinpro-'))
                        .map((k) => caches.delete(k))
                );
            }
        } catch (_) {}

        // 2. If running inside Native Android .APK and user triggers Instant Live OTA Sync, open newest hosted build
        const isNativeCap = Boolean(
            window.MobileNative &&
            typeof window.MobileNative.isNativeCapacitor === 'function' &&
            window.MobileNative.isNativeCapacitor()
        );
        if (isNativeCap) {
            const remoteWeb = (targetInfo?.webUrl || DEFAULT_WEB_URL).replace(/\/+$/, '/');
            window.location.replace(`${remoteWeb}?source=pwa&updated=${encodeURIComponent(targetVer)}`);
            return;
        }

        // 3. Preserve ?source=ios_app or ?source=pwa so iPhone/iPad Standalone WebClip remains 100% fullscreen!
        try {
            const url = new URL(window.location.href);
            url.searchParams.delete('download');
            url.searchParams.set('updated', targetVer);
            window.location.replace(url.toString());
        } catch (_) {
            window.location.reload();
        }
    }

    function triggerApkInPlaceUpgrade(targetInfo = null) {
        if (typeof window === 'undefined') return;
        const apkUrl = targetInfo?.apkUrl || _lastCheckResult?.remote?.apkUrl || DEFAULT_APK_URL;
        const isNativeCap = Boolean(
            window.MobileNative &&
            typeof window.MobileNative.isNativeCapacitor === 'function' &&
            window.MobileNative.isNativeCapacitor()
        );
        if (isNativeCap) {
            // Opening external HTTPS .apk URL hands off to Android System Downloader & Package Installer for clean in-place upgrade
            window.open(apkUrl, '_system');
            return;
        }
        const a = document.createElement('a');
        a.href = apkUrl;
        a.setAttribute('download', `ScanRinPro v${targetInfo?.version || 'latest'}.apk`);
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }

    return {
        GITHUB_VERSION_JSON_URL,
        GITHUB_RELEASES_API_URL,
        parseSemver,
        compareSemver,
        normalizeManifestObject,
        parseGithubReleaseApiPayload,
        checkForGithubUpdate,
        getLastUpdateCheck,
        applyInAppWebOrOtaUpdate,
        triggerApkInPlaceUpgrade
    };
});
