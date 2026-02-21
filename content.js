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

// UI State
let isSpeedMode = false; // false = Volume, true = Speed
let currentQuality = 'auto'; // Default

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
chrome.storage.local.get(['ytVolume', 'ytSpeed', 'ytVolumeEnabled', 'ytQuality', 'ytQualityEnabled', 'ytAutoReload'], (result) => {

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
    setInterval(() => {
        if (!isExtensionEnabled) return;
        checkAndInject();
        // FORCE SPEED: Ensure content is really accelerated
        // if YouTube tries to reset it (e.g. ad ends)
        if (currentSpeed !== 1.0) {
            applySpeed(currentSpeed);
        }
    }, 500);
}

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
