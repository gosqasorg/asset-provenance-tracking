<!--
CreateRecord.vue -- Creation of provenance record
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
   This component is a form. The form is used to create a new record that we will track the
   providence for.
   Resourses:
   https://test-utils.vuejs.org/guide/essentials/forms
-->

<template>
    <form enctype="multipart/form-data" class='record-form mb-4' @submit.prevent="trackingForm">
        <h5>Create New Record Entry</h5>
        <div>
            <textarea id="provenance-description" v-model="description"
                placeholder="Description" maxlength="5000" rows="3"></textarea>
            <div v-if="recordIsGroup && !offline">
                <input type="text" class="form-control" name="children-key" id="children-key" v-model="childKeyText"
                    placeholder="Add Children by Key (optional, comma separated list)" />
            </div>
            <div v-if="!isChild && !offline">
                <input type="text" class="form-control" name="container-key" id="container-key" v-model="groupKey"
                    placeholder="Add to Group (key, optional)" />
            </div>

            <div>
                <span v-for="(childkey1, index) in newChildKeys" :key="childkey1">
                    {{ childkey1 }}{{ index !== newChildKeys.length - 1 && childkey1.endsWith(',') ? ' ' : '' }}
                </span>
            </div>
            <div v-if="!offline">
                <h5>Image (optional)</h5>
                <input type="file" class="form-control" accept="*" @change="onFileChange" capture="environment"
                    multiple />
            </div>
            <h5>Add Tags (optional)</h5>
            <ProvenanceTagInput id="provenanceTag" v-model="tags" @keydown.enter.prevent @updateTags="handleUpdateTags"
                placeholder="Record Tag" />
            <div>
                <span v-for="(tag, index) in tags" :key="tag">{{ tag }}{{ index !== tags.length - 1 ? ', ' : '' }}
                </span>
            </div>
            
            <h4 class="p-1 mt-3" v-if="recordIsGroup && !offline">
                <input type="checkbox" class="form-check-input" id="send-to-all-children" v-model="sendToAllChildren"/> 
                    Send to all Children
            </h4>

            <h4 class="p-1 mt-0" v-if="recordIsGroup && !hasRecalledRecord && !offline">
                <input type="checkbox" class="form-check-input" id="recall-all" v-model="recallAll"/>
                    Recall all children
            </h4>

            <!-- Subscribe to notifications -->
            <div v-if="onDev">
                <h4 v-if="!offline" class="p-1 mt-0">
                    <input type="checkbox" class="form-check-input" v-model="notify"/> Receive email notifications for this record
                </h4>

                <div v-if="notify">
                    <input
                        type="email"
                        class="form-control"
                        v-model="emailInput"
                        required
                        multiple
                        placeholder="Email addresses (comma separated)"
                        @keyup.enter=""
                    />
                </div>

                <!-- Subscribe to tag notifications -->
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
        </div>
        
        <!-- Offline Banner Bottom-->
        <Banner v-if="displayOfflineBannerBoolean" class="banner offline-banner" id="offline-banner-bottom" style="align-items: center; display: flex">
            <div class="danger-symbol" style="justify-content: left; font-size: 27px; margin-left: -10px; color: #fe9c9e;">&#9888;
            </div>
            <div style="margin-left: 10px;"><strong>You're offline:</strong> You can continue to use the site as normal. To post your changes, reopen this window when you're online again. Don't clear your cookies or close your browser, or your changes will be lost.
            </div> 
        </Banner>

        <!-- Back Online Banner -->
        <Banner v-if="onlineBannerToggle" class="banner online-banner" id="online-banner" style="align-items: center; display: flex">
            <img src="../../assets/images/online-check-icon.svg" style="margin-left: -6px;">
            <div style="margin-left: 10px;"><strong>You're online:</strong>  Your offline changes are syncing and will be published soon. 
            <RouterLink to="/offline-edits" @click="onlineBannerCloseToggle" class="banner-link">View my offline edits</RouterLink>.
            </div>
        </Banner>

        <div class="d-grid mt-3" id="submit-button">
            <button class="mb-0 record-button" type="submit" style="
                  border-width: 2px;
                  border-style: solid;
                  border-radius: 10px;
                  padding: 10px 20px;
                  margin: 0px;
                  font-size: 20px;
                  font-weight: 400;
                  line-height: 30px;
                ">
                Create Record Entry
            </button>
        </div>
    </form>

    <div class="popup" v-if="recallPopUp">
        <div class="popup-inner recall-popup">
            <h2 class="text-iris">Recall all children</h2>
            <p>You've selected "Recall all children” for this record entry. If you proceed, this message will be recalled.</p>

            <div>
                <!-- Cancels the record creation (close pop up) -->
                <button-component @click="closePopUpR()" class="learn-more confirmBtn" id="goBackBtn" buttonText="Go back" backgroundColor="#ffffff00"
                    borderColor="#4E3681" color="#322253" margin="0px 15px 0px 0px"></button-component>

                <!-- Continues the record creation (call submit function) -->
                <button-component class="learn-more confirmBtn" id="continueBtn" buttonText="Create entry" @click="submitRecord()"></button-component>
            </div>

        </div>
    </div>
    <div class="popup" v-if="sendToAllChildrenPopUp">
        <div class="popup-inner">
            <h2 class="text-iris">Send to all Children</h2>
            <p>You've selected “Send to all Children” for this record entry. If you proceed, this message will be posted to all child records.</p>

            <div>
                <!-- Cancels the record creation (close pop up) -->
                <button-component @click="closePopUpA()" class="learn-more confirmBtn" id="goBackBtn" buttonText="Go back" backgroundColor="#ffffff00"
                    borderColor="#4E3681" color="#322253" margin="0px 15px 0px 0px"></button-component>

                <!-- Continues the record creation (call submit function) -->
                <button-component class="learn-more confirmBtn" id="continueBtn" buttonText="Create entry" @click="submitRecord()"></button-component>
            </div>

        </div>
    </div>
 </template>

 <script lang="ts">
 import { postProvenance, getProvenance, postNotificationEmail, notifySubscribers, offlineModeFeatureFlag, subscribeGroupToChildren, stashOfflineRequest } from '~/services/azureFuncs';
 import { EventBus } from '~/utils/event-bus';
 import { addChildKeys, addToGroup, notifyChildren, recallChildren } from '~/utils/descendantList';
 import { validateKey } from '~/utils/keyFuncs';
 import { validateFileSize } from '~/utils/fileSizeValidation';
 import { parseNotificationEmails } from '~/utils/notificationEmails';
 import Banner from '../Banner.vue';
 import { useRuntimeConfig } from '#app';
 import { hiddenHasParent } from '~/pages/history/[deviceKey].vue'
 import { detectOffline } from '~/composables/detectOffline';
 import { closingXOnBanner } from '~/components/Forms/CreateDevice.vue';

 export default {
    data() {
        const config = useRuntimeConfig()
        return {
            description: '',
            pictures: [] as File[] | null,
            tags: [] as string[],
            emailTags: [] as string[],
            groupKey: '',
            childKeyText: '',
            newChildKeys: [] as string[],
            sendToAllChildren: false,
            recallAll: false,
            sendToAllChildrenPopUp: false,
            recallPopUp: false,
            notify: false,
            notifyTags: false,
            emailInput: '',
            config: useRuntimeConfig(),
            onDev: config.public.baseUrl.includes('gosqasbe') || config.public.baseUrl.includes('local'),
        }
    },
    // For reactive boolean from detectOffline function to work in this file
    setup() {
        const displayOfflineBannerBoolean = detectOffline();
        return {
            displayOfflineBannerBoolean,
        }
    },
    props: {
        recordKey: {
            type: String,
            default: "",
            required: true,
        },
        deviceRecord: {
            type: Object,
            default: null,
            required: true,
        },
        hasRecalledRecord: {
            type: Boolean,
            default: false,
            required: false,
        },
        offline: {
            type: Boolean,
            default: false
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
        uniqueChildrenKeys() {
            const uniqueValues = [...new Set(this.newChildKeys)];
            return uniqueValues.filter(childKey => childKey); // Filter out empty strings if any
        },
        recordIsGroup() {
            // children_key is "" if it is created as a record or [] if it is created as a group
            // The Boolean constructor returns false for "" and true for []
            return Boolean(this.deviceRecord?.children_key);
        },
       // Controls the visibility of online banner based on: if queued/fulfilled/failed stashes aren't empty, online connection, and global ref variable xToggle variable is an empty string
        onlineBannerToggle() {
            if ((localStorage.getItem('gdt-stash-failed') !== null || localStorage.getItem('gdt-stash-queued') !== null || localStorage.getItem('gdt-stash-fulfilled') !== null) && !this.displayOfflineBannerBoolean && localStorage.getItem('xToggle') === '' && offlineModeFeatureFlag) {
                return true;
            } 
            return false;
        },
        // Checks whether record is a child, disables 'Add to Group' field if is a child
        isChild() {
            return hiddenHasParent.value === true
        }
    },
    methods: {
        async emailSubscribers(deviceKey: string, record: any) {
            try {
                // Notify all users subscribed to the record that it has been updated
                let response = await notifySubscribers(deviceKey, record);

                // Display success if emails were successfully sent
                if (response.status == 200) {
                    this.$snackbar.add({
                        type: 'success',
                        text: 'Successfully emailed subscribers'
                    });
                }
            } catch (error) {
                this.$snackbar.add({
                    type: 'error',
                    text: `Error sending email: ${error instanceof Error ? error.message : error}`
                });
            }
        },
        closePopUpA() {
            this.sendToAllChildrenPopUp = false
        },
        closePopUpR() {
            this.recallPopUp = false
        },
        async trackingForm() {

            if (Object.is(this.sendToAllChildren, null) || Object.is(this.recallAll, null)) {
                // Check for null (in case this is a child node)
                this.submitRecord()
            } else if (this.recallAll) {
                this.recallPopUp = true
            } else if (this.sendToAllChildren) {
                this.sendToAllChildrenPopUp = true
            } else {
                this.submitRecord()
            }
        },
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
        // Calls the email list normalization utility and sets the frontend error state when validation fails.
        validateNotificationEmails(): string[] | null {
            const emails = parseNotificationEmails(this.emailInput);
            if (!emails) {
                this.$snackbar.add({
                    type: 'error',
                    text: 'Please enter valid email addresses separated by commas.'
                });
                return null;
            }

            return emails;
        },
        async onFileChange(e: Event) {
            const target = e.target as HTMLInputElement;
            const files = target.files;

            if (!files || files.length === 0) return;

            const maxFileSize = 5242880; // 5MB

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
        refresh() {
            this.description = '';
            this.pictures = null;
            this.tags = [];
            this.groupKey = '';
            this.newChildKeys = [];
            this.sendToAllChildren = false;
            this.recallAll = false;
            this.sendToAllChildrenPopUp = false;
            this.recallPopUp = false;
        },
        async submitRecord() {
            // Parse and validate notification addresses before starting the record update (catches input error early).
            let notificationEmails: string[] = [];
            if (this.notify) {
                const parsedEmails = this.validateNotificationEmails();
                if (!parsedEmails) {
                    return;
                }
                notificationEmails = parsedEmails;
                this.emailInput = parsedEmails.join(', ');
            }

            // Emit an event to notify the history/[deviceKey].vue page to display loading screen
            EventBus.emit('isCreating');

            // Define the new record to post
            if (this.childKeyText.length > 0) { this.newChildKeys = this.childKeyText.split(',').map(childKey => childKey.trim()) };

            const record = {
                blobType: 'deviceRecord',
                description: this.description,
                tags: this.tags,
                children_key: this.newChildKeys.length > 0 ? this.newChildKeys : '',
            };

            // Get a refreshed copy of the records
            let records;
            try {
                records = await getProvenance(this.recordKey);
            } catch (e) {
                let errorMessage = 'No provenance record found';
                let snackbarType: "error" | "warning" | "info" | "success" | null | undefined = "error";
                
                this.$snackbar.add({
                    type: snackbarType,
                    text: errorMessage
                })

                EventBus.emit('isCreating');
                return;
            }

            // User wants to add this record to an existing group.
            if (this.groupKey != '') {
                if (validateKey(this.groupKey)) {
                    try {
                        console.log("Adding to group...", this.groupKey);
                        await addToGroup(this.recordKey, this.groupKey, records, this.pictures || []);
                        await subscribeGroupToChildren(this.groupKey, this.recordKey, this.tags);
                    } catch (error) {
                        console.error('Error adding to group:', error);
                        this.$snackbar.add({
                            type: 'error',
                            text: `Error adding to group: ${error}`
                        });
                    }
                } else {
                    this.$snackbar.add({
                        type: 'warning',
                        text: 'Group key is invalid. Not adding to group.'
                    });
                }
            }

            // The record already is a group - add the child keys.
            try {
                if (this.childKeyText.length > 0) {
                    for (const childKey of this.newChildKeys) {
                        if (!validateKey(childKey)) {
                            this.$snackbar.add({
                                type: 'warning',
                                text: `Invalid child key: ${childKey}.`
                            });
                            // Remove the invalid key from the list
                            this.newChildKeys = this.newChildKeys.filter(key => key !== childKey);
                        }
                    }

                    if (this.newChildKeys.length > 0) {
                        await addChildKeys(this.recordKey, records, this.newChildKeys, []);

                        for (const childKey of this.newChildKeys) {
                            await subscribeGroupToChildren(this.recordKey, childKey, []);
                        }
                    } else {
                        this.$snackbar.add({
                            type: 'warning',
                            text: `No valid child keys to add.`
                        });
                    }
                }
            } catch (error: any) {
                console.error('Error adding children:', error);
                const badKeys = error.message.split(",");
                
                if (error.message.split(" ").length > badKeys.length) {
                    this.newChildKeys = [];
                    
                    this.$snackbar.add({
                        type: 'error',
                        text: `${error.message}`
                    });
                } else {
                    this.newChildKeys = this.newChildKeys.filter(key => !badKeys.includes(key));

                    for (const key of badKeys) {
                        this.$snackbar.add({
                            type: 'error',
                            text: `Child record ${key} already belongs to a group.`
                        });
                    }
                }
            }

            if (this.recallAll) {
                this.tags.push("recall");
            } else if (this.sendToAllChildren) {
                this.tags.push("sent_to_all_children");
            }

            // Append the record to the records.
            try {
                const record = {
                    blobType: 'deviceRecord',
                    description: this.description,
                    tags: this.tags,
                    children_key: this.newChildKeys.length > 0 ? this.newChildKeys : '',
                };

                // Prevent more than one record from being recalled
                if (this.tags.includes("recall") && this.hasRecalledRecord) {
                    throw new Error("Record already recalled");
                }

                await postProvenance(this.recordKey, record, this.pictures || []);
                this.emailSubscribers(this.recordKey, record);

                if (this.recallAll || this.tags.includes("recall")) {
                    await recallChildren(this.recordKey, this.tags, this.description);
                } else if (this.sendToAllChildren) {
                    await notifyChildren(this.recordKey, this.tags, this.description);
                }

                // Request a separate verification email for each address after the record update succeeds.
                if (notificationEmails.length > 0) {
                    await Promise.all(
                        notificationEmails.map(email =>
                            postNotificationEmail(email, this.recordKey)
                        )
                    );
                }

                // Refresh CreateRecord component
                this.refresh();

                // Emit an event to notify history/[deviceKey].vue to refresh
                EventBus.emit('feedRefresh');

            } catch (error) {
                // Remove the leading "Error:" text
                const errorMessage = error instanceof Error ? error.message : error;

                console.log(error)
                console.log(errorMessage)

                if (error && error.toString().includes("202")) {
                    stashOfflineRequest(this.recordKey, "gdt-stash-queued", record);
                    this.$snackbar.add({
                        type: 'success',
                        text: `Status 202: User is offline but the record has been stashed`
                    });
                } else if (typeof errorMessage == "string" && errorMessage.includes('high volume of requests')) {
                    this.$snackbar.add({
                        type: 'error',
                        text: `Error sending email: ${errorMessage}`
                    });
                } else {
                    this.$snackbar.add({
                        type: 'error',
                        text: `Error creating record: ${errorMessage}`
                    });
                }

                // Emit an event to notify history/[deviceKey].vue to refresh
                EventBus.emit('isCreating');
                EventBus.emit('feedRefresh');
            }
        }
    }
};
</script>

<style scoped>
    @import '../../assets/css/history-form.css';
</style>
