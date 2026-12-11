<!-- CreateDevice.vue -- Creation of Device
Copyright (C) 2024 GOSQAS Team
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
    This component is a form used to create a new record that we will track the
    providence for.

    Resourses:
    https://test-utils.vuejs.org/guide/essentials/forms
-->
<template>
    <!-- Form for creating a new record. Uses custom form submission. -->
    <form enctype="multipart/form-data" class="p-3" id="record-form" @submit="submitForm">
        <h4 class="mt-1 mb-3">Create New Record</h4>
        <div>
            <input type="text" class="form-control" v-model="name" required placeholder="Record Title" maxlength="500" @keydown.enter.prevent>  
            <textarea id="record-description" v-model="description" required placeholder="Record Description" maxlength="5000" rows="3"></textarea>
            <div v-if="!offline" style="display: block;">
                <h4 class="mt-3 mb-3">Record Image (optional)</h4>
                <input type="file" class="form-control" accept="*" @change="onFileChange" capture="environment" multiple />
            </div>

            <h4 class="mt-3 mb-3">Add Tags (optional)</h4>
            <ProvenanceTagInput v-model="tags" @keydown.enter.prevent @updateTags="handleUpdateTags"/>

            <!-- Subscribe to tag notifications -->
            <div v-if="onDev">
                <div class="my-3">
                    <h4 v-if="!offline">
                        <input v-model="notifyTags" type="checkbox" class="form-check-input"/> Receive email notifications for specified tags
                    </h4>

                    <div v-if="notifyTags">
                        <input
                            type="email"
                            class="form-control"
                            v-model="tagsEmailInput"
                            required placeholder="Email"
                            @keyup.enter=""
                    />
                    </div>

                    <ProvenanceTagInput v-if="notifyTags" v-model="emailTags" @keydown.enter.prevent @updateTags="handleUpdateEmailTags" 
                        tagListID="emailTagsList" inputID="emailInputField" :showSuggested="false" placeholder="Tag(s) for Notifications"/>

                    <div class="mt-2 tags-note" v-if="notifyTags">You'll be notified if the above tag(s) are added to this record.</div>
                </div>
            </div>

            <!-- Volunteer Feedback Email -->
            <div class="my-3">
                <h4 v-if="!offline">
                    <input v-model="isChecked" type="checkbox" @keydown.enter.prevent class="form-check-input" id="notify-all"/> I'm open to providing feedback on my experience with GDT
                </h4>
                <div id="feedback-email-input" v-if="isChecked">
                    <!-- TODO: API call function -->
                    <input
                        type="text"
                        class="form-control"
                        v-model="textInput"
                        required placeholder="Email"
                        @keyup.enter=""
                        @keydown.enter.prevent
                    />
                </div>
            </div>

            <!-- Offline Banner -->
            <Banner v-if=displayOfflineBannerBoolean class="banner offline-banner" id="offline-banner" style="align-items: center; display: flex">
                <div class="danger-symbol" style="justify-content: left; font-size: 27px; margin-left: -10px;color: #fe9c9e;">&#9888;
                </div>
                <div style="margin-left: 10px;"><strong>You're offline:</strong> You can continue to use the site as normal. To post your changes, reopen this window when you're online again. Don't clear your cookies or close your browser, or your changes will be lost.
                </div> 
            </Banner>

            <!-- Banner to Offline History Create Page -->
            <Banner v-if=displayOfflineBannerBoolean class="banner offline-banner" id="offline-banner-history-page-link" style="margin-top: 10px; align-items: center; display: flex">
				<div class="danger-symbol" style="font-size: 27px; margin-left: -10px; color: #fe9c9e; justify-content: center;">&#9888;
				</div>
				<div style="margin-left: 10px;"><strong>You're offline:</strong> To add to existing provenance records while offline go to our <RouterLink to="/history/offline" class="banner-link">offline creation page</RouterLink>.
				</div>
			</Banner>

            <!-- Back Online Banner -->
            <Banner v-if="onlineBannerToggle" class="banner online-banner" id="online-banner" style="align-items: center; display: flex">
                <img src="../../assets/images/online-check-icon.svg" style="margin-left: -6px;">
                <div style="margin-left: 10px;"><strong>You're online:</strong>  Your offline changes are syncing and will be published soon. 
				<RouterLink to="/offline-edits" @click="onlineBannerCloseToggle" class="banner-link">View my offline edits</RouterLink>.
				</div>
            </Banner>
        </div>
 
        <div class="d-grid">
            <button class="record-button my-3 mb-0" id="record-button" type="submit" :loading="isSubmitting" style="
                  border-width: 2px;
                  border-style: solid;
                  border-radius: 10px;
                  padding: 10px 20px;
                  margin: 0px;
                  font-size: 20px;
                  font-weight: 400;
                  line-height: 30px;
                "
                >
                Create Record
                </button>
        </div>
    </form>
</template>


<script lang="ts">
import { offlineModeFeatureFlag, postProvenance, postEmail, postNotificationEmail, stashOfflineRequest, removeOfflineRequest } from '~/services/azureFuncs';
import { makeEncodedDeviceKey, validateKey } from '~/utils/keyFuncs';
import { validateFileSize } from '~/utils/fileSizeValidation';
import Banner from '../Banner.vue';
import ButtonComponent from '../ButtonComponent.vue';
import { isNavigationFailure } from 'vue-router';
import { useRuntimeConfig } from '#app';
import { detectOffline } from '~/composables/detectOffline';

// Global variable to display 'X' on online banner only when 'View my offline edits' link is clicked
export var closingXOnBanner = ref(false);

//TODO: add const for max limit of notification subscriptions
export default {
    props: {
        offline: {
            type: Boolean,
            default: false
        },
    },
    data() {
        const config = useRuntimeConfig()
        return {
            name: '',
            description: '',
            tags: [] as string[],
            emailTags: [] as string[],  // tags for specified tag signup
            children_key: '',
            isPublicKey: false, // states whether this device is a reporting key
            hasParent: false, // states whether a record is contained within a box/container
            pictures: [] as File[] | null,
            isSubmitting: false,  // bool to check that form is submitted
            isChecked: false,
            textInput: '',
            deviceKey: '',
            notify: false,      // email notification checkbox
            notifyTags: false,  // email tag notification checkbox
            emailInput: '',
            tagsEmailInput: '', // email for specified tag signup
            onDev: config.public.baseUrl.includes('gosqasbe') || config.public.baseUrl.includes('local'),
            stashedRecord: JSON.parse(sessionStorage.getItem("gdt-redirect-record") || '{}')
        }
    },
    // For reactive boolean from detectOffline function to work in this file
    setup() {
        const displayOfflineBannerBoolean = detectOffline();
        return {
            displayOfflineBannerBoolean,
            closingXOnBanner
        }
    },
    mounted() {
        // If we're creating a record from the stash fill in the stashed information
        let isGroup = sessionStorage.getItem("gdt-redirect-isGroup");
        const previousUrl = window.history.state.back;

        // Only fill in stashed information if we redirected from the offline edits page
        if (isGroup === "false" && JSON.stringify(this.stashedRecord) !== '{}' && previousUrl === "/offline-edits") {
            this.isPublicKey = this.stashedRecord["data"].isPublicKey
            this.hasParent = this.stashedRecord["data"].hasParent
            this.deviceKey = sessionStorage.getItem("gdt-redirect-key") || '';
            this.name = this.stashedRecord["data"].deviceName
            this.description = this.stashedRecord["data"].description
        }
    },
    watch: {
    // Watches for when user goes offline then online again, resets the toggle which shuts off all online banners when user clicks on the 'X' on banner or else online banners will reappear upon browser refresh
    displayOfflineBannerBoolean(newVal, oldVal) {
        if (oldVal === false && newVal === true) {
        localStorage.setItem('xToggle', '')
        }
    }}, 
    computed: {
        // Checks to see if form is valid to be submitted and disables the form submit button if so.
        isFormValid() {
            return this.name.trim() !== '' && this.description.trim() !== '';
        },
        isButtonDisabled() {
            return !this.isFormValid || this.isSubmitting;
        },
        // Controls the visibility of online banner based on: if queued/fulfilled/failed stashes aren't empty, online connection, and global ref variable xToggle variable is an empty string
        onlineBannerToggle() {
            if ((localStorage.getItem('gdt-stash-failed') !== null || localStorage.getItem('gdt-stash-queued') !== null || localStorage.getItem('gdt-stash-fulfilled') !== null) && !this.displayOfflineBannerBoolean && localStorage.getItem('xToggle') === '' && offlineModeFeatureFlag) {
                return true;
            } 
            return false;
        },
    },
    methods: {
        handleUpdateTags(tags: string[]) {
            this.tags = tags;
        },
        handleUpdateEmailTags(tags: string[]) {
            this.emailTags = tags;
        },
         // Activates toggle to display (X) on the online banner on the offline-edits page after user clicks on 'View my offline edits' to close the back online banners
        onlineBannerCloseToggle() {
            closingXOnBanner.value = true;
        },
        async onFileChange(e: Event) {
            const target = e.target as HTMLInputElement;
            const files = target.files;

            if (!files || files.length === 0) return;

            const maxFileSize = 5242880;  // aka 5MB

            let validFileSize = true;

            for (const file of Array.from(files)) {
                // All files are valid, set this.pictures to the selected files
                const validResults = await validateFileSize(file, maxFileSize);
                if (!validResults.valid) {
                    validFileSize = false;
                    break;
                }
            }

            if (validFileSize) {
                this.pictures = Array.from(files);
            } else {
                this.$snackbar.add({
                    type: 'error',
                    text: `File is too large, please choose a file less than ${maxFileSize / 1048576}MB in size`
                })
                target.value = '';
                this.pictures = null;
            }
        },
        async submitForm() {
            // Emit an event to notify the gdt.vue page to display loading screen
            EventBus.emit('isLoading');

            if (this.isSubmitting) return;
            this.isSubmitting = true;

            try {
                // Create a new deviceKey if we didn't get one from a stashed record
                if (!validateKey(this.deviceKey)) {
                    this.deviceKey = await makeEncodedDeviceKey();
                }
                const record = {
                    blobType: 'deviceInitializer',
                    deviceName: this.name,
                    description: this.description,
                    tags: this.tags,
                    children_key: '',
                    hasParent: this.hasParent,
                    isPublicKey: this.isPublicKey,
                }
                const response = await postProvenance(this.deviceKey, record, this.pictures || []);

                if (response && this.isChecked && this.textInput) {
                    await postEmail(this.textInput);
                }

                // If the record is being created from the offline edits page move it to the fulfilled stash
                const previousUrl = window.history.state.back;
                
                // Only update the stash if the stashed request is a record
                let isGroup = sessionStorage.getItem("gdt-redirect-isGroup");

                if (isGroup == "false" && JSON.stringify(this.stashedRecord) !== '{}' && previousUrl === "/offline-edits") {
                    stashOfflineRequest(this.deviceKey, "gdt-stash-fulfilled", record);
                    removeOfflineRequest(this.stashedRecord, "gdt-stash-failed");
                }

                this.$snackbar.add({
                    type: 'success',
                    text: 'Successfully created the record'
                });

                // Navigate to the new record page
                const failure = await this.$router.push({ path: `/record/${this.deviceKey}` });

                if (isNavigationFailure(failure)) {
                    this.$snackbar.add({
                        type: 'error',
                        text: `Navigation failure from: ${failure.from} to: ${failure.to} type: ${failure.type} cause: ${failure.cause}!`
                    })

                }
            } catch (error) {
                let errorMessage: string = error instanceof Error
                    ? error.message  // if error.message exists show it (removes extra "Error:" at beginning)
                    : error as string  // otherwise just show the whole error

                // If the record was stashed display a success message instead
                let snackbarType: "error" | "warning" | "info" | "success" | null | undefined = "error";
                if (errorMessage.includes("202")) {
                    snackbarType = "success";
                } else {
                    errorMessage = `Failed to create record: ${errorMessage}`;
                }

                this.$snackbar.add({
                    type: snackbarType,
                    text: errorMessage
                });

                if (errorMessage.includes("Status 202")) {
                    // If we're offline go the history page in offline mode
                    await this.$router.push({ path: `/record/${this.deviceKey}` });
                } else {
                    // If we're online return to the /gdt page
                    EventBus.emit('isLoading');
                }
            } finally {
                this.isSubmitting = false;
            }

            // If we were redirected to this page then remove the stashed record
            if (JSON.stringify(this.stashedRecord) !== '{}') {
                sessionStorage.removeItem("gdt-redirect-record");
                sessionStorage.removeItem("gdt-redirect-isGroup");
                sessionStorage.removeItem("gdt-redirect-key");
            }
        },
    }

}
</script>

<style scoped>
    form {
        border-radius: 10px;
        padding: 30px;
        width: 100%;
        display: block;
        margin-left: auto;
        margin-right: auto;

    }
    
    #record-description {
        padding: 5px;
        margin: 5px;
        display: flex;
        margin-left: auto;
        margin-right:auto;
        border-radius: 7px;
        width: 100%;
        outline: none;
        border: none;
        padding-left: 14px;
    }

    #record-description::placeholder{
        color: black;
    }

    #device-form > * {
        padding: 5px;
        margin: 5px;
        display: flex;
        flex-direction: column;
        width: 70%
    }

    #submit-button {
        display: block;
        margin-left: auto;
        margin-right: auto;
        width: 100%;
        margin-top: 30px;

    }

    .tags-note {
        font-size: 12px;
        margin-left: 2px;
    }

/* Dark mode version*/
@media (prefers-color-scheme: dark) {
    #record-form {
        background-color: #4B4D47;
    }
    h4, div {
        color: #FFFFFF;
    }
    #record-button {
        background-color: #CCECFD;
        color: black;
        border-color: #CCECFD;
    }
    #record-button:active {
        background-color: #E6F6FF;
        border-color: #E6F6FF;
    }
    #record-button:hover { 
        background-color: #e6f6ff;
    }
    input::file-selector-button {
        background-color: #CCECFD;  
        color: black;
    }
    input[type="file"]:hover::file-selector-button {
        background-color: #e6f6ff !important;
    }
    .banner-link {
        color: #CCECFD;
    }
}
/* Light mode version*/
@media (prefers-color-scheme: light) {
    #record-form {
        background-color: #E6F6FF;
    }
    h4, div {
        color: #4E3681;
    }
    #record-button {
        background-color: #4E3681;
        color: white;
        border-color: #4E3681;
    }
    #record-button:active {
        background-color: #322253;
        border-color: #322253;
    }
    #record-button:hover { 
        background-color: #322253;
    }
    .banner-link {
        color: #4E3681;
    }
}

</style>

