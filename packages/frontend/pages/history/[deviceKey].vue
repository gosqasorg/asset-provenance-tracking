<!-- deviceKey.vue -- management of device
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
Page will be the forum where users can keep track of the provenance of
their items.
-->


<script setup lang="ts">
import { useRoute } from 'vue-router';
import { detectOffline } from '~/composables/detectOffline.js';
import { offlineModeFeatureFlag } from '~/services/azureFuncs'

const route = useRoute();
const recordKey = route.params.deviceKey as string;
const qrCodeUrl = `${useRuntimeConfig().public.frontendUrl}/history/${recordKey}`;

let offline = ref(false);
if (offlineModeFeatureFlag){
	offline = detectOffline();
}
</script>

<template>
<!-- This link is for the icon in mobile dropdown menu -->
<link rel="stylesheet" href="/font-awesome/css/font-awesome.min.css">
<div v-if="isLoading">
	<p class="text-center pb-5 pt-5 lightDarkResponsiveText">Loading record(s)...</p>
</div>
<div v-else-if="isCreating">
	<p class="text-center pb-5 pt-5 lightDarkResponsiveText">Creating record(s)...</p>
</div>
<div v-else-if="recordKeyFound">
	<div class="deviceKey-history">
	<div class="row pt-3 pb-6 mx-4">
		<div class="col-md-2 d-none d-md-block">
		<!-- Scrollspy -->
		<!-- When the screen size is md (>= 768px) and up  -->
		<nav id="jump-to" class="sticky-top text-slate">
			<p class="menu-spacing jump-sec">Jump to section</p>
			<ul id="nav" class="nav flex-column nav-pills menu-sidebar ps-2 ">
			<li id="item" class="py-2 scroll" v-for="header in headers" :key="header"
				:class="{ active: header.id === currentSection }">
				<a :href="'#' + header.id" class="py-2 h" id="item-link">{{ header.name }}</a>
			</li>
			</ul>
		</nav>
		</div>

		<!-- When the screen size is less than md (< 768px ) -->
		<div class="dropdown d-md-none nav-line">
		<button class="btn text-left rounded-0 jump-sec" type="button" id="jump-to-mobile" data-bs-toggle="dropdown"
			aria-controls="toggle" aria-expanded="false"
			style="border: none; font-size: 18px; text-align: left; border-bottom: 3px; padding-left: 0px;">
			<i id="toggle-right" class="fa fa-angle-right"></i>
			<i id="toggle-down" class="fa fa-angle-down"></i>
			Jump to section
		</button>

		<ul class="dropdown-menu rounded-0 border-0" style="width:95%; padding: 7px 34px;"
			aria-labelledby="dropdownMenuButton">
			<li id="dropdown-item" style="padding: 7px" v-for="header in headers" :key="header">
			<a :href="'#' + header.id" class="py-2 h-mobile" id="item-link">{{ header.name }}</a>
			</li>
		</ul>
		</div>

		<!-- Scrollspy -->

		<div class="col-md-10">
		<!-- Spied element -->
		<div data-mdb-scrollspy-init data-spy="scroll" data-mdb-target="#jump-to" data-mdb-offset="0"
			class="left-col">

			<!-- Offline Banner Top-->
			<Banner v-if="displayOfflineBannerBoolean" class="banner offline-banner" id="offline-banner" style="align-items: center; display: flex">
				<div class="danger-symbol" style="justify-content: left; font-size: 27px; margin-left: -10px;color: #fe9c9e;">&#9888;
				</div>
				<div style="margin-left: 10px;"><strong>You're offline:</strong> Connect to the internet to view the most recent version of this page. Your changes
				will not be posted until you revisit this page while online.
				</div> 
			</Banner>

			<!-- Banner to Offline History Create Page -->
			<Banner v-if="displayOfflineBannerBoolean" class="banner offline-banner" id="offline-banner-create-page-link" style="margin-top: 10px; align-items: center; display: flex">
				<div class="danger-symbol" style="font-size: 27px; margin-left: -10px; color: #fe9c9e; justify-content: center;">&#9888;
				</div>
				<div style="margin-left: 10px;"><strong>You're offline:</strong> To add to existing provenance records while offline go to our <RouterLink to="/history/offline" @click.prevent="sendRecordKey" class="banner-link">offline creation page</RouterLink>.
				</div>
			</Banner>

			<!-- Back Online Banner -->
			<Banner v-if="onlineBannerToggle" class="banner online-banner" id="online-banner" style="align-items: center; display: flex">
                <img src="../../assets/images/online-check-icon.svg" style="margin-left: -6px;">
                <div style="margin-left: 10px;"><strong>You're online:</strong>  Your offline changes are syncing and will be published soon. 
				<RouterLink to="/offline-edits" @click="onlineBannerCloseToggle" class="banner-link">View my offline edits</RouterLink>.
				</div>
            </Banner>

			<section id="device-details" class="details-container">
			<div class="record-description">
				<div class="my-4 text-iris fs-1">
				<p class="text-bold mb-0 device-name">Asset History Records</p>
				<h1 class="mt-1 mb-1" style="word-break: break-word;">
					{{ deviceRecord?.deviceName }}
				</h1>
				</div>

				<div class="rec" v-if="deviceRecord?.children_key && hasParent">Group & Child Record Key: {{ _recordKey }}</div>
				<div class="rec" v-else-if="deviceRecord?.children_key">Group Record Key: {{ _recordKey }}</div>
				<div class="rec" v-else-if="deviceRecord.isPublicKey">Public Key: {{ _recordKey }}</div>
				<div class="rec" v-else-if="hasParent">Child Record Key: {{ _recordKey }}</div>
				<div class="rec" v-else>Record Key: {{ _recordKey }}</div>

				<div class="mb-3 rec">
				<span v-html="clickableLink(deviceRecord?.description)" style="white-space: pre-wrap;"></span>
				</div>

				<section ref="section" id="priority-notices">
				<ProvenancePriorityNotices :recordKey="_recordKey" :provenance="provenance" />
				</section>
			</div>

			<div class="qr-code-wrapper">
				<QRCode :url="qrCodeUrl" ref="qrcode_component" style="overflow: hidden;" />
			</div>
			</section>

            <div class="action-buttons">
	        	<button v-if="!offline" class="btn notif-btn" data-bs-toggle="modal" data-bs-target="#notifModal">Get email notifications</button>

				<ProvenanceDownloadDropdown
					:downloadQRCodeMethod="downloadQRCode"
					:downloadQRCodeWithTextMethod="downloadQRCodeWithText"
					:showWithTextMethod="showWithText"
					:resetToDefaultMethod="resetToDefaultImage"
					:font-size="20"
					:height="66">
				</ProvenanceDownloadDropdown>


                <ProvenanceShareDropdown
                    :deviceName="deviceRecord.deviceName"
                    :description="deviceRecord.description"
                    :fontSize="20"
                    :height="66"
                    :width="33"
	              >
                </ProvenanceShareDropdown>
            </div>

            <!-- Email notifications modal -->
            <ModalsEmailNotification ref="emailModal" :auto-token="autoToken" :auto-code="autoCode" @verification-completed="clearModalEmailNotificationValues" />

			<!--QR Code modal-->
			<ModalsQRCode :url="qrCodeUrl" />

            <section id="recalled">
              <ProvenanceFeed border="2px solid #4e3681" :disabled="!valid" :recordKey="_recordKey" :provenance="recalledRecords"/>
            </section>
            <section id="recent">
              <ProvenanceFeed :recordKey="_recordKey" :provenance="recordsInFeed" />
            </section>
            <section id="device-creation">
              <ProvenanceFeed :recordKey="_recordKey" :provenance="deviceCreationRecord" />
            </section>
            <section id="create-record">
              <ProvenanceCreateRecord :deviceRecord="deviceRecord" :recordKey="_recordKey" :hasRecalledRecord="hasRecalledRecord" :offline="offline" />
            </section>

			<section id="child-keys">
			<a class="btn mb-4 user-manual btn-secondary" id="user-manual-btn" href="../user_manual.pdf"
			style="
				width: 100%;
				font-size: 20px;
				border-radius: 10px;
				text-decoration: none;
				white-space: nowrap;
				display: inline-block;
			"
			>
			User Manual
			</a>

			<div v-if="hasPublicKey"> Public Key:
				<div> <a :href="`/history/${deviceRecord?.publicKey}`">{{ deviceRecord?.publicKey }}</a></div>
			</div>
			<div v-if="(childKeys?.length > 0) || hasPublicKey">
				<div style="margin-bottom: 27px;"> Child Keys:
				<div>
					<KeyList v-bind:keys="childKeys" />
				</div>
				</div>
				<CsvFile v-if="!offline" :recordKey="_recordKey"></CsvFile>
			</div>
			
			<ProvenanceCSV v-if="!offline" :recordKey="_recordKey"></ProvenanceCSV>
			</section>

		</div>
		</div>
		<!-- TODO: Uncomment when  functionality is ready:
			<div>
				<ProvenanceNotificationSignUpModal/>
			</div>   -->

	</div>
	</div>
</div>
<InvalidHistoryKey v-else></InvalidHistoryKey>
</template>

<script lang="ts">
import { getProvenance, displayOnlineBanner, displayOfflineBanner } from '~/services/azureFuncs';
import { ref } from 'vue'
import KeyList from '~/components/KeyList.vue';
import Banner from '~/components/Banner.vue';
import InvalidHistoryKey from '~/components/InvalidHistoryKey.vue';
import { useRuntimeConfig } from '#app';
import { recordHasParent } from '~/utils/descendantList';
import { detectOffline } from '~/composables/detectOffline';
import { closingXOnBanner } from '~/components/Forms/CreateDevice.vue';

let deviceRecord: any;
let deviceCreationRecord, provenanceNoRecord;
let recalledRecords = [];
let recordsInFeed = [];
const currentSection = ref();
let section = ref();
let dropdownVisible = false;
export let hiddenHasParent = ref(false)

let headers = [
{ id: "device-details", name: "Record details" },
{ id: "priority-notices", name: "Priority notices" },
{ id: "recent", name: "Most recent updates" },
{ id: "device-creation", name: "Record creation" },
{ id: "create-record", name: "Create new record entry" }
];


export default {
components: {
	KeyList,
	InvalidHistoryKey,
},
data() {
    const config = useRuntimeConfig()
	return {
        isCreating: false,
        isLoading: true,
        recordKeyFound: false,
        hasPublicKey: false,
        childKeys: [] as string[],
        _recordKey: "",
        valid: false,
        customText: '',
		showTextInput: false,
        // for email verification
        autoToken: '' as string,
        autoCode: '' as string,
        onDev: config.public.baseUrl.includes('gosqasbe') || config.public.baseUrl.includes('local'),
		provenance: [] as any[],
		hasParent: false,
		hasRecalledRecord: false,
		displayOfflineBannerBoolean: detectOffline()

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
async mounted() {
	try {
        const route = useRoute();
        // grab token and code from params for email verif
        const token = route.query.token as string;
        const code = route.query.code as string;
        if (token && code) {
            this.autoToken = token;
            this.autoCode = code;
            this.$router.replace({query: {}}); // remove the token and code from the url after grabbing them- to prevent user from spam reloading.
        }

		this._recordKey = route.params.deviceKey as string;
		this.provenance = await getProvenance(this._recordKey) || [];
		this.hasParent = recordHasParent(this.provenance);
        deviceRecord = this.provenance[this.provenance.length - 1].record;

		// Crawl through JSON response to look for hidden hasParent value that's changed when added to a group
		if (recordHasParent(this.provenance)) {
			hiddenHasParent.value = true
		}

        this.addScrollListener();

        EventBus.on('feedRefresh', this.refreshFeed);
        EventBus.on('isCreating', () => {
            if (!this.isCreating) {
            this.isCreating = true;
            return;
            }
            this.isCreating = false;
        });

		// preload the offline history page (so we can navigate to this page if the user goes offline)
        await import('./offline.vue');

        await this.refreshFeed();
	} catch (error) {
		this.hasRecalledRecord = false;
        this.isCreating = false;
        this.recordKeyFound = false;
        this.hasPublicKey = false;
        setTimeout(() => {
          this.isLoading = false;
        }, 1000); // logs after 1 second
        console.log(error)
	}
},
beforeUnmount() {
	EventBus.off('feedRefresh', this.refreshFeed);
	EventBus.off('isCreating', () => {
	if (!this.isCreating) {
		this.isCreating = true;
		return;
	}
	this.isCreating = false;
	});
},
computed: {
	// Controls the visibility of online banner based on: if queued/fulfilled/failed stashes aren't empty, online connection, and global ref variable xToggle variable is an empty string
	onlineBannerToggle() {
		if ((localStorage.getItem('gdt-stash-failed') !== null || localStorage.getItem('gdt-stash-queued') !== null || localStorage.getItem('gdt-stash-fulfilled') !== null) && !this.displayOfflineBannerBoolean && localStorage.getItem('xToggle') === '' && 
       ) {
			return true;
		} 
		return false;
	},
	// Activates toggle to display (X) on the online banner on the offline-edits page after user clicks on 'View my offline edits' to close the back online banners
	onlineBannerCloseToggle() {
		closingXOnBanner.value = true;
	}
},
methods: {
	sendRecordKey() {
		this.$router.push({
			path: '/history/offline',
			query: { key: this._recordKey }
		})
	},
	downloadQRCode() {
        const qrCodeComponent = this.$refs.qrcode_component as any;
        qrCodeComponent?.downloadQRCode()
	},
	downloadQRCodeWithText(customText?: string) {
		const qrCodeComponent = this.$refs.qrcode_component as any;
		qrCodeComponent?.downloadQRCodeWithText(customText);
	},
	showWithText(customText?: string) {
		const qrCodeComponent = this.$refs.qrcode_component as any;
		qrCodeComponent?.showWithText(customText);
	},
	resetToDefaultImage() {
		const qrCodeComponent = this.$refs.qrcode_component as any;
		qrCodeComponent?.resetToDefault();
	},
	addScrollListener() {
	// When user scrolls, the nav bar is updated
	window.addEventListener('scroll', () => {
		for (let num in headers) {
		let current_id = headers[num].id;
		let sec = document.getElementById(current_id);

		let top = window.scrollY;
		const baseOffset = 150;
		let offset = sec?.offsetTop ? sec?.offsetTop + baseOffset : baseOffset; // can customize how far from the section to become active
		let height = sec?.offsetHeight ?? 0;
		if (top >= offset && top < offset + height) {
			currentSection.value = current_id;
		}
		}
	});
	},
	async refreshFeed() {
	console.log("Refreshing feed...");
	
	this.provenance = await getProvenance(this._recordKey);

	if (!this.provenance || this.provenance.length === 0) {
		this.$snackbar.add({
            type: 'error',
            text: 'No provenance record found'
		});
		this.isLoading = false;
		this.recordKeyFound = false;
		this.hasPublicKey = false;
		this.childKeys = [];
		this.valid = false;
		return;
	}

	this.recordKeyFound = true;

	// Decompose the provenance records into parts to be rendered.
	({ provenanceNoRecord, deviceCreationRecord, deviceRecord } = decomposeProvenance(this.provenance));

	// Pin recalled records to the top of the feed
	recalledRecords = [];
	recordsInFeed = [];

	provenanceNoRecord.forEach(record => {
		if (!Object.is(record.record.tags, undefined) && Array.from(record.record.tags).includes("recall")) {
		    recalledRecords.push(record);
		} else {
		    recordsInFeed.push(record);
		}
	});

	// Hide recall checkbox if there's already a recalled record
	for (let record of this.provenance) {
		if (record.record.tags && (record.record.tags).includes("recall")) {
			this.hasRecalledRecord = true;
		}
	}

	// This functionality could be pushed into a component...
	this.hasPublicKey = (deviceRecord.publicKey ? true : false);

	// We will remove the publicKey, because although it is a child,
	// we have already rendered it.
	if (this.hasPublicKey) {
		const index = deviceRecord.children_key.indexOf(deviceRecord.publicKey, 0);
		if (index > -1) {
			deviceRecord.children_key.splice(index, 1);
		}
	}
	this.childKeys = getChildKeys(this.provenance);

	// If record now has a parent hide the "Add to Group" field
	if (recordHasParent(this.provenance)) {
		hiddenHasParent.value = true
	}

	// Add child key navigation if there are child keys
	if ((this.childKeys?.length > 0) || this.hasPublicKey) {
		headers = [
		{ id: "device-details", name: "Record details" },
		{ id: "priority-notices", name: "Priority notices" },
		{ id: "recent", name: "Most recent updates" },
		{ id: "device-creation", name: "Record creation" },
		{ id: "create-record", name: "Create new record entry" }
		];
		headers.push({ id: "child-keys", name: "Child keys" });
	}

	if (this.isCreating) {
		this.$snackbar.add({
		type: 'success',
		text: 'Successfully created the record'
		})
	}

	this.isCreating = false;
	this.isLoading = false;
	},
	clearModalEmailNotificationValues() {
      // Completely clear the values to prevent the modal from remounting
      this.autoToken = '';
      this.autoCode = '';
    }
}
};
</script>

<style scoped>
.history-container #device-details {
    margin: 20px auto;
    margin-bottom: 15px;
    position: relative;
}

.qr-code-wrapper {
    background-color: #4e3681;
    /* Purple outline */
    padding: 13px;
    padding-bottom: 7px;
    border-radius: 15px;
    box-shadow: 0 4px 10px rgba(0, 0, 0, 0.1);
    transform: scale(0.775);
    margin: -20px;
    margin-left: -40px;
    height: min-content;
}

.record-description {
    margin-right: 15px;
    max-width: 60%;
}

.details-container {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
}

/* .buttons-container */
.action-buttons {
  margin-bottom: 20px;
  display: flex;
  justify-content: space-between; /* gone */
  align-items: stretch; /* gone */
  gap: 16px; /* 12px */
  flex-wrap: wrap;
}

/* 
.buttons-container > :deep(.notify-btn) {
  margin-left: 0 !important;
  margin-top: 0 !important;
  flex: 1 1 300px;
  text-align: center;
  justify-content: center;
  align-items: center;
}

.buttons-container :deep(.buttons-container) {
    flex: 1 1 300px !important;
    width: 100% !important;
    margin-top: 0 !important;
    margin-bottom: 0 !important;
	margin-right: 0;
}

.buttons-container :deep(.share-btn) {
    width: 100%;
} */

.action-buttons :deep(.buttons-container) {
    flex: 1 1 0 !important;
    width: 100% !important;
    margin-top: 20px !important;
    margin-bottom: 0 !important;
    margin-right: 0 !important;
}

.action-buttons :deep(.share-btn) {
    width: 100%;
}


.notif-btn,
.download-btn {
  flex: 1 1 0;
  margin-top: 20px;
}

.btn-primary {
    background-color: #4E3681;
    color: #FFFFFF;
}

.btn-secondary {
    background-color: #CCECFD;
    color: #1E2019;
}

.btn-primary:hover {
    background-color: #322253;
}

.btn-secondary:hover {
    background-color: #e6f6ff;
    color: #1E2019;
}

.descr-container {
    word-wrap: break-word !important;
}

#history-page,
#loading-screen {
    width: 100%;
}

@media (max-width: 995px) {
.record-description {
	max-width: 100%;
}
}

/* Wrap buttons once screen gets below a certain size */
@media (max-width: 1140px) {
  .notif-btn,
  .download-btn
  {
    flex: 1 1 100%;
  }

  .action-buttons :deep(.buttons-container) {
    flex: 1 1 100% !important;
  }
}

#item-link {
    text-decoration: none;
    cursor: pointer;
}

.download-button {
    display: inline-block;
    margin-top: 15px;
    padding: 10px 20px;
    color: #333;
    font-size: 14px;
    font-weight: bold;
    text-align: center;
    text-decoration: none;
    border: none;
    border-radius: 8px;
    cursor: pointer;
    box-shadow: 0 2px 5px rgba(0, 0, 0, 0.1);
}

.menu-spacing {
    padding-top: 34px;
}

.provenance {
    white-space: pre-line;
}

a:link,
a:visited {
    text-decoration: none;
}

#item>a {
    padding-left: 20px;
    box-decoration-break: clone;
}

#item>a:hover {
    padding-left: 20px;
    font-weight: bold;
}

.active>a {
    padding-left: 20px;
    font-weight: bold;
}

#jump-to-mobile[aria-expanded="true"] {
#toggle-down {
    display: inline-block;
}

#toggle-right {
	display: none;
}
}

#jump-to-mobile[aria-expanded="false"] {
#toggle-down {
	display: none;
}

#toggle-right {
	display: inline-block;
}
}

.error-container {
    text-align: center;
    margin: 70px auto;
    max-width: 655px;
    padding: 20px;
}

.error-title {
    text-align: left;
    font-family: 'Poppins', sans-serif;
    font-weight: 600;
    font-size: 48px;
    line-height: 150%;
    margin-bottom: 10px;
    color: #322253;
    text-align: left;
}

.error-subtitle {
    font-family: 'Poppins', sans-serif;
    font-weight: 500;
    font-size: 40px;
    line-height: 60px;
    margin-bottom: 20px;
    color: #1E2019;
    /* Dark text color */
    text-align: left;
}

.error-description {
    font-family: 'Poppins', sans-serif;
    font-weight: 400;
    font-size: 20px;
    line-height: 30px;
    margin-bottom: 30px;
    color: #1E2019;
    text-align: left;
}

.error-email {
    font-family: 'Poppins', sans-serif;
    font-size: 20px;
    line-height: 30px;
    color: #4e3681;
    text-decoration: underline !important;
}

.error-buttons {
    display: flex;
    justify-content: space-between;
    gap: 20px;
    margin-top: 20px;
}

.error-button {
    width: 48% !important;
}

.btn {
  box-sizing: border-box;
  height: 66px;
  padding: 18px 22px;
  /*     margin: 5px;*/
  border-radius: 10px;
  font-family: 'Poppins', sans-serif;
  font-size: 20px;
  font-weight: 400;
  text-align: center;
  cursor: pointer;
  border: none;
}

/* Dark mode version*/
lightDarkResponsiveText {
	color: #FFFFFF;
}

@media (prefers-color-scheme: dark) {
body {
	background-color: #1E2019 !important;
}

.error-subtitle,
.error-description {
	color: white;
}

.error-title,
.error-email {
	color: #ccecfd;
}

.deviceKey-history {
	background-color: #1E2019;
}

#loading-screen {
	background-color: #1E2019;
	color: white;
}

h1 {
	color: #CCECFD;
}

.device-name {
	color: #CCECFD;
}

.rec,
#priority-notices,
.jump-sec,
.jump-sec:hover .jump-sec:active {
	color: #FFFFFF;
}

#desc {
	color: #FFFFFF;
}

.dropdown-menu {
	background-color: #1E2019;
}

.nav-line {
	border-bottom: 2px solid #CCECFD;
}

.scroll {
	border-left: 2px solid #CCECFD;
}

.active>a {
	border-left: 3px solid #CCECFD;
}

.h,
.h-mobile {
	color: white;
}

.view-history {
	background-color: #CCECFD;
	border: #CCECFD;
	color: black;
}

  .download-btn {
    background-color: #1E2019;
    border: 2px solid #FFFFFF;
    color: white;
  }

  .notif-btn {
    background-color: #1E2019;
    border: 2px solid #FFFFFF;
    color: white;
  }

.share-btn {
	background-color: #1E2019;
	border: 2px solid #FFFFFF;
	color: white;
}

  .download-btn:hover {
    background-color: white;
    color: black;
  }

  .notif-btn:hover {
    background-color: white;
    color: black;
  }

.btn-secondary {
	background-color: #1E2019;
	border: 2px solid #FFFFFF;
	color: white;
}

.btn-secondary:hover {
	background-color: white;
	color: black;
}

.banner-link {
	color: #CCECFD;
}
}

/* Light mode version*/
lightDarkResponsiveText {
	color: #4E3681;
}

@media (prefers-color-scheme: light) {
.deviceKey-history {
	background-color: #FFFFFF;
}

h1 {
	color: #4E3681;
}

.device-name {
	color: #4E3681;
}

.rec,
#priority-notices,
.jump-sec {
	color: #1E2019;
}

.dropdown-menu {
	background-color: #F1F5F9;
}

.nav-line {
	border-bottom: 2px solid #4E3681;
}

.scroll {
	border-left: 2px solid #4E3681;
}

.active>a {
	border-left: 3px solid #4e3681;
}

.h,
.h-mobile {
	color: black;
}

#desc {
	color: #1E2019;
}

.view-history {
	background-color: #4e3681;
	border: #4e3681;
	color: white;
}

.download-btn {
	background-color: #CCECFD;
	border: #CCECFD;
	color: black;
}

.download-btn:hover {
	background-color: #e6f6ff !important;
}

.notif-btn {
  background-color: #CCECFD;
  border: #CCECFD;
  color: black;
}

.notif-btn:hover {
  background-color: #e6f6ff !important;
}

.banner-link {
	color: #4E3681;
}
}
</style>
