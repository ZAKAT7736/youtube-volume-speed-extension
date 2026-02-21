// Background Service Worker

chrome.runtime.onInstalled.addListener(() => {
    console.log('YT Volume Control Extension installed.');

    // Set default settings on install if not present
    chrome.storage.local.get(['ytVolumeEnabled', 'ytQualityEnabled', 'ytQuality'], (result) => {
        const defaults = {};
        if (result.ytVolumeEnabled === undefined) defaults.ytVolumeEnabled = true;
        if (result.ytQualityEnabled === undefined) defaults.ytQualityEnabled = false;
        if (result.ytQuality === undefined) defaults.ytQuality = 'auto';

        if (Object.keys(defaults).length > 0) {
            chrome.storage.local.set(defaults);
        }
    });
});
