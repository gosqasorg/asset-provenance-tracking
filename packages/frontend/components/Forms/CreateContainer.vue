<!-- CreateContainer.vue -- Creation of a Group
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
<template>
    <form enctype="multipart/form-data" class="p-3" id="record-form" @submit.prevent="submitForm">

        <h4 class="mt-1 mb-3">Create New Group</h4>

        <div>
            <input type="text" class="form-control" v-model="name" required placeholder="Group Title" maxlength="500" @keydown.enter.prevent>
            <textarea id="container-description" v-model="description" placeholder="Group Description" maxlength="5000" rows="3"></textarea>

            <h4 v-if="!offline" class="form-label mt-3 mb-3" for="file">Group Image (optional)</h4>
            <input v-if="!offline" type="file" class="form-control" accept="*" @change="onFileChange" capture="environment" multiple />


            <h4 class="mt-3 mb-3">Add Tags (optional)</h4>
            <ProvenanceTagInput v-model="tags" :isGroup="true" @keydown.enter.prevent @updateTags="handleUpdateTags"/>


            <h4 class="mt-3 mb-2" for="children-keys">Number of Grouped Records (optional)
                <input type="number" v-model.number="childrenKeys" class="form-inline" id="children-keys" min="0" max="500" step="1" @input="enforceLimit" @change="displayFields" @keydown="blockInvalidNumberChars">
                <span style="font-size: 1em; font-weight: normal; margin-left: 8px;">(Limit 500)</span>
            </h4>


            <h4 class="p-1 my-0">
                <input type="checkbox" class="form-check-input" id="customize-yes" v-model="customized" name="customize" /> Customize Child Titles
            </h4>
            <div v-if="customized" class="text-iris" id="num-fields">
                <div v-for="(item, index) in fieldSet">
                    <label>{{ item.id }}</label>
                    <input v-model="item.customName" style="display:inline; border:0px; border-radius:4px; margin:3px" required: true></input>
                    </div>
            </div>

            <h4 class="p-1 my-0">
                <input type="checkbox" class="form-check-input" id="report-key" v-model="createPublicKey" /> Create Public Key
            </h4>

            <!-- Subscribe to tag notifications -->
            <div v-if="onDev">
                <h4 v-if="!offline" class="p-1 my-0">
                    <input v-model="notifyTags" type="checkbox" class="form-check-input"/> Receive email notifications for specified tags
                </h4>

                <div v-if="notifyTags">
                    <input
                        type="email"
                        class="form-control"
                        v-model="emailInput"
                        required placeholder="Email"
                        @keyup.enter=""
                />
                </div>

                <ProvenanceTagInput v-if="notifyTags" v-model="emailTags" @keydown.enter.prevent @updateTags="handleUpdateEmailTags" 
                    tagListID="emailTagsList" inputID="emailInputField" :showSuggested="false" placeholder="Tag(s) for Notifications"/>
                    
                <div class="mt-2 tags-note" v-if="notifyTags">You'll be notified if the above tag(s) are added to this record.</div>
            </div>            

            <!-- Volunteer Feedback Email --> 
            <h4 v-if="!offline" class="p-1">
                <input v-model="isChecked" type="checkbox"  @keydown.enter.prevent class="form-check-input"/> I'm open to providing feedback on my experience with GDT
            </h4>

            <div v-if="isChecked">
                <!-- TODO: API call function -->
                <input style="margin-bottom: 18px;"
                    type="text"
                    class="form-control"
                    v-model="textInput"
                    placeholder="Email"
                    @keyup.enter=""
                    @keydown.enter.prevent
                />
            </div>

            <!-- Offline Banner -->
            <Banner v-if="displayOfflineBannerBoolean" class="banner offline-banner" id="offline-banner" style="align-items: center; display: flex">
                <div class="danger-symbol" style="justify-content: left; font-size: 27px; margin-left: -10px;color: #fe9c9e;">&#9888;
                </div>
                <div style="margin-left: 10px;"><strong>You're offline:</strong> You can continue to use the site as normal. To post your changes, reopen this window when you're online again. Don't clear your cookies or close your browser, or your changes will be lost.
                </div> 
            </Banner>

            <!-- Banner to Offline History Create Page -->
            <Banner v-if="displayOfflineBannerBoolean" class="banner offline-banner" id="offline-banner-history-page-link" style="margin-top: 10px; align-items: center; display: flex">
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

        <div class="d-grid mt-3">
            <button class="group-button" id="group-button" type="submit" style="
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
                Create Group
                </button>
        </div>
    </form>
 </template>

<script lang="ts">
import { postProvenance, postEmail, postNotificationEmail, offlineModeFeatureFlag, stashOfflineRequest, removeOfflineRequest } from '~/services/azureFuncs';
import { makeEncodedDeviceKey } from '~/utils/keyFuncs';
import { validateFileSize } from '~/utils/fileSizeValidation';
import { isNavigationFailure } from 'vue-router';
import Banner from '../Banner.vue';
import { useRuntimeConfig } from '#app';
import { detectOffline } from '~/composables/detectOffline';
import { closingXOnBanner } from '~/components/Forms/CreateDevice.vue';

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
            childrenKey: [] as string[], // list of children keys
            childrenName: [] as string[], // list of children names
            childrenKeys: 0, // number of new children to create
            publicKey: '',
            emailTags: [] as string[],  // tags for specified tag signup
            createPublicKey: false,
            pictures: [] as File[] | null,
            notify: false,          //sign up for email notifs vals
            notifyTags: false,      // email tag notification checkbox
            emailInput: '',
            isChecked: false,
            textInput: '',
            subscribeChecked: false,
            subscribeEmail: '',
            customized: false,
            fieldSet: [{id: '', customName:''}],
            deviceKey: '',
            onDev: config.public.baseUrl.includes('gosqasbe') || config.public.baseUrl.includes('local'),
            stashedGroup: JSON.parse(sessionStorage.getItem("gdt-redirect-record") || '{}')
        }
    },
    // For reactive boolean from detectOffline function to work in this file
    setup() {
        const displayOfflineBannerBoolean = detectOffline();
        return {
            displayOfflineBannerBoolean,
        }
    },
    mounted() {
        // If we're creating a group from the stash fill in the stashed information
        let isGroup = sessionStorage.getItem("gdt-redirect-isGroup");
        const previousUrl = window.history.state.back;

        // Only fill in stashed information if we redirected from the offline edits page
        if (isGroup === "true" && JSON.stringify(this.stashedGroup) !== '{}' && previousUrl === "/offline-edits") {
            this.childrenKey = this.stashedGroup["data"].children_key
            this.childrenName = this.stashedGroup["data"].children_name
            this.publicKey = this.stashedGroup["data"].publicKey
            this.deviceKey = sessionStorage.getItem("gdt-redirect-key") || '';
            this.name = this.stashedGroup["data"].deviceName
            this.description = this.stashedGroup["data"].description
        }
    },
    watch: {
    // Watches for when user goes offline then online again, resets the toggle which shuts off all online banners when user clicks on the 'X' on banner or else online banners will reappear upon browser refresh
    displayOfflineBannerBoolean(newVal, oldVal) {
        if (oldVal === false && newVal === true) {
        localStorage.setItem('xToggle', '')
        }
    }
},
    computed: {
       // Controls the visibility of online banner based on: if queued/fulfilled/failed stashes aren't empty, online connection, and global ref variable xToggle variable is an empty string
        onlineBannerToggle() {
            if ((localStorage.getItem('gdt-stash-failed') !== null || localStorage.getItem('gdt-stash-queued') !== null || localStorage.getItem('gdt-stash-fulfilled') !== null) && !this.displayOfflineBannerBoolean && localStorage.getItem('xToggle') === '' && offlineModeFeatureFlag) {
                return true;
            } 
            return false;
        }
    },
    methods: {
        blockInvalidNumberChars(e: KeyboardEvent) {
            const invalidKeys = ['e', 'E', '+', '-', '.'];
            if (invalidKeys.includes(e.key)) {
                e.preventDefault();
            }
        },
        // Activates toggle to display (X) on the online banner on the offline-edits page after user clicks on 'View my offline edits' to close the back online banners
        onlineBannerCloseToggle() {
            closingXOnBanner.value = true;
        },
        enforceLimit() {
            // To handle cases: empty user input or invalid input types such as the string 'abc' or '1+600'.
            if (this.childrenKeys === null || this.childrenKeys === undefined || isNaN(this.childrenKeys)) {
                this.childrenKeys = 0;
                return;
            }

            if (this.childrenKeys > 500) {
                this.childrenKeys = 500;
            } else if (this.childrenKeys < 0) {
                this.childrenKeys = 0;
            } else {
                this.childrenKeys = Math.floor(this.childrenKeys);
            }
        },

        handleUpdateTags(tags: string[]) {
            this.tags = tags;
        },
        handleUpdateEmailTags(tags: string[]) {
            this.emailTags = tags;
        },
        async onFileChange(e: Event) {
            const target = e.target as HTMLInputElement;
            const files = target.files;

            if (!files || files.length === 0) return;

            const maxFileSize = 5242880;  // aka 5MB

            let validFileSize = true;

            for (const file of Array.from(files)) {
                const validResults = await validateFileSize(file, maxFileSize);
                if (!validResults.valid) {
                    validFileSize = false;
                    break;
                }
            }

            if (validFileSize) {
                // All files are valid, set this.pictures to the selected files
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
        displayFields() {

            // Remove child device names if user decrements number of children keys
            if (this.fieldSet.length > this.childrenKeys){
                let difference = this.fieldSet.length - this.childrenKeys
                for (let i = 0; i < difference; i++){
                    this.fieldSet.pop()
               }
            }

            // Remove default blank object from dictionary creation
            this.fieldSet.pop()

            // Create label for customized grouped record titles
            for (var i=0; i<(this.childrenKeys); i++) {
                try{
                    if (this.fieldSet[i].id == 'Device #'+ (i+1) +' Name: '){
                        continue
                    }
                }catch(error){
                    this.fieldSet.push({id:'Device #'+ (i+1) +' Name: ', customName:''});
                }   
            }
        },

        async submitForm() {
            // Get all elements from the DOM
            if (this.annotate) {
                this.tags = (this.tags).concat(['notify_all'])
            }
            
            // Emit an event to notify the gdt.vue page to display loading screen
            EventBus.emit('isLoading');

            if (this.childrenKeys) {
                var childName;

                for (let i = 0; i<(this.childrenKeys); i++) {
                    const childKey =  await makeEncodedDeviceKey();

                    if (this.customized) {
                        childName = this.fieldSet[i].customName;
                    } else {                      
                        childName = this.name + " #" + String(i + 1);
                    }

                    try {
                        this.childrenKey.push(childKey);
                        this.childrenName.push(childName);

                        await postProvenance(childKey, {
                            blobType: 'deviceInitializer',
                            deviceName: childName,
                            description: '',
                            tags: [],
                            children_key: '',
                            hasParent: true,
                            isPublicKey: false
                        }, [])
                        
                        this.$snackbar.add({
                            type: 'success',
                            text: 'Successfully created child key'
                        })
                    } catch (error) {
                        let errorMessage: string = error instanceof Error
                            ? error.message  // if error.message exists show it (removes extra "Error:" at beginning)
                            : error as string  // otherwise just show the whole error

                        // If the record was stashed display a success message instead
                        let snackbarType: "error" | "warning" | "info" | "success" | null | undefined = "error";
                        if (errorMessage.includes("202")) {
                            snackbarType = "success";
                        } else {
                            errorMessage = `Error creating child key: ${errorMessage}`;
                        }

                        this.$snackbar.add({
                            type: snackbarType,
                            text: errorMessage
                        });
                    };                
                }
            };

            if (this.createPublicKey) {
                // Should be higher up?
                this.publicKey = await makeEncodedDeviceKey();  // reporting key = public key
                let tag_set = (this.tags).concat(['publickey']);

                try {
                    this.childrenKey.push(this.publicKey);
                    this.childrenName.push(this.name);

                    await postProvenance(this.publicKey, {
                        blobType: 'deviceInitializer',
                        deviceName: this.name,
                        description: '',
                        tags: tag_set,
                        children_key: '',
                        hasParent: true,
                        isPublicKey: true,
                    }, [])
                    
                    this.$snackbar.add({
                        type: 'success',
                        text: 'Successfully created public key'
                    })
                } catch (error) {
                    let errorMessage: string = error instanceof Error
                        ? error.message  // if error.message exists show it (removes extra "Error:" at beginning)
                        : error as string  // otherwise just show the whole error

                    // If the record was stashed display a success message instead
                    let snackbarType: "error" | "warning" | "info" | "success" | null | undefined = "error";
                    if (errorMessage.includes("202")) {
                        snackbarType = "success";
                    } else {
                        errorMessage = `Error creating public key: ${errorMessage}`;
                    }

                    this.$snackbar.add({
                        type: snackbarType,
                        text: errorMessage
                    });
                };
            }

            try {
                // Create a new deviceKey if we didn't get one from a stashed group
                if (!validateKey(this.deviceKey)) {
                    this.deviceKey = await makeEncodedDeviceKey();
                }
                const record = {
                    blobType: 'deviceInitializer',
                    deviceName: this.name,
                    description: this.description,
                    tags:this.tags,
                    publicKey: this.publicKey, 
                    children_key: this.childrenKey,
                    children_name: this.childrenName,
                    hasParent: false,
                    isPublicKey: false
                }
                const response = await postProvenance(this.deviceKey, record, this.pictures || [])

                // If the group is being created from the offline edits page move it to the fulfilled stash
                const previousUrl = window.history.state.back;
                
                // Only update the stash if the stashed request is a group
                let isGroup = sessionStorage.getItem("gdt-redirect-isGroup");

                if (JSON.stringify(this.stashedGroup) !== '{}' && isGroup == "true" && previousUrl === "/offline-edits") {
                    stashOfflineRequest(this.deviceKey, "gdt-stash-fulfilled", record);
                    removeOfflineRequest(this.stashedGroup, "gdt-stash-failed");
                }
                
                this.$snackbar.add({
                    type: 'success',
                    text: 'Successfully created the group'
                })

                if (response && this.isChecked && this.textInput) {
                    await postEmail(this.textInput);
                }
                
                //Repeated logic from lines 171-177 in CreateDevice.vue
                if (response && this.notify && this.emailInput) {
                    const email = this.emailInput.trim();
                    await postNotificationEmail(email, this.deviceKey, this.emailTags);
                } else if (!response && this.notify && this.emailInput) {
                    this.$snackbar.add({ type: 'error', text: 'Failed to create record, so could not subscribe to notifications' });
                }

                // Navigate to the new group page
                const failure = await this.$router.push({ path: `/record/${this.deviceKey}` });

                if (isNavigationFailure(failure)) {
                    this.$snackbar.add({
                        type: 'error',
                        text: `Navigation failure from: ${failure.from} to: ${failure.to} type: ${failure.type} cause: ${failure.cause}!`
                    })
                }

                if (response && this.subscribeChecked && this.subscribeEmail) {
                    try {
                        await postNotificationEmail(this.subscribeEmail, this.deviceKey);
                        this.$snackbar.add({
                            type: 'success',
                            text: 'Check your email to verify your notification subscription.'
                        });
                    } catch (error) {
                        this.$snackbar.add({
                            type: 'error',
                            text: `Failed to send verification email: ${error}`
                        });
                    }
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
                    errorMessage = `Error creating the group: ${errorMessage}`;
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
            }

            // If we were redirected to this page then remove the stashed record
            if (JSON.stringify(this.stashedGroup) !== '{}') {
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
    /* Style for the placeholder text */
    /* .form-control::placeholder {
    color: gray;
    } */
    #container-form > * {
        padding: 5px;
        margin: 5px;
        display: flex;
        flex-direction: column;
        width: 70%
    }
    #container-description{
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
    #container-description::placeholder{
        color: black;
    }
    #submit-button {
        display: block;
        margin-left: auto;
        margin-right: auto;
        width: 100%;
        margin-top: 30px;
    }
    input[type=number] {
        border: 0px;
        border-radius: 4px;
    }
    input[type=text] {
        border:5px;
        border-color:red;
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
    #group-button {
        background-color: #CCECFD;
        color: black;
        border-color: #CCECFD;
    }
    #group-button:active {
        background-color: #E6F6FF;
        border-color: #E6F6FF;
    }
    #group-button:hover { 
        background-color: #e6f6ff;
    }
    input[type="file"]::file-selector-button {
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
    #group-button {
        background-color: #4E3681;
        color: white;
        border-color: #4E3681;
    }
    #group-button:active {
        background-color: #322253;
        border-color: #322253;
    }
    #group-button:hover { 
        background-color: #322253;
    }
    input[type="file"]::file-selector-button {
        background-color: #4E3681;  
        color: white;
    }
    .banner-link {
        color: #4E3681;
    }
}
</style>
