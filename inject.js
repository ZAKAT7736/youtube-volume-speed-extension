// YT Quality Control - v24 (Aggressive Lock)

(function () {
    console.log('[YT Quality] v24 Aggressive Lock Started');

    let player = null;
    window._ext_desired_quality = window.YT_EXT_INITIAL_QUALITY || 'auto';
    window._ext_actual_quality = 'auto'; // What we actually apply

    let lastSeekTime = 0;

    if (window._ext_desired_quality === 'undefined' || window._ext_desired_quality === 'null') {
        window._ext_desired_quality = 'auto';
    }

    // Helper: Map desired quality to closest available
    function getRealTargetQuality(desired, available) {
        if (!available || available.length === 0) return desired;
        if (available.indexOf(desired) !== -1) return desired;

        const qOrder = ["highres", "hd2160", "hd1440", "hd1080", "hd720", "large", "medium", "small", "tiny"];
        let desiredIndex = qOrder.indexOf(desired);
        if (desiredIndex !== -1) {
            for (let i = desiredIndex + 1; i < qOrder.length; i++) {
                if (available.indexOf(qOrder[i]) !== -1) {
                    return qOrder[i];
                }
            }
        }
        return available[0] || desired;
    }

    // Proxy the player API for absolute lock
    function hookPlayer(p) {
        if (p && !p._extHooked) {
            p._extHooked = true;

            p._originalSetPlaybackQuality = p.setPlaybackQuality;
            if (p._originalSetPlaybackQuality) {
                p.setPlaybackQuality = function (q) {
                    if (window._ext_desired_quality !== 'auto') {
                        const t = window._ext_actual_quality !== 'auto' ? window._ext_actual_quality : window._ext_desired_quality;
                        return p._originalSetPlaybackQuality.call(this, t);
                    }
                    return p._originalSetPlaybackQuality.apply(this, arguments);
                };
            }

            p._originalSetPlaybackQualityRange = p.setPlaybackQualityRange;
            if (p._originalSetPlaybackQualityRange) {
                p.setPlaybackQualityRange = function (start, end) {
                    if (window._ext_desired_quality !== 'auto') {
                        const t = window._ext_actual_quality !== 'auto' ? window._ext_actual_quality : window._ext_desired_quality;
                        return p._originalSetPlaybackQualityRange.call(this, t, t);
                    }
                    return p._originalSetPlaybackQualityRange.apply(this, arguments);
                };
            }
        }
    }

    function applyQuality(forceSeek = false) {
        if (!player) return;

        // Auto Mode Cleanup
        if (window._ext_desired_quality === 'auto') {
            if (window._ext_actual_quality !== 'auto') {
                // Previously locked, now unlocking
                if (player._originalSetPlaybackQualityRange) {
                    player._originalSetPlaybackQualityRange.call(player, 'tiny', 'highres');
                } else if (player.setPlaybackQualityRange) {
                    player.setPlaybackQualityRange('tiny', 'highres');
                }
                window._ext_actual_quality = 'auto';
            }
            return;
        }

        const available = player.getAvailableQualityLevels ? player.getAvailableQualityLevels() : [];
        if (!available.length) return;

        window._ext_actual_quality = getRealTargetQuality(window._ext_desired_quality, available);
        const target = window._ext_actual_quality;

        // Check if YouTube's localStorage was secretly changed by UI or auto mechanism
        let isMismatch = false;
        try {
            let localQ = window.localStorage.getItem('yt-player-quality');
            let parsed = localQ ? JSON.parse(localQ) : null;
            if (!parsed || parsed.data !== target) {
                isMismatch = true;
            }
        } catch (e) { }

        if (isMismatch || forceSeek) {
            // 1. Force LocalStorage explicitly so YouTube's UI synchronizes
            try {
                const qString = JSON.stringify({
                    data: target,
                    expiration: Date.now() + 2592000000,
                    creation: Date.now()
                });
                window.localStorage.setItem('yt-player-quality', qString);
                window.dispatchEvent(new StorageEvent('storage', {
                    key: 'yt-player-quality',
                    newValue: qString,
                    storageArea: window.localStorage
                }));
            } catch (e) { }

            // 2. Lock it down tightly via internal originals bypass (Bypassing our own hooks)
            if (player._originalSetPlaybackQualityRange) {
                player._originalSetPlaybackQualityRange.call(player, target, target);
            } else if (player.setPlaybackQualityRange) {
                player.setPlaybackQualityRange(target, target);
            }

            if (player._originalSetPlaybackQuality) {
                player._originalSetPlaybackQuality.call(player, target);
            } else if (player.setPlaybackQuality) {
                player.setPlaybackQuality(target);
            }

            // 3. Force Seek to apply immediately (throttled to max 1 every 2s)
            const now = Date.now();
            if (forceSeek || (now - lastSeekTime > 2000)) {
                const state = player.getPlayerState ? player.getPlayerState() : -1;
                // 1 = PLAYING, 2 = PAUSED. Don't seek if actively buffering (3)
                if (state === 1 || state === 2) {
                    if (player.seekTo && player.getCurrentTime) {
                        const ct = player.getCurrentTime();
                        console.log('[YT Quality] Aggressively corrected quality to:', target);
                        // Seeking slightly forward guarantees a re-buffer in HTML5 player
                        player.seekTo(ct === 0 ? 0 : ct + 0.05, true);
                        lastSeekTime = now;
                    }
                }
            }
        }
    }

    // Main Polling Loop
    setInterval(() => {
        if (!player) {
            player = document.getElementById('movie_player');
            if (player) {
                hookPlayer(player);
                applyQuality(true); // Force on first run
            }
        }
        if (player) {
            applyQuality(false);
        }
    }, 250); // High-frequency polling

    // Navigation hook
    window.addEventListener('yt-navigate-finish', () => {
        player = null; // Will reconnect and re-verify in the next loop tick
    });

    // Message Hook from content.js
    window.addEventListener('message', (event) => {
        if (event.source !== window) return;
        if (event.data && event.data.type === 'YT_EXT_QUALITY_UPDATE') {
            window._ext_desired_quality = event.data.quality;
            console.log('[YT Quality] Received update from UI:', window._ext_desired_quality);
            applyQuality(true); // Force it immediately
        }
    });

})();
