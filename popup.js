document.addEventListener('DOMContentLoaded', () => {
    const toggle = document.getElementById('toggle-enable');
    const qualitySelect = document.getElementById('quality-select');
    const qualityToggle = document.getElementById('toggle-quality');
    const autoReloadToggle = document.getElementById('toggle-autoreload');
    const antishortsToggle = document.getElementById('toggle-antishorts');

    // Load saved state
    chrome.storage.local.get(['ytVolumeEnabled', 'ytQuality', 'ytQualityEnabled', 'ytAutoReload', 'ytAntiShorts'], (result) => {
        // Toggle State
        if (result.ytVolumeEnabled === undefined) {
            toggle.checked = true;
        } else {
            toggle.checked = result.ytVolumeEnabled;
        }

        // Quality Toggle State
        if (result.ytQualityEnabled === undefined) {
            qualityToggle.checked = false; // Default OFF
        } else {
            qualityToggle.checked = result.ytQualityEnabled;
        }

        // Quality Value
        if (result.ytQuality) {
            qualitySelect.value = result.ytQuality;
        }

        // Auto-Reload Toggle State (default ON)
        autoReloadToggle.checked = (result.ytAutoReload !== false);

        // Anti-Shorts Toggle State (default ON)
        antishortsToggle.checked = (result.ytAntiShorts !== false);

        // Initial UI State
        updateQualityUI();
    });

    // Save Toggle
    toggle.addEventListener('change', () => {
        const isEnabled = toggle.checked;
        chrome.storage.local.set({ ytVolumeEnabled: isEnabled }, () => {
            notifyContent({ action: 'toggle_extension', enabled: isEnabled });
        });
    });

    // Save Auto-Reload Toggle
    autoReloadToggle.addEventListener('change', () => {
        const isEnabled = autoReloadToggle.checked;
        chrome.storage.local.set({ ytAutoReload: isEnabled });
        notifyContent({ action: 'toggle_autoreload', enabled: isEnabled });
    });

    // Save Anti-Shorts Toggle
    antishortsToggle.addEventListener('change', () => {
        const isEnabled = antishortsToggle.checked;
        chrome.storage.local.set({ ytAntiShorts: isEnabled }, () => {
            notifyContent({ action: 'toggle_antishorts', enabled: isEnabled });
        });
    });

    // Save Quality Toggle
    qualityToggle.addEventListener('change', () => {
        const isEnabled = qualityToggle.checked;
        chrome.storage.local.set({ ytQualityEnabled: isEnabled });
        updateQualityUI();

        // Sync to content
        // If disabled -> auto. If enabled -> selected value.
        const qToSend = isEnabled ? qualitySelect.value : 'auto';
        chrome.storage.local.set({ ytQuality: qualitySelect.value }); // Keep preference saved regardless
        notifyContent({ type: 'YT_EXT_QUALITY_UPDATE', quality: qToSend });
    });

    // Save Quality Dropdown
    qualitySelect.addEventListener('change', () => {
        const quality = qualitySelect.value;
        chrome.storage.local.set({ ytQuality: quality });

        // Only notify if enabled
        if (qualityToggle.checked) {
            notifyContent({ type: 'YT_EXT_QUALITY_UPDATE', quality: quality });
        }
    });



    function updateQualityUI() {
        if (qualityToggle.checked) {
            qualitySelect.disabled = false;
            qualitySelect.style.opacity = '1';
            qualitySelect.style.pointerEvents = 'auto';
        } else {
            qualitySelect.disabled = true;
            qualitySelect.style.opacity = '0.5';
            qualitySelect.style.pointerEvents = 'none';
        }
    }

    function notifyContent(message) {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (tabs[0] && tabs[0].url.includes('youtube.com')) {
                chrome.tabs.sendMessage(tabs[0].id, message);
            }
        });
    }
});
