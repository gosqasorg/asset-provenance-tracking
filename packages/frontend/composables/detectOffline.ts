import { ref, onMounted, onUnmounted } from 'vue';
import { offlineModeFeatureFlag } from '~/services/azureFuncs'

export function detectOffline() {
    const baseUrl = useRuntimeConfig().public.baseUrl;
    const offline = ref(false);
    let runLoop = true;

    // Feature flag to turn on/off offline features, if offline features are disabled set them all to false
    if (!offlineModeFeatureFlag) {
        return offline;
    }

    function updateOfflineStatus() {
        // When a listener detects a change in connection update our offline status
        // Note: navigator.onLine can return false positives, so if it detects online we need to double check
        if (navigator.onLine) {
            // If navigator says we're online then confirm it's not a false positive
            confirmOnlineOnce();
        } else {
            // If navigator says we're offline then return offline
            offline.value = true;
        }
    }

    async function confirmOnlineOnce() {
        // Make a fetch request to confirm we're online
        // (we use this to immediately update the offline status on a change, vs. the loop which must wait)
        try {
            await fetch(`${baseUrl}/connectionStatus`, {
                method: "GET"
            });
            offline.value = false;
        } catch (error) {
            offline.value = true;
        }
    }

    async function confirmOnlineLoop() {
        // Loop fetch requests as long as the navigator reports online to confirm we're still actually online
        // (we use this to make sure we don't get a false positive between connection changes)
        while (runLoop) {
            await new Promise((r) => setTimeout(r, 30000));

            if (navigator.onLine) {
                confirmOnlineOnce();
            }
        }
    }

    async function stopConfirmOnlineLoop() {
        // When we leave the page turn off the confirmOnlineLoop
        runLoop = false;
    }

    // Check if we're offline on page load and start the loop to check for online false positives
    updateOfflineStatus();
    confirmOnlineLoop();

    // Listen to changes in connection and update our visuals as needed
    onMounted(() => {
        window.addEventListener('online', updateOfflineStatus);
        window.addEventListener('offline', updateOfflineStatus);
    });
    onUnmounted(() => { 
        window.removeEventListener('online', updateOfflineStatus);
        window.removeEventListener('offline', updateOfflineStatus); 
        stopConfirmOnlineLoop(); 
    });

    return offline;
}