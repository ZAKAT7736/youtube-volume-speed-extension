// --- Yandex Overlay Blocker ---
function toggleYandexBlock(enabled) {
    const styleId = 'yt-ext-yandex-block';

    if (enabled) {
        if (!document.getElementById(styleId)) {
            const style = document.createElement('style');
            style.id = styleId;
            style.textContent = `
                /* Yandex Browser Video Overlay Block */
                .ya-video-button, 
                .ya-edu-button,
                div[class*="ya-translate"],
                div[class*="ya-video-translator"],
                div[class*="ya-overlay"],
                [data-tid*="VideoTranslator"],
                .ya-start-notification,
                #ya-video-translator-container,
                .lyt-button-wrapper {
                    display: none !important;
                    opacity: 0 !important;
                    pointer-events: none !important;
                    visibility: hidden !important;
                }
            `;
            (document.head || document.documentElement).appendChild(style);
            // console.log('[YT Ext] Yandex Block Enabled');
        }
    } else {
        const style = document.getElementById(styleId);
        if (style) {
            style.remove();
            // console.log('[YT Ext] Yandex Block Disabled');
        }
    }
}
