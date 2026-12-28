# Overview of Offline Mode

We’ve implemented our offline mode by having a worker constantly running in the background of our site. Every 5 seconds it checks if the queue stash (where we store records created offline) is empty. If it’s not, the worker then checks if we’re online by attempting to create the queued record. If a record fails to post due to being offline we go back to waiting, otherwise we move the request to either the failed or fulfilled stash depending on whether or not the record was created successfully.

After posting the record the worker attempts to validate that it exists by retrieving it. If a record is posted successfully but the worker goes offline before the record is verified, then the record is moved from the queue to the unverified stash. The worker will check if the unverified stash is empty, and if it's not then it attempts to validate the record.

postProvenance adds records that fail to create while offline to the queue stash for our worker to create later. See the bottom of this README for a diagram of how postProvenance and the worker function.

## localStorage

localStorage is a way for us to store data that persists between pages/instances of the site. Here we store all of the records created offline in four stashes (which all have the same layout):
- **queue stash (gdt-stash-queued):** stores records to create once back online (FIFO, we added new records to the end of the stash and remove from the beginning)
  - queue stash layout: [{“key”: key, “data”: record, "timestamp": time-stashed}, ...]
 
- **unverified stash (gdt-stash-unverified):** stores records that were posted but went offline before being verified. Records remain in this stash until the user goes back online so they can be verified in the confirmRequestFulfilled function (FIFO, we added new records to the end of the stash and remove from the beginning)
  - unverified stash layout: [{“key”: key, “data”: record, "timestamp": time-stashed}, ...]

- **failed stash (gdt-stash-failed):** stores records that failed to create from the queue
  - failed stash layout: [{“key”: key, “data”: record, "timestamp": time-stashed}, ...]

- **fulfilled stash (gdt-stash-fulfilled):** stores records successfully created from the queue
  - fulfilled stash layout: [{“key”: key, “data”: record, "timestamp": time-stashed}, ...]

We have a few other variables that we store in localStorage as well:
- **workerIsActive (gdt-offline-worker-active):** a boolean that tells us whether or not a worker is already running (this is to prevent multiple workers from running on the same device)
- **Keep online banners off (onlineBannersDismissed):** a variable to keep online banners off after the dismiss 'x' is clicked in case the user refreshes the page or closes then opens the application. It is either set to 'true' or 'false'.
  - 'true' means the online banners have been dismissed and should not reappear until going offline then online again
  - 'false' means the online banners should be shown, so long as there are records in a stash and the user is online

## sessionStorage

sessionStorage is similar to localStorage, however unlike localStorage, sessionStorage only exists so long as the page is open. For offline mode we use this feature to send individual records between pages. Currently its main use is the "edit submission" button on the offline edits page, which takes users back to the create page and autofills the stored information. We use a few variables to do this:
- **gdt-redirect-record:** a string version of the record from the stash
- **gdt-redirect-isGroup:** a boolean (converted to a string for storage) that tracks whether the record is a group or not
- **gdt-redirect-key:** the device key from the stash

## Functions for Offline Mode

Offline mode has a couple of functions that allow it to work:
- **offlineQueueConsumerWorker:** Our worker function, constantly running in the background to try and create records from the queue
- **stashOfflineRequest/removeOfflineRequest:** add/remove requests from stash (works for all 4 stashes)
- **getFirstStashItem/removeFirstStashItem:** add/remove _first_ request from stash (works for all 4 stashes)
- **confirmRequestFulfilled:** calls getProvenance on a key and confirms the new record/entry exists by checking the entire provenance for the queued record/entry (compares offlineTimestamps to avoid false positives, see Variables section below).
- **displayInSnackbar:** display success snackbar to the frontend
- **getProvenanceOffline:** gets stashed provenance records and compiles them for the history page's offline mode to display

### Online/Offline Banners
When there is no network connection, offline banners will display on the page the user is on and all pages associated with offline mode, warning them about the lack of network connection. Once there is a network connection and the following criteria are met, the online banners will appear notifying the user of an active network connection: if there is at least one record in any of the stashes (failed, queued, unverified, or fulfilled), the detectOffline function returns a network connection (offline = false), and the 'onlineBannersDismissed' localstorage variable returns the string 'false'. The online banners will only appear when all of these conditions are true.

To dismiss the online banners go to the Offline Edits page (/offline-edits) and either click the 'x' on the online banner or click the 'Download entries as CSV' button.

### Plugins/Composables
To run offline functions in the background, we use a combination of plugins and composables. A plugin runs when the site first loads (and is good for functions we want running all the time) while a composable runs only when imported and called (good for reducing the number of function calls to our backend). Plugins and composables are stored in /frontend/plugins and /frontend/composables respectively.

- **offlineWorker Plugin:** A plugin that attempts to start the offline worker whenever the site is opened. Only happens when the site opens, it is not called when navigating between pages.

- **detectOffline Composable:** A composable that listens for any changes in connection and reports back (used to turn on things like offline and online banners). When the listener reports online we also attempt to ping our backend (getConnectionStatus endpoint) every 30 seconds to make sure we actually have a connection instead of a false positive.

## Variables for Offline Mode

Offline mode adds a few new variables that allow it to work:
- **offlineModeFeatureFlag:** Feature flag to turn ON/OFF Offline Mode features while in development (false == features disabled). If we’re not on prod, azureFuncs will automatically set this variable to true.

- **offlineTimestamp:** A number variable attached to all records, which tracks when a record was put into the queue. If a record was created online then this value is simply null. offlineTimestamp is used in confirmRequestFulfilled to tell apart identical records/entries so we can confirm that a record/entry was really created and is not just a duplicate. This variable is used in the backend's httpTrigger.ts file.

## Endpoints for Offline Mode

- **getConnectionStatus:** A new endpoint that simply returns status 200. If a user is not online and tries to reach this endpoint they’ll get an error. This is pinged in our detectOffline composable to confirm that a user does have a connection.

## Our Diagrams

Below are a couple of diagrams to help visualize how offline mode works.

### PostProvenance
If a record fails to create while offline then it's added to the queue stash.
![postProvenance Diagram](../public/offline_postProvenance.png "postProvenance")

### Offline Worker
Constantly runs in the background attempting to create any records added to the queue stash.
![Offline Worker Diagram](../public/offline_worker.png "offlineQueueConsumerWorker")