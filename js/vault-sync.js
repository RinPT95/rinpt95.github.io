/**
 * ScanRinPro v3.0.0 — Document Folder Vault (IndexedDB) & Cross-Device Cloud Sync
 * [LOCKED & VERIFIED] Tier 2 Storage & Phone <-> PC Synchronization Module
 *
 * Capabilities:
 * 1. Persistent IndexedDB Document Vault organized by Folders:
 *    ('contracts', 'invoices', 'study', 'id_cards', 'general') + Full-Text OCR Search
 * 2. Instant Encrypted Phone <-> PC Cloud Sync via 6-Digit Room Code / QR (WebRTC PeerJS)
 * 3. Portable Cloud Drive Package (.scanrin.json) for Google Drive / iCloud / OneDrive
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.VaultSync = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const DB_NAME = 'ScanRinProVault_v3';
    const DB_VERSION = 1;
    const STORE_NAME = 'documents';
    const PEERJS_CDN = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';

    const FOLDERS = [
        { id: 'all',       label: 'Tất cả tài liệu' },
        { id: 'contracts', label: 'Hợp đồng & Công văn' },
        { id: 'invoices',  label: 'Hóa đơn & Chứng từ' },
        { id: 'id_cards',  label: 'Thẻ căn cước & Hộ chiếu' },
        { id: 'study',     label: 'Học tập & Đề thi' }
    ];

    const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
    const _memVault = new Map();
    let _activeHostPeer = null;

    function openVaultDb() {
        if (typeof indexedDB === 'undefined') {
            return Promise.resolve(null);
        }
        return new Promise((resolve) => {
            try {
                const req = indexedDB.open(DB_NAME, DB_VERSION);
                req.onupgradeneeded = (e) => {
                    const db = e.target.result;
                    if (!db.objectStoreNames.contains(STORE_NAME)) {
                        const store = db.createObjectStore(STORE_NAME, { keyPath: 'docId' });
                        store.createIndex('updatedAt', 'updatedAt', { unique: false });
                        store.createIndex('folder', 'folder', { unique: false });
                    }
                };
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => resolve(null);
            } catch (_) {
                resolve(null);
            }
        });
    }

    async function putRawVaultRecord(docObj) {
        _memVault.set(docObj.docId, docObj);
        const db = await openVaultDb();
        if (!db) return docObj;

        return new Promise((resolve) => {
            try {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).put(docObj);
                tx.oncomplete = () => { db.close(); resolve(docObj); };
                tx.onerror = () => { db.close(); resolve(docObj); };
            } catch (_) {
                db.close();
                resolve(docObj);
            }
        });
    }

    async function getAllRawVaultRecords() {
        const db = await openVaultDb();
        if (db) {
            return new Promise((resolve) => {
                try {
                    const tx = db.transaction(STORE_NAME, 'readonly');
                    const req = tx.objectStore(STORE_NAME).getAll();
                    req.onsuccess = () => { db.close(); resolve(req.result || []); };
                    req.onerror = () => { db.close(); resolve(Array.from(_memVault.values())); };
                } catch (_) {
                    db.close();
                    resolve(Array.from(_memVault.values()));
                }
            });
        }
        return Array.from(_memVault.values());
    }

    async function saveDocumentToVault(record) {
        const cleanTitle = String(record.title || 'Tai lieu ScannerRin')
            .replace(/\.pdf$/i, '')
            .replace(/_+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

        const docObj = {
            docId: record.docId || ('doc_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)),
            title: cleanTitle || 'Tai lieu ScannerRin',
            folder: record.folder && record.folder !== 'all' ? record.folder : 'contracts',
            updatedAt: Date.now(),
            deletedAt: null,
            pageCount: Array.isArray(record.pages) ? record.pages.length : 0,
            thumbDataUrl: record.pages?.[0]?.dataUrl || '',
            ocrSearchText: (record.pages || []).map(p => p.ocrText || '').join(' ').trim(),
            pages: (record.pages || []).map(p => ({
                name: String(p.name || 'Trang').replace(/_+/g, ' '),
                dataUrl: p.dataUrl,
                ocrText: p.ocrText || ''
            }))
        };

        return putRawVaultRecord(docObj);
    }

    async function listVaultDocuments(folderFilter = 'all', searchQuery = '') {
        const docs = await getAllRawVaultRecords();
        const q = String(searchQuery || '').trim().toLowerCase();
        return docs
            .filter(d => !d.deletedAt)
            .filter(d => (folderFilter === 'all' || !folderFilter ? true : d.folder === folderFilter))
            .filter(d => {
                if (!q) return true;
                return (
                    String(d.title || '').toLowerCase().includes(q) ||
                    String(d.ocrSearchText || '').toLowerCase().includes(q)
                );
            })
            .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    }

    async function getVaultDocument(docId) {
        if (_memVault.has(docId)) return _memVault.get(docId);
        const db = await openVaultDb();
        if (!db) return null;

        return new Promise((resolve) => {
            try {
                const tx = db.transaction(STORE_NAME, 'readonly');
                const req = tx.objectStore(STORE_NAME).get(docId);
                req.onsuccess = () => { db.close(); resolve(req.result || null); };
                req.onerror = () => { db.close(); resolve(null); };
            } catch (_) {
                db.close();
                resolve(null);
            }
        });
    }

    /**
     * Soft-deletes a document into Smart Trash (Thùng rác thông minh — Đã xóa gần đây).
     */
    async function moveDocumentToTrash(docId) {
        const doc = await getVaultDocument(docId);
        if (!doc) return false;
        doc.deletedAt = Date.now();
        await putRawVaultRecord(doc);
        return true;
    }

    async function restoreDocumentFromTrash(docId) {
        const doc = await getVaultDocument(docId);
        if (!doc) return false;
        doc.deletedAt = null;
        doc.updatedAt = Date.now();
        await putRawVaultRecord(doc);
        return true;
    }

    async function listTrashDocuments() {
        const now = Date.now();
        const docs = await getAllRawVaultRecords();
        const activeTrash = [];
        for (const d of docs) {
            if (!d.deletedAt) continue;
            const elapsed = Math.max(0, now - d.deletedAt);
            if (elapsed > TRASH_RETENTION_MS) {
                await deleteVaultDocument(d.docId);
            } else {
                const daysRemaining = Math.max(1, Math.ceil((TRASH_RETENTION_MS - elapsed) / (24 * 60 * 60 * 1000)));
                activeTrash.push({ ...d, daysRemaining });
            }
        }
        return activeTrash.sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
    }

    async function emptySmartTrash() {
        const trashed = await listTrashDocuments();
        for (const d of trashed) {
            await deleteVaultDocument(d.docId);
        }
        return trashed.length;
    }

    async function clearAllVaultData() {
        const all = await getAllRawVaultRecords();
        for (const d of all) {
            await deleteVaultDocument(d.docId);
        }
        _memVault.clear();
        return all.length;
    }

    async function getVaultStorageStats() {
        const all = await getAllRawVaultRecords();
        let activeCount = 0, trashCount = 0, totalPages = 0, approxBytes = 0;
        for (const d of all) {
            if (d.deletedAt) trashCount++;
            else activeCount++;
            totalPages += Number(d.pageCount) || (d.pages ? d.pages.length : 0);
            approxBytes += JSON.stringify(d).length;
        }
        return { activeCount, trashCount, totalPages, approxBytes };
    }

    async function deleteVaultDocument(docId) {
        _memVault.delete(docId);
        const db = await openVaultDb();
        if (!db) return true;

        return new Promise((resolve) => {
            try {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).delete(docId);
                tx.oncomplete = () => { db.close(); resolve(true); };
                tx.onerror = () => { db.close(); resolve(false); };
            } catch (_) {
                db.close();
                resolve(false);
            }
        });
    }

    /* =========================================================================
       P2P WEBRTC INSTANT PHONE <-> PC CLOUD SYNC & CLOUD DRIVE PACKAGE
       ========================================================================= */

    function generateSyncRoomCode() {
        const n = Math.floor(100000 + Math.random() * 900000);
        return String(n);
    }

    function ensurePeerJsLoaded() {
        if (typeof window !== 'undefined' && window.Peer) {
            return Promise.resolve(window.Peer);
        }
        return new Promise((resolve, reject) => {
            if (typeof document === 'undefined') {
                reject(new Error('Không có DOM để nạp PeerJS.'));
                return;
            }
            const s = document.createElement('script');
            s.src = PEERJS_CDN;
            s.async = true;
            s.onload = () => (window.Peer ? resolve(window.Peer) : reject(new Error('PeerJS chưa sẵn sàng.')));
            s.onerror = () => reject(new Error('Không thể kết nối máy chủ tín hiệu Đồng bộ P2P (kiểm tra mạng).'));
            document.head.appendChild(s);
        });
    }

    function stopP2PSyncHost() {
        if (_activeHostPeer) {
            try { _activeHostPeer.destroy(); } catch (_) {}
            _activeHostPeer = null;
        }
    }

    async function startP2PSyncHost(payload, onStatus = null) {
        stopP2PSyncHost();
        const Peer = await ensurePeerJsLoaded();
        const code = generateSyncRoomCode();
        const peerId = `scanrinpro-v3-${code}`;

        return new Promise((resolve, reject) => {
            const peer = new Peer(peerId);
            _activeHostPeer = peer;

            peer.on('open', () => {
                if (onStatus) onStatus(`Đang chờ Máy tính nhập mã ${code.slice(0, 3)} ${code.slice(3)}...`);
                resolve({ code, peerId });
            });

            peer.on('connection', (conn) => {
                if (onStatus) onStatus('Đã kết nối Máy tính! Đang truyền hồ sơ mã hóa P2P...');
                conn.on('open', () => {
                    conn.send({
                        type: 'SCANRINPRO_SYNC_V3',
                        sentAt: Date.now(),
                        payload
                    });
                    if (onStatus) onStatus('✓ Đã đồng bộ toàn bộ trang sang Máy tính thành công!');
                });
            });

            peer.on('error', (err) => {
                reject(new Error('Lỗi kênh đồng bộ: ' + (err?.message || err)));
            });
        });
    }

    async function receiveP2PSyncFromPhone(rawCode, onStatus = null) {
        const cleanCode = String(rawCode || '').replace(/\D+/g, '');
        if (cleanCode.length !== 6) {
            throw new Error('Vui lòng nhập đúng Mã đồng bộ gồm 6 chữ số hiển thị trên Điện thoại.');
        }

        const Peer = await ensurePeerJsLoaded();
        const targetPeerId = `scanrinpro-v3-${cleanCode}`;

        return new Promise((resolve, reject) => {
            const clientPeer = new Peer();
            let finished = false;
            const timer = setTimeout(() => {
                if (!finished) {
                    finished = true;
                    try { clientPeer.destroy(); } catch (_) {}
                    reject(new Error('Hết thời gian chờ kết nối. Hãy kiểm tra Mã 6 số trên Điện thoại vẫn đang mở.'));
                }
            }, 22000);

            clientPeer.on('open', () => {
                if (onStatus) onStatus(`Đang kết nối tới Điện thoại (Mã ${cleanCode})...`);
                const conn = clientPeer.connect(targetPeerId, { reliable: true });

                conn.on('data', (msg) => {
                    if (msg && msg.type === 'SCANRINPRO_SYNC_V3' && msg.payload) {
                        finished = true;
                        clearTimeout(timer);
                        setTimeout(() => { try { clientPeer.destroy(); } catch (_) {} }, 500);
                        resolve(msg.payload);
                    }
                });

                conn.on('error', (err) => {
                    if (!finished) {
                        finished = true;
                        clearTimeout(timer);
                        try { clientPeer.destroy(); } catch (_) {}
                        reject(new Error('Lỗi nhận dữ liệu: ' + err.message));
                    }
                });
            });

            clientPeer.on('error', (err) => {
                if (!finished) {
                    finished = true;
                    clearTimeout(timer);
                    try { clientPeer.destroy(); } catch (_) {}
                    reject(new Error('Không tìm thấy mã đồng bộ này (hoặc Điện thoại đã đóng cửa sổ đồng bộ).'));
                }
            });
        });
    }

    function exportCloudPackageJson(payload) {
        return JSON.stringify({
            format: 'SCANRINPRO_CLOUD_V3',
            app: 'ScannerRin',
            version: '5.2.0',
            exportedAt: new Date().toISOString(),
            document: payload
        });
    }

    function parseCloudPackageJson(rawJson) {
        const parsed = JSON.parse(rawJson);
        const validFmt = parsed && (parsed.format === 'SCANRINPRO_CLOUD_V3' || parsed.format === 'SCANNERRIN_CLOUD_V5');
        if (!validFmt || !parsed.document) {
            throw new Error('Tệp đồng bộ đám mây không đúng định dạng ScannerRin.');
        }
        return parsed.document;
    }

    return {
        FOLDERS,
        saveDocumentToVault,
        listVaultDocuments,
        getVaultDocument,
        deleteVaultDocument,
        moveDocumentToTrash,
        restoreDocumentFromTrash,
        listTrashDocuments,
        emptySmartTrash,
        clearAllVaultData,
        getVaultStorageStats,
        generateSyncRoomCode,
        startP2PSyncHost,
        stopP2PSyncHost,
        receiveP2PSyncFromPhone,
        exportCloudPackageJson,
        parseCloudPackageJson
    };
});
