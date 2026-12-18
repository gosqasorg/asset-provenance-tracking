<!-- back_online.vue -- lists keys created while offline
Copyright (C) 2024 GOSQAS
This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>. -->

<!--
Page will be where users can keep track of records they created
while offline.
-->

<template>
<div class="container-md" id="offline-edits-container">

    <!-- Offline Banner -->
    <Banner v-if="displayOfflineBannerBoolean" class="banner offline-banner" id="offline-banner" style="align-items: center; display: flex">
        <div class="danger-symbol" style="justify-content: left; font-size: 27px; margin-left: -10px;color: #fe9c9e;">&#9888;
        </div>
        <div style="margin-left: 10px;"><strong>You're offline:</strong> You can continue to use the site as normal. To post your changes, reopen this window when you're online again. Don't clear your cookies or close your browser, or your changes will be lost.
        </div> 
    </Banner>

    <!-- Back Online Banner -->
    <link rel="stylesheet" href="https://unicons.iconscout.com/release/v4.0.0/css/thinline.css">
    <Banner v-if="onlineBannerToggle" v-show="!onlineBannersDismissed" class="banner online-banner" id="online-banner" style="align-items: center; display: flex; position: relative">
        <img src="../assets/images/online-check-icon.svg" style="margin-left: -6px;">
        <div style="margin-left: 10px; padding-right: 15px;"><strong>You're online:</strong>  Your offline changes are syncing and will be published soon.</div>
        <button class="close-btn" @click="dismissOnlineBannerPopUp=true" id="closeOnlineBanner"><i class="uit uit-multiply"></i></button>
    </Banner>

    <!----------------Dismiss Online Banner Popup-------------------->
    <div class="popup" id="dismiss-online-banner-popup" v-if="dismissOnlineBannerPopUp">
        <div class="popup-inner">
            <h3 style="font-weight: bold">Dismiss Online Banners</h3>
            <p class="inner-p">If you proceed, all online banners will disappear along with the link to the Offline Edits page. Make sure to save the page link and all of your changes before dismissing.</p>
            <button class="popup-buttons" id="dismiss-online-banner-go-back" style="float: left;" @click="dismissOnlineBannerPopUp=false">Go back</button>
            <button class="btn confirm-dismiss" id="dismiss-online-banner-for-sure" style="float: right" @click="saveOnlineBannerOffState(); dismissOnlineBannerPopUp=false;">Dismiss online banner</button>
        </div>
    </div>

    <h1>Your Offline Edits</h1>
    <div class="row">
        <div>
            Your recent offline edits are below. Please review any pending edits to confirm they have synced.
        </div>
    </div>

    <button class="btn dismiss all" style="width: 19%; margin-right: 15px" @click="dismissAllEditsPopUp=true">Dismiss all edits</button>
    <button class="btn dismiss published" style="width: 28%; margin-right: 15px" @click="dismissPublishedEditsPopUp=true">Dismiss published edits</button>
    <button class="btn dismiss download csv" style="width: 28%; white-space: nowrap" @click="downloadEntriesCSV(); saveOnlineBannerOffState()">Download entries as CSV</button>

    <!----------------Dismiss All Edits Popup-------------------->
    <div class="popup" id="dismiss-all-edits-popup" v-if="dismissAllEditsPopUp">
        <div class="popup-inner">
            <h3 style="font-weight: bold">You're dismissing all of your offline edits</h3>
            <p class="inner-p">Once you dismiss your offline edits, they will no longer be available for review.</p>
            <button class="popup-buttons" style="float: left;" @click="dismissAllEditsPopUp=false">Go back</button>
            <button class="btn confirm-dismiss" style="float: right" @click="clearAllEdits(); dismissAllEditsPopUp=false">Dismiss all edits</button>
        </div>
    </div>

    <!----------------Dismiss Published Edits Popup-------------->
    <div class="popup" id="dismiss-published-edits-popup" v-if="dismissPublishedEditsPopUp">
        <div class="popup-inner">
            <h3 style="font-weight: bold">You're dismissing your published offline edits</h3>
            <p class="inner-p">Once you dismiss your published offline edits, they will no longer be available for review.</p>
            <button class="popup-buttons" style="float: left;" @click="dismissPublishedEditsPopUp=false">Go back</button>
            <button class="btn confirm-dismiss" style="float: right" @click="clearPublishedEdits()">Dismiss published edits</button>
        </div>
    </div>
    <!----------------Dimiss an Offline Edit Popup--------------->
    <div class="popup" id="dismiss-published-edit-popup" v-if="dismissSingleEditPopUp">
        <div class="popup-inner">
            <h3 style="font-weight: bold">You're dismissing an offline edit</h3>
            <p class="inner-p">You're dismissing the below edit. Once dismissed, it will no longer be available for review.</p>
            <button class="popup-buttons" style="float: left;" @click="dismissSingleEditPopUp=false">Go back</button>
            <button class="btn confirm-dismiss" style="float: right" @click="clearOneEdit()">Dismiss edit</button>
        </div>
    </div>
    <!----------------Queued Keys Banner-------------------->
    <div v-for="(key, index) in queuedKeys">
        <div class="key-box">
            <p style="font-size: 17px;">{{ key }}</p>
            <div style="background-color: #91bdf5; border-radius: 20px; width: 105px; color: black; text-align: center; height:40px; display:flex; justify-content: center; align-items: center;">Queued</div>
        </div>
    </div>

    <!----------------Published Keys Banner------------------>
    <div v-for="(key, index) in fulfilledKeys">
        <div class="key-box" style="border: none; overflow:auto; display:grid; gap:10px; margin-bottom: 10px; margin-top: 0px">
            <p style="grid-row: 1; font-size: 17px; margin-top: -5px; margin-bottom: -5px">{{ key }}</p>      
            <div class="status-bubble">Published</div>
            <button class="btn key-buttons" style="grid-row: 1;" @click="clearSessionStorage(); $router.push('/history/' + key)">Go to record</button>
            <button class="btn key-buttons bottom" @click="dismissSingleEditPopUp=true; clearOneEditPrepare(index)">Dismiss edit</button>
        </div>
    </div>

    <!------------------Failed Keys Banner------------------->
    <div v-for="(key, index) in failedKeys">
        <div class="key-box failed" style="border: solid; border-width: 2px; overflow: auto; display: grid; gap: 10px; margin-bottom: 10px; margin-top: 0px; border-color: #ebb9b6;">
            <p style="grid-row: 1; font-size: 17px;">{{ key }}</p>
            <div class="status-bubble" style="background-color: #e08a82;">Failed</div>
            <button class="btn key-buttons" style="grid-row: 1;" @click="retrySyncing(key, index)">Retry syncing</button>
            <button class="btn key-buttons bottom" @click="editSubmission(key, index)">Edit submission</button>
        </div>
    </div>

</div>
</template>

<script lang="ts">
import { postProvenance, stashOfflineRequest, removeOfflineRequest, offlineModeFeatureFlag } from "~/services/azureFuncs"
import Banner from '~/components/Banner.vue';
import { detectOffline } from '~/composables/detectOffline';

export default {
data() {
	return {
        dismissOneKeyIndex: -1,
        dismissAllEditsPopUp: false,
        dismissPublishedEditsPopUp: false,
        dismissSingleEditPopUp: false,
        dismissOnlineBannerPopUp: false,
        queuedKeys: [] as string[],
        fulfilledKeys: [] as string[],
        failedKeys: [] as string[],
        onlineBannersDismissed: false
	}
},
// For reactive boolean from detectOffline function to work in this file we define it in setup
setup() {
    const displayOfflineBannerBoolean = detectOffline();
    
    return {
        displayOfflineBannerBoolean
    }
},
async mounted() {
    try {
        this.getKeysFromStash("gdt-stash-failed");
        this.getKeysFromStash("gdt-stash-unverified");
        this.getKeysFromStash("gdt-stash-queued");
        this.getKeysFromStash("gdt-stash-fulfilled");
    } catch (error) {
        console.log("There was an error displaying your offline edits: " + error);
        this.$snackbar.add({
            type: 'error',
            text: `Could not display offline edits: ${error}`
        });
    }
},
watch: {
    // Watches for when user goes offline then online again, resets the toggle which shuts off all online banners when user clicks on the 'X' on banner or else online banners will reappear upon browser refresh
    displayOfflineBannerBoolean(newVal, oldVal) {
        if (oldVal === false && newVal === true) {
            this.onlineBannersDismissed = false;
            localStorage.setItem('onlineBannersDismissed', 'false')
        }
    },
},
computed: {
    // Controls the visibility of online banner based on: if queued/fulfilled/failed stashes aren't empty, online connection, and global ref variable onlineBannersDismissed is false
    onlineBannerToggle() {
        if ((localStorage.getItem('gdt-stash-failed') !== null || localStorage.getItem('gdt-stash-queued') !== null || localStorage.getItem('gdt-stash-fulfilled') !== null) && !this.displayOfflineBannerBoolean && localStorage.getItem('onlineBannersDismissed') === 'false' && offlineModeFeatureFlag) {
            return true;
        } 
        return false;
    },
},
methods: {
    getKeysFromStash(stashName: string) {
        let stashedRequests = localStorage.getItem(stashName) || '[]';

        for (const request of JSON.parse(stashedRequests)) {
            if (JSON.stringify(request) == "{}") {
                continue
            } else if (stashName.includes("queued") || stashName.includes("unverified")) {
                this.queuedKeys.push(request["key"]);
            } else if (stashName.includes("failed")) {
                this.failedKeys.push(request["key"]);
            } else {
                this.fulfilledKeys.push(request["key"]);
            }
        }
    },
    clearAllEdits() {
        localStorage.removeItem('gdt-stash-queued');
        localStorage.removeItem('gdt-stash-unverified');
        localStorage.removeItem('gdt-stash-failed');
        localStorage.removeItem('gdt-stash-fulfilled');
        window.location.reload();
    },
    clearPublishedEdits() {
        localStorage.removeItem("gdt-stash-fulfilled")
        window.location.reload();  
    },
    clearOneEditPrepare(index: number) {
        this.dismissOneKeyIndex = index;
    },
    clearSessionStorage() {
        sessionStorage.removeItem("gdt-redirect-record");
        sessionStorage.removeItem("gdt-redirect-isGroup");
        sessionStorage.removeItem("gdt-redirect-key");
    },
    clearOneEdit() {
        if (this.dismissOneKeyIndex > -1) {
            // Get the fulfilled request to remove based on it's index
            const fulfilledStash = JSON.parse(localStorage.getItem('gdt-stash-fulfilled') || '[]');
            const requestToRemove = fulfilledStash[this.dismissOneKeyIndex];

            // Remove the request from the fulfilled stash
            removeOfflineRequest(requestToRemove, "gdt-stash-fulfilled");
            this.fulfilledKeys.splice(this.dismissOneKeyIndex, 1);
            this.dismissOneKeyIndex = -1;
            this.dismissSingleEditPopUp = false;
        }
    },
    // Shuts off online banner
    // Sets persistent state to leave online banners off until user goes back offline then online again, else online banners will reappear upon refresh
    saveOnlineBannerOffState() {
        this.onlineBannersDismissed = true;
        localStorage.setItem('onlineBannersDismissed', 'true');
    },
    async retrySyncing(key: string, index: number) {
        try {
            // Get the specified failed request
            let failedRequests = JSON.parse(localStorage.getItem("gdt-stash-failed") || '{}');
            let stashedRequest = failedRequests[index];

            // Display a custom error message if stashedRequest is undefined
            if (!stashedRequest) {
                this.$snackbar.add({
                    type: 'error',
                    text: `Record was not found in the stash`
                });

                return;
            }

            let stashedRecord = stashedRequest["data"];

            // Try to post the record/group and display an error if it fails
            await postProvenance(key, stashedRecord, []);

            // If the request creates successfully move the key to the fulfilled stash
            stashOfflineRequest(key, "gdt-stash-fulfilled", stashedRecord);
            removeOfflineRequest(stashedRequest, "gdt-stash-failed");

            // Reload the page
            window.location.reload();

        } catch (error) {
            this.$snackbar.add({
                type: 'error',
                text: `Failed to create record: ${error}`
            });
        }
    },
    async downloadEntriesCSV() {
        try {
            const csvRows = [['Failed Keys', 'Queued Keys', 'Fulfilled Keys']];

            // Find max length in the three stash so be sure all items are covered in the longest array
            const maxLength = Math.max(this.failedKeys.length, this.queuedKeys.length, this.fulfilledKeys.length)

            // Extract entries from each stash if any and push to csv
            for (let i = 0; i < maxLength; i++) {
                csvRows.push([
                    `${this.failedKeys[i] ?? ""}`,
                    `${this.queuedKeys[i] ?? ""}`,
                    `${this.fulfilledKeys[i] ?? ""}`
                ]);
            }
 
            const csvContent = csvRows.map(r => r.join(',')).join('\n');

            const anchor = document.createElement('a');
            anchor.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csvContent);
            anchor.target = '_blank';
            anchor.download = `offlineEntries.csv`;
            anchor.click();
        } catch (error) {
            console.error('Error generating offline entries CSV:', error);
        }
    },
    editSubmission(key: string, index: number) {
        try {
            // Get the specified failed request
            let failedRequests = JSON.parse(localStorage.getItem("gdt-stash-failed") || '{}');
            let stashedRequest = failedRequests[index];

            // Display a custom error message if stashedRecord is undefined
            if (!stashedRequest) {
                this.$snackbar.add({
                    type: 'error',
                    text: `Record was not found in the stash`
                });

                return;
            }

            let isGroup = false;
            if (stashedRequest["data"].children_name) {
                isGroup = true;
            }

            // Store the request in sessionStorage so the create pages have access to it
            sessionStorage.setItem("gdt-redirect-record", JSON.stringify(stashedRequest));
            sessionStorage.setItem("gdt-redirect-isGroup", isGroup.toString());
            sessionStorage.setItem("gdt-redirect-key", key);
                                                             
            // Redirect to the specified creation page
            if (!stashedRequest["data"].deviceName) {
                // If the request doesn't have a name then it is part of an existing record/group
                this.$router.push({
                    path: `/history/offline`
                });
            } else {
                // Otherwise it is either a new record or group
                this.$router.push({
                    path: '/gdt'
                });
            }

        } catch (error) {
            this.$snackbar.add({
                type: 'error',
                text: `Failed to get stashed information: ${error}`
            });
        }
    },
}
}
</script>

<style scoped>
    @import '../assets/css/history-form.css';
    @import '../assets/css/offline-edits.css';
</style>