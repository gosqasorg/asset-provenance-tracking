import { offlineQueueConsumerWorker, offlineModeFeatureFlag, updateOfflineFeatureFlag } from "~/services/azureFuncs" // TODO: this line breaks with runtimeConfig!

export default defineNuxtPlugin((nuxtApp) => {
    // If we're not on production, enable offline features
    if (!(useRuntimeConfig().public.baseUrl).includes("gdtprodbackend")) {
        updateOfflineFeatureFlag(true);
    }

    if (offlineModeFeatureFlag) {
        // Turn off all previous offline worker instances
        localStorage.setItem('gdt-offline-worker-active', 'false');

        // Start the offline mode worker, which will constantly try to remove requests from the queue
        offlineQueueConsumerWorker();
    }
});