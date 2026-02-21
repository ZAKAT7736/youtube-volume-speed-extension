// YT Quality Control - v23 (Speed Optimized)
// v23 Changes:
// - "Blind Pre-Fire": Attempts to suggest quality (setPlaybackQuality) IMMEDIATELY when player is found, even if metadata isn't ready. This beats the "1080p -> 480p" delay.
// - "Hyper-Fast Poll": Initialization polls every 20ms (vs 100ms) for shorter reaction time.
// - Keeps the "Safe Wait" for the hard lock (setPlaybackQualityRange) to prevent blank UI.
// - This hybrid approach gives maximum speed with maximum safety.

(function () {
    console.log('[YT Quality] v23 Speed Optimized');

    let player = null;
    let desiredQuality = window.YT_EXT_INITIAL_QUALITY || 'auto';

    // Core State
    let isActive = false;
    let loopTimer = null;
    let initTimer = null;

    if (desiredQuality === 'undefined' || desiredQuality === 'null') desiredQuality = 'auto';

    // --- 1. The Enforcer ---
    // Returns true if successfully enforced (or sleeping), false if needs retry (loading).
    function enforce(forceSeek = false) {
        if (!player) player = document.getElementById('movie_player');

        // A. AUTO MODE (Dormancy)
        if (desiredQuality === 'auto') {
            if (isActive) {
                if (player && player.setPlaybackQualityRange) {
                    player.setPlaybackQualityRange('tiny', 'highres'); // Unlock
                }
                shutdown();
            }
            return true;
        }

        // B. ACTIVE MODE
        if (!isActive) {
            isActive = true;
            startLoop();
            bindEvents();
        }

        if (!player || !player.getPlaybackQuality) return false;

        // C. BLIND PRE-FIRE (The Speed Hack)
        // Suggest quality immediately. This is safe to call early.
        if (player.setPlaybackQuality) {
            player.setPlaybackQuality(desiredQuality);
        }

        // D. Availability Check (The Safety Net)
        // We only proceed to LOCK (Range) if we have data.
        let available = [];
        if (player.getAvailableQualityLevels) {
            available = player.getAvailableQualityLevels();
        }

        if (!available || available.length === 0) {
            return false; // Loop continues until this populates
        }

        // E. Validate & Lock
        if (available.indexOf(desiredQuality) === -1) {
            return true; // Validly finished (not supported)
        }

        // Lock It Down
        if (player.setPlaybackQualityRange) {
            player.setPlaybackQualityRange(desiredQuality, desiredQuality);
        }

        // F. Force Seek (User Action)
        if (forceSeek) {
            const current = player.getPlaybackQuality();
            if (current !== desiredQuality) {
                const state = player.getPlayerState ? player.getPlayerState() : -1;
                if (state >= 1 && state <= 3) {
                    if (player.seekTo && player.getCurrentTime) {
                        player.seekTo(player.getCurrentTime(), true);
                    }
                }
            }
        }

        return true;
    }

    // --- 2. Loop Management ---
    function startLoop() {
        if (loopTimer) clearInterval(loopTimer);
        loopTimer = setInterval(() => {
            if (isActive && desiredQuality !== 'auto') {
                enforce(false);
            }
        }, 500);
    }

    function shutdown() {
        if (loopTimer) clearInterval(loopTimer);
        loopTimer = null;
        isActive = false;
    }

    // --- 3. Events ---
    function bindEvents() {
        if (!player) return;
        if (player.addEventListener && !player._qcEvents) {
            player.addEventListener('onStateChange', (s) => {
                if (desiredQuality !== 'auto') enforce(false);
            });
            player.addEventListener('onPlaybackQualityChange', (e) => {
                if (desiredQuality !== 'auto') enforce(false);
            });
            player._qcEvents = true;
        }
    }

    // --- 4. Initialization (Hyper Fast) ---
    function init() {
        let attempts = 0;
        if (initTimer) clearInterval(initTimer);

        initTimer = setInterval(() => {
            player = document.getElementById('movie_player');
            if (player) {
                // Try to enforce. 
                // It will "Blind Preshot" immediately.
                // It will only return TRUE when metadata is fully loaded.
                const ready = enforce(false);

                if (ready) {
                    // console.log('[YT Quality] Init Ready.');
                    clearInterval(initTimer);
                }
            }
            attempts++;
            if (attempts > 500) clearInterval(initTimer); // 10s (at 20ms)
        }, 20); // 20ms Poll (Very Fast)
    }

    init();

    // --- 5. Navigation (SPA) ---
    window.addEventListener('yt-navigate-finish', () => {
        shutdown();
        player = null;
        init();
    });

    // --- 6. User Control ---
    window.addEventListener('message', (event) => {
        if (event.source !== window) return;
        if (event.data && event.data.type === 'YT_EXT_QUALITY_UPDATE') {
            desiredQuality = event.data.quality;
            enforce(true);
        }
    });

})();
