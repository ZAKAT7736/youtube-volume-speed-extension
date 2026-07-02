// Custom YouTube Volume Control (With Speed Control)

let audioCtx;
let globalGainNode;
const createdSources = new WeakMap();
// Start muted to prevent blast!
let currentVolume = 0;
let isVolLoaded = false;
let currentSpeed = 1.0; // Default speed
let isExtensionEnabled = true;
let isAutoReloadEnabled = true; // Default ON
let isAntiShortsEnabled = true; // Default ON

// UI State
let isSpeedMode = false; // false = Volume, true = Speed
let currentQuality = 'auto'; // Default

function updateAntiShortsClass() {
    if (isAntiShortsEnabled) {
        document.documentElement.classList.add('yt-anti-shorts-enabled');
        injectShortsBlockerCSS();
        startShortsObserver();
    } else {
        document.documentElement.classList.remove('yt-anti-shorts-enabled');
        removeShortsBlockerCSS();
        if (_shortsObserver) { _shortsObserver.disconnect(); _shortsObserver = null; }
    }
    runShortsHideSweep();
}

// --- Inject a <style> tag for ultra-fast CSS blocking ---
const SHORTS_STYLE_ID = 'yt-anti-shorts-style';
function injectShortsBlockerCSS() {
    if (document.getElementById(SHORTS_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = SHORTS_STYLE_ID;
    style.textContent = `
        /* === SIDEBAR: hide Shorts navigation link === */
        ytd-guide-entry-renderer:has(a[href="/shorts"]),
        ytd-guide-entry-renderer:has(a[href^="/shorts"]),
        ytd-mini-guide-entry-renderer:has(a[href="/shorts"]),
        ytd-mini-guide-entry-renderer:has(a[href^="/shorts"]) { display: none !important; }

        /* === HOME PAGE: Shorts shelf section === */
        ytd-rich-shelf-renderer[is-shorts],
        ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts]),
        ytd-rich-section-renderer:has(ytd-reel-shelf-renderer),
        ytd-reel-shelf-renderer,
        ytd-reel-video-renderer,
        ytd-shorts { display: none !important; }

        /* === HOME PAGE: individual portrait Shorts cards === */
        ytd-rich-item-renderer:has(a.reel-item-endpoint),
        ytd-rich-item-renderer:has(.shortsLockupViewModelHostEndpoint),
        ytd-rich-item-renderer:has(ytm-shorts-lockup-view-model),
        ytd-rich-item-renderer:has(ytm-shorts-lockup-view-model-v2),
        ytd-rich-item-renderer:has(a[href*="/shorts/"]) { display: none !important; }



        /* === SEARCH RESULTS: Shorts grid rows === */
        grid-shelf-view-model { display: none !important; }

        /* === SHELVES containing Shorts === */
        ytd-shelf-renderer:has(a[href*="/shorts/"]),
        ytd-rich-shelf-renderer:has(a[href*="/shorts/"]),
        ytd-rich-shelf-renderer:has(a.reel-item-endpoint),
        ytd-rich-shelf-renderer:has(ytm-shorts-lockup-view-model) { display: none !important; }

        /* NOTE: We intentionally do NOT hide ytd-item-section-renderer
           because that breaks YouTube's infinite scroll pagination.
           We hide the Shorts content inside sections instead. */
    `;

    (document.head || document.documentElement).appendChild(style);
}


function removeShortsBlockerCSS() {
    const el = document.getElementById(SHORTS_STYLE_ID);
    if (el) el.remove();
}

// --- JS sweep for cases CSS misses (lazy attributes set post-insert) ---
function isShortsByTag(el) {
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toLowerCase();
    return tag === 'ytd-reel-shelf-renderer' ||
           tag === 'ytd-reel-video-renderer' ||
           tag === 'ytm-shorts-lockup-view-model' ||
           tag === 'ytm-shorts-lockup-view-model-v2' ||
           tag === 'ytd-shorts';
}

function isShortsByContent(el) {
    if (!el || !el.querySelector) return false;
    // is-shorts attribute
    if (el.hasAttribute && el.hasAttribute('is-shorts')) return true;
    // Shorts-specific child elements (but NOT if it also contains normal video-renderers)
    const hasNormalVideos = el.querySelector('ytd-video-renderer, ytd-rich-item-renderer:not(:has(a[href*="/shorts/"]))') !== null;
    if (!hasNormalVideos) {
        if (el.querySelector('a.reel-item-endpoint, .shortsLockupViewModelHostEndpoint, ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, grid-shelf-view-model, a[href*="/shorts/"]')) return true;
    }
    // Title check (exact match only for shelf/section headers, not video titles)
    const titleEl = el.querySelector(':scope > #title, :scope > #title-text, :scope > #header #title, :scope > #header #title-text');
    if (titleEl) {
        const t = titleEl.textContent.trim().toLowerCase();
        if (t === 'shorts' || t === 'шортс') return true;
    }
    return false;
}

function rewriteLinksInElement(container) {
    if (!isAntiShortsEnabled || !container || !container.querySelectorAll) return;
    container.querySelectorAll('a[href*="/shorts/"]').forEach(a => {
        const href = a.getAttribute('href');
        if (href && href.includes('/shorts/')) {
            const parts = href.split('/shorts/');
            const videoId = parts[1]?.split('?')[0]?.split('&')[0];
            if (videoId) {
                a.setAttribute('href', `/watch?v=${videoId}`);
            }
        }
    });
}

function rewriteShortsLinksGlobal() {
    if (!isAntiShortsEnabled) return;
    document.querySelectorAll('a[href*="/shorts/"]').forEach(a => {
        const href = a.getAttribute('href');
        if (href && href.includes('/shorts/')) {
            const parts = href.split('/shorts/');
            const videoId = parts[1]?.split('?')[0]?.split('&')[0];
            if (videoId) {
                a.setAttribute('href', `/watch?v=${videoId}`);
            }
        }
    });
}

function sweepEl(el) {
    if (!el || !el.tagName || !isAntiShortsEnabled) return;
    const tag = el.tagName.toLowerCase();

    // Unconditional: tags that are always Shorts
    if (isShortsByTag(el)) {
        el.style.setProperty('display', 'none', 'important');
        // Only bubble up to ytd-rich-section-renderer (home page), NOT ytd-item-section-renderer (search)
        const richSection = el.closest('ytd-rich-section-renderer');
        if (richSection) richSection.style.setProperty('display', 'none', 'important');
        return;
    }

    // Shelf check
    if (tag === 'ytd-rich-shelf-renderer' || tag === 'ytd-shelf-renderer') {
        if (isShortsByContent(el)) {
            el.style.setProperty('display', 'none', 'important');
            // Bubble to rich-section (home page shelf) but NOT item-section (breaks scroll)
            const richSection = el.closest('ytd-rich-section-renderer');
            if (richSection) richSection.style.setProperty('display', 'none', 'important');
        }
        return;
    }

    // Individual video cards (search results, home grid)
    if (tag === 'ytd-rich-item-renderer') {
        if (isShortsByContent(el)) {
            el.style.setProperty('display', 'none', 'important');
        }
        return;
    }

    if (tag === 'ytd-video-renderer' || tag === 'ytd-grid-video-renderer') {
        // Rewrite link instead of hiding to prevent infinite scroll from breaking
        rewriteLinksInElement(el);
        return;
    }

    // grid-shelf-view-model: Shorts rows in search results — hide directly, NOT parent section
    if (tag === 'grid-shelf-view-model') {
        el.style.setProperty('display', 'none', 'important');
        return;
    }

    // Sidebar Shorts link
    if (tag === 'ytd-guide-entry-renderer' || tag === 'ytd-mini-guide-entry-renderer') {
        if (el.querySelector('a[href="/shorts"], a[href^="/shorts"]')) {
            el.style.setProperty('display', 'none', 'important');
        }
        return;
    }

    // NEVER hide ytd-item-section-renderer — it breaks YouTube infinite scroll
}

// Debounced sweep — avoids hammering DOM on every mutation burst
let _sweepTimer = null;
function runShortsHideSweep(immediate) {
    if (!isAntiShortsEnabled) return;
    if (immediate) {
        _doSweep();
    } else {
        clearTimeout(_sweepTimer);
        _sweepTimer = setTimeout(_doSweep, 80);
    }
}

function _doSweep() {
    if (!isAntiShortsEnabled) return;
    rewriteShortsLinksGlobal();
    // NOTE: ytd-item-section-renderer intentionally excluded to preserve infinite scroll
    const selector = [
        'ytd-guide-entry-renderer', 'ytd-mini-guide-entry-renderer',
        'ytd-reel-shelf-renderer', 'ytd-rich-shelf-renderer', 'ytd-shelf-renderer',
        'ytd-rich-section-renderer',
        'ytd-rich-item-renderer', 'ytd-video-renderer', 'ytd-grid-video-renderer',
        'ytd-reel-video-renderer', 'ytd-shorts',
        'grid-shelf-view-model'
    ].join(',');
    document.querySelectorAll(selector).forEach(sweepEl);
}

// --- MutationObserver (catches lazy attribute updates like is-shorts) ---
let _shortsObserver = null;
function startShortsObserver() {
    if (_shortsObserver) _shortsObserver.disconnect();
    _shortsObserver = new MutationObserver(mutations => {
        for (const m of mutations) {
            // Attribute change (e.g. is-shorts being set on ytd-rich-shelf-renderer)
            if (m.type === 'attributes' && m.target) {
                sweepEl(m.target);
                const parent = m.target.closest('ytd-item-section-renderer, ytd-rich-section-renderer');
                if (parent) sweepEl(parent);
            }
            // New nodes added
            if (m.type === 'childList') {
                rewriteShortsLinksGlobal();
                for (const node of m.addedNodes) {
                    if (node.nodeType !== 1) continue;
                    sweepEl(node);
                    if (node.querySelectorAll) {
                        node.querySelectorAll(
                            'ytd-guide-entry-renderer, ytd-mini-guide-entry-renderer, ytd-reel-shelf-renderer, ytd-rich-shelf-renderer, ytd-shelf-renderer, ytd-item-section-renderer, ytd-rich-item-renderer, ytd-video-renderer, ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2'
                        ).forEach(sweepEl);
                    }
                }
            }
        }
    });
    // Only watch 'is-shorts' attribute — href/class fire thousands of times per second
    _shortsObserver.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['is-shorts']
    });
}

function checkShortsRedirect() {
    if (isAntiShortsEnabled && window.location.pathname.startsWith('/shorts/')) {
        const videoId = window.location.pathname.split('/')[2];
        if (videoId) {
            window.location.replace(`https://www.youtube.com/watch?v=${videoId}`);
        }
    }
}

// === SEARCH FILTER: Block Shorts at API level via URL parameter ===
// YouTube's "Видео" filter = sp=EgIQAQ%3D%3D
// We intercept navigation BEFORE YouTube loads results, so Shorts never reach the DOM.
const YT_VIDEO_FILTER_SP = 'EgIQAQ%3D%3D';

function addVideoFilterToUrl(url) {
    if (!url || !url.includes('/results')) return url;
    try {
        // Work with relative URLs too
        const base = url.startsWith('http') ? url : 'https://www.youtube.com' + url;
        const u = new URL(base);
        // Don't override if user already chose a filter
        if (u.searchParams.has('sp')) return url;
        u.searchParams.set('sp', YT_VIDEO_FILTER_SP);
        // Return same format as input (relative or absolute)
        return url.startsWith('http') ? u.toString() : u.pathname + u.search;
    } catch (e) {
        return url;
    }
}

// Override pushState — fires when YouTube SPA navigates to search results
const _origPushState = history.pushState.bind(history);
history.pushState = function(state, title, url) {
    if (isAntiShortsEnabled && url) {
        url = addVideoFilterToUrl(url);
    }
    return _origPushState(state, title, url);
};

// Override replaceState — fires on some YouTube navigation types
const _origReplaceState = history.replaceState.bind(history);
history.replaceState = function(state, title, url) {
    if (isAntiShortsEnabled && url) {
        url = addVideoFilterToUrl(url);
    }
    return _origReplaceState(state, title, url);
};

// Fallback: if user lands directly on /results without sp param (e.g. from external link / initial load)
// Instead of reloading the page, we click the "Видео" chip to filter without F5 effect.
function ensureVideoFilterOnCurrentPage() {
    if (!isAntiShortsEnabled) return;
    if (!window.location.pathname.startsWith('/results')) return;
    if (window.location.search.includes('sp=')) return;

    const tryClick = () => {
        const chips = document.querySelectorAll(
            'ytd-feed-filter-chip-bar-renderer yt-chip-cloud-chip-renderer, ' +
            'ytd-search-header-renderer yt-chip-cloud-chip-renderer, ' +
            '#filter-menu yt-chip-cloud-chip-renderer'
        );

        for (const chip of chips) {
            const text = chip.textContent.trim().toLowerCase();
            if (text === 'видео' || text === 'video' || text === 'videos') {
                const isSelected = chip.hasAttribute('selected') ||
                                   chip.getAttribute('aria-selected') === 'true' ||
                                   chip.classList.contains('selected');
                if (!isSelected) {
                    chip.click();
                }
                return true;
            }
        }
        return false;
    };

    if (!tryClick()) {
        setTimeout(tryClick, 400);
        setTimeout(tryClick, 1000);
        setTimeout(tryClick, 2000);
    }
}

// Hook navigation events
window.addEventListener('yt-navigate-finish', () => {
    checkShortsRedirect();
    if (isAntiShortsEnabled) {
        runShortsHideSweep(true);
        // Safety fallback: if somehow we're on /results without sp=, trigger chip-click filter
        setTimeout(() => ensureVideoFilterOnCurrentPage(), 200);
    }
});




// Helper to send quality to injected script
function postQuality(q) {
    if (q) {
        window.postMessage({ type: 'YT_EXT_QUALITY_UPDATE', quality: q }, '*');
    }
}

// 1. Initialize
// Start Aggressive Monitoring Loop
startPersistentGuard();


// Async Load Settings
chrome.storage.local.get(['ytVolume', 'ytSpeed', 'ytVolumeEnabled', 'ytQuality', 'ytQualityEnabled', 'ytAutoReload', 'ytAntiShorts'], (result) => {

    // Anti-Shorts Initial Load (Default true)
    isAntiShortsEnabled = (result.ytAntiShorts !== false);
    updateAntiShortsClass();
    checkShortsRedirect();
    // Ensure Video filter is active if we start on a search page
    setTimeout(() => ensureVideoFilterOnCurrentPage(), 500);



    // 1. Volume
    if (result.ytVolume) {
        currentVolume = parseInt(result.ytVolume, 10);
        isVolLoaded = true;
    } else {
        currentVolume = 100; // Default
        isVolLoaded = true;
    }

    // 2. Speed (Optional persistence)
    if (result.ytSpeed) {
        currentSpeed = parseFloat(result.ytSpeed);
    }

    // 3. Enabled State
    if (result.ytVolumeEnabled === false) {
        isExtensionEnabled = false;
        const panel = document.querySelector('.ytp-volume-panel-v2');
        if (panel) panel.classList.add('hidden');
    }

    // 4. Auto-Reload
    isAutoReloadEnabled = (result.ytAutoReload !== false);

    // 5. Quality
    // Check if feature is globally enabled (default FALSE)
    const qualityEnabled = (result.ytQualityEnabled === true);

    // Get quality value, defaulting to 'auto' if missing
    const savedQuality = result.ytQuality || 'auto';

    currentQuality = qualityEnabled ? savedQuality : 'auto';

    // --- INJECTION START ---
    // 1. Inject Configuration (Initial Quality)
    const configScript = document.createElement('script');
    configScript.textContent = `window.YT_EXT_INITIAL_QUALITY = '${currentQuality}';`;
    (document.head || document.documentElement).appendChild(configScript);
    configScript.remove();

    // 2. Inject Main Script
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('inject.js');
    script.onload = function () {
        this.remove();
    };
    (document.head || document.documentElement).appendChild(script);
    // --- INJECTION END ---

    // Apply initial values
    updateUI(currentVolume, currentSpeed);

    setupAudioObserver(); // Also handles speed attachment

    if (isExtensionEnabled) {
        applyGain(currentVolume);
        applySpeed(currentSpeed);
    } else {
        // Fix: If disabled, restore normal volume (100%) immediately
        applyGain(100);
        applySpeed(1.0);
    }
});

// Listener for Toggle from Popup logic and Proxy for Quality updates
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'toggle_extension') {
        updateState(request.enabled);
    }
    if (request.action === 'toggle_autoreload') {
        isAutoReloadEnabled = request.enabled;
    }
    if (request.action === 'toggle_antishorts') {
        isAntiShortsEnabled = request.enabled;
        updateAntiShortsClass();
        checkShortsRedirect();
    }
    // Proxy "Quality Update" directly to injected script
    if (request.type === 'YT_EXT_QUALITY_UPDATE') {
        postQuality(request.quality);
    }
});
// ...

// Listener for Cross-Tab Sync (Storage changes)
chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace !== 'local') return;

    // 1. Extension Power Toggle
    if (changes.ytVolumeEnabled) {
        updateState(changes.ytVolumeEnabled.newValue);
    }

    // 2. Quality Value Change
    if (changes.ytQuality) {
        // We need to check if the feature is ENABLED before sending this new value
        chrome.storage.local.get(['ytQualityEnabled'], (res) => {
            const isEnabled = (res.ytQualityEnabled !== false);
            if (isEnabled) {
                currentQuality = changes.ytQuality.newValue;
                postQuality(currentQuality);
            }
        });
    }

    // 3. Quality Feature Toggle (Lock switch)
    if (changes.ytQualityEnabled) {
        const isEnabled = changes.ytQualityEnabled.newValue;
        // If turned ON, send the current saved quality.
        // If turned OFF, send 'auto'.
        chrome.storage.local.get(['ytQuality'], (res) => {
            const savedQ = res.ytQuality || 'auto';
            const qToSend = isEnabled ? savedQ : 'auto';
            currentQuality = qToSend;

            console.log('[YT Volume] Quality Toggle changed:', isEnabled, 'Sending:', qToSend);
            postQuality(qToSend);
        });
    }

    // 4. Anti-Shorts Sync
    if (changes.ytAntiShorts) {
        isAntiShortsEnabled = changes.ytAntiShorts.newValue !== false;
        updateAntiShortsClass();
        checkShortsRedirect();
    }
});

function updateState(enabled) {
    isExtensionEnabled = enabled;
    const widget = document.querySelector('.ytp-volume-panel-v2');

    if (isExtensionEnabled) {
        console.log('[YT Volume] Enabled.');
        if (widget) widget.classList.remove('hidden');
        // Force re-check immediately
        checkAndInject();
        setupAudioObserver();
        applyGain(currentVolume);
        applySpeed(currentSpeed);
    } else {
        console.log('[YT Volume] Disabled.');
        if (widget) widget.classList.add('hidden');
        applyGain(100);
        applySpeed(1.0);
    }
}


// --- PERSISTENT TOOLBAR GUARD (Unchanged Logic, updated HTML) ---
function startPersistentGuard() {
    checkAndInject();
    checkShortsRedirect();
    updateAntiShortsClass(); // One-time init: inject CSS, start observer, run sweep

    // Fast interval: only critical checks (redirect, toolbar inject, speed)
    setInterval(() => {
        checkShortsRedirect();
        if (!isExtensionEnabled) return;
        checkAndInject();
        if (currentSpeed !== 1.0) {
            applySpeed(currentSpeed);
        }
    }, 500);

    // Slower interval: Shorts DOM sweep (Observer handles real-time, this is a safety net)
    setInterval(() => {
        runShortsHideSweep(true);
    }, 2000);
}

// Re-run sweep on YouTube SPA navigation (search/home page changes)
window.addEventListener('yt-navigate-finish', () => {
    if (isAntiShortsEnabled) {
        // Run twice: right after nav and after YouTube finishes rendering
        setTimeout(() => runShortsHideSweep(true), 300);
        setTimeout(() => runShortsHideSweep(true), 1200);
    }
});


function checkAndInject() {
    const rightControls = document.querySelector('.ytp-right-controls');
    if (!rightControls) return;

    let panel = document.querySelector('.ytp-volume-panel-v2');

    if (!panel) {
        injectPanelIntoToolbar(rightControls);
        return;
    }

    if (panel.parentNode !== rightControls && !panel.closest('.ytp-right-controls')) {
        insertPanelIdeally(rightControls, panel);
    }
}


function injectPanelIntoToolbar(container) {
    const wrapper = document.createElement('div');
    wrapper.className = 'ytp-volume-panel-v2';
    if (!isExtensionEnabled) wrapper.classList.add('hidden');

    // Clean styles
    wrapper.style.position = 'relative';
    wrapper.style.bottom = '';
    wrapper.style.right = '';
    wrapper.style.zIndex = '';

    // HTML Structure: Two groups (Volume / Speed) + Toggle Button
    wrapper.innerHTML = `
        <!-- VOLUME CONTROLS (Default Visible) -->
        <div class="yt-control-group ${isSpeedMode ? 'hidden' : ''}" id="yt-group-volume">
            <input type="number" min="1" max="300" value="${currentVolume}" class="yt-volume-input-custom" title="Volume %">
            <span class="yt-volume-percent-label">%</span>
            <input type="range" min="1" max="300" value="${currentVolume}" class="yt-volume-slider-custom" title="Volume (1-300%)">
        </div>

        <!-- SPEED CONTROLS (Default Hidden) -->
        <div class="yt-control-group ${isSpeedMode ? '' : 'hidden'}" id="yt-group-speed">
            <input type="number" min="0.25" max="3.0" step="0.01" value="${currentSpeed}" class="yt-volume-input-custom" title="Speed x" id="yt-speed-input">
            <span class="yt-volume-percent-label">x</span>
            <input type="range" min="0.25" max="3.0" step="0.01" value="${currentSpeed}" class="yt-volume-slider-custom yt-speed-slider" title="Speed (0.25x - 3.0x)">
        </div>

        <!-- TOGGLE BUTTON (Right Side) -->
        <div class="yt-mode-toggle" title="Click to toggle Volume/Speed">
            <span id="yt-mode-label" style="color: ${isSpeedMode ? '#00bfff' : '#fff'};">${isSpeedMode ? 'Vol' : currentSpeed + 'x'}</span>
        </div>
    `;

    // INSERT
    insertPanelIdeally(container, wrapper);

    // Bind Events
    bindPanelEvents(wrapper);
}

function insertPanelIdeally(container, panel) {
    try {
        container.prepend(panel);
    } catch (e) {
        container.appendChild(panel);
    }
}


function bindPanelEvents(wrapper) {
    // 1. Volume Controls
    const volInput = wrapper.querySelector('#yt-group-volume .yt-volume-input-custom');
    const volSlider = wrapper.querySelector('#yt-group-volume .yt-volume-slider-custom');

    // 2. Speed Controls
    const speedInput = wrapper.querySelector('#yt-speed-input');
    const speedSlider = wrapper.querySelector('.yt-speed-slider');

    // 3. Toggle Button
    const toggleBtn = wrapper.querySelector('.yt-mode-toggle');
    const label = wrapper.querySelector('#yt-mode-label');
    const groupVol = wrapper.querySelector('#yt-group-volume');
    const groupSpeed = wrapper.querySelector('#yt-group-speed');

    // --- Volume Logic ---
    function updateVol(val) {
        let v = parseInt(val, 10);
        if (isNaN(v)) v = 100;
        if (v < 1) v = 1;
        if (v > 300) v = 300;

        currentVolume = v;

        if (volInput.value != v) volInput.value = v;
        if (volSlider.value != v) volSlider.value = v;

        if (isExtensionEnabled) {
            applyGain(v);
            chrome.storage.local.set({ ytVolume: v });
        }
    }

    volInput.addEventListener('change', (e) => updateVol(e.target.value));
    volInput.addEventListener('keydown', (e) => e.stopPropagation());
    volSlider.addEventListener('input', (e) => updateVol(e.target.value));
    volSlider.addEventListener('click', (e) => e.stopPropagation());


    // --- Speed Logic ---
    function updateSpeed(val) {
        let s = parseFloat(val);
        if (isNaN(s)) s = 1.0;
        if (s < 0.25) s = 0.25;
        if (s > 3.0) s = 3.0; // Hard limit 3.0x

        // Round to 2 decimals for clean storage/display
        s = Math.round(s * 100) / 100;

        currentSpeed = s;

        // UI Updates
        if (speedInput.value != s) speedInput.value = s;
        if (speedSlider.value != s) speedSlider.value = s;

        // Update Toggle Label instantly
        label.textContent = s + 'x';

        if (isExtensionEnabled) {
            applySpeed(s);
            chrome.storage.local.set({ ytSpeed: s });
        }
    }

    speedInput.addEventListener('change', (e) => updateSpeed(e.target.value));
    speedInput.addEventListener('keydown', (e) => e.stopPropagation());
    speedSlider.addEventListener('input', (e) => updateSpeed(e.target.value));
    speedSlider.addEventListener('click', (e) => e.stopPropagation());


    // --- Toggle Logic ---
    toggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        isSpeedMode = !isSpeedMode;

        if (isSpeedMode) {
            // Show Speed
            groupVol.classList.add('hidden');
            groupSpeed.classList.remove('hidden');
            label.textContent = 'Vol'; // Button shows "Vol" to go back
            label.style.color = '#00bfff'; // Blue hint
        } else {
            // Show Volume
            groupSpeed.classList.add('hidden');
            groupVol.classList.remove('hidden');
            label.textContent = currentSpeed + 'x'; // Button shows Speed to go there
            label.style.color = '#fff';
        }
    });
}

function updateUI(vol, speed) {
    // This is called from storage load, might need to find elements
    const volInput = document.querySelector('#yt-group-volume .yt-volume-input-custom');
    const volSlider = document.querySelector('#yt-group-volume .yt-volume-slider-custom');
    const speedInput = document.querySelector('#yt-speed-input');
    const speedSlider = document.querySelector('.yt-speed-slider');
    const label = document.querySelector('#yt-mode-label');

    if (volInput) volInput.value = vol;
    if (volSlider) volSlider.value = vol;

    if (speedInput) speedInput.value = speed;
    if (speedSlider) speedSlider.value = speed;

    if (label && !isSpeedMode) {
        label.textContent = speed + 'x';
    }
}


// --- Audio & Speed Core ---

function ensureAudioContext() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        globalGainNode = audioCtx.createGain();
        // Initialize at 0 (Silence)
        globalGainNode.gain.setValueAtTime(0, audioCtx.currentTime);
        globalGainNode.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
}

function applyGain(volumePercent) {
    if (!globalGainNode || !audioCtx) ensureAudioContext();
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
    const gainValue = volumePercent / 100;
    try {
        globalGainNode.gain.setTargetAtTime(gainValue, audioCtx.currentTime, 0.1);
    } catch (e) { }
}

function applySpeed(speed) {
    const videos = document.querySelectorAll('video');
    videos.forEach(v => {
        if (v.playbackRate !== speed) {
            v.playbackRate = speed;
        }
    });
}

function setupAudioObserver() {
    const observer = new MutationObserver((mutations) => {
        mutations.forEach((m) => {
            m.addedNodes.forEach((n) => {
                if (n.nodeType === 1) {
                    if (n.tagName === 'VIDEO' || n.tagName === 'AUDIO') attachToMedia(n);
                    else n.querySelectorAll('video, audio').forEach(attachToMedia);
                }
            });
        });
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    // Initial scan
    document.querySelectorAll('video, audio').forEach(attachToMedia);
}

function attachToMedia(element) {
    // 1. Audio Context Hook
    if (!createdSources.has(element)) {
        try {
            ensureAudioContext();
            if (!element.crossOrigin) element.crossOrigin = "anonymous";

            const source = audioCtx.createMediaElementSource(element);
            source.connect(globalGainNode);
            createdSources.set(element, source);
        } catch (e) {
            // console.log("Attach error (swallowed):", e);
        }
    }

    // 2. Apply Speed (Idempotent check inside applySpeed)
    if (isExtensionEnabled) {
        element.playbackRate = currentSpeed;
    }
}

document.addEventListener('click', () => {
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}, { once: true });

// --- AUTO-RELOAD on YouTube Player Error ---
(function startErrorWatcher() {
    if (!location.href.startsWith('https://www.youtube.com')) return;

    const ERROR_TEXT = 'Этот контент недоступен. Повторите попытку позже.';
    let reloadScheduled = false;

    function handleError() {
        if (!isAutoReloadEnabled) return;
        if (reloadScheduled) return;
        reloadScheduled = true;

        // Try the player's built-in retry button first
        const retryBtn = document.querySelector(
            '#player-error-message-container yt-button-renderer#button yt-button-shape button, ' +
            '#player-error-message-container #button button'
        );
        if (retryBtn) retryBtn.click();

        // Reload immediately
        location.reload();
    }

    function checkForError() {
        if (!isAutoReloadEnabled) return;
        const errorEl = document.querySelector('yt-formatted-string#reason.style-scope.yt-player-error-message-renderer');
        if (errorEl && errorEl.textContent.trim() === ERROR_TEXT) {
            handleError();
        }
    }

    const observer = new MutationObserver(checkForError);
    observer.observe(document.documentElement, { childList: true, subtree: true });

    checkForError();
})();
