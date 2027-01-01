// azureFuncs.ts -- Azure Functions
// Copyright (C) 2024 GOSQAS Team
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as
// published by the Free Software Foundation, either version 3 of the
// License, or (at your option) any later version.

// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.

// You should have received a copy of the GNU Affero General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

import { validateKey } from "~/utils/commonUtils/keyFuncs";

// Feature flag to turn ON/OFF Offline Mode features while in development (false == features disabled)
export var offlineModeFeatureFlag = false;
export function updateOfflineFeatureFlag(featuresEnabled: boolean) {
    // Set the offline feature flag from other files
    offlineModeFeatureFlag = featuresEnabled;
}

// method takes the base58 encoded device key
export async function getProvenance(deviceKey: string) {
    try {
        if (!validateKey(deviceKey)) {
            throw new Error("Bad key provided");
        }
        
        const baseUrl = useRuntimeConfig().public.baseUrl;
        const fullUrl = baseUrl + "/provenance/" + deviceKey;

        try {
            let response = await fetchUrl(fullUrl);
            return await response.json();
        } catch (error) {
            throw error;
        }
    } catch (error) {
        // If we're offline and the provenance is stashed then return the stashed provenance
        if (offlineModeFeatureFlag && error && error.toString().includes("Could not connect")) {
            let offlineProvenance = getProvenanceOffline(deviceKey);
            if (offlineProvenance.length > 0) {
                return offlineProvenance;
            }
        }

        console.log(`Key not found: ${deviceKey}.`);
        console.log(error);
        throw error;
    }
}

export async function getAttachment(baseUrl: string, deviceKey: string, attachmentID: string) {
    try {
        if (!validateKey(deviceKey)) {
            throw new Error("Bad key provided.");
        }

        const response = await fetch(`${baseUrl}/attachment/${deviceKey}/${attachmentID}`, {
           method: "GET",
        });

        const blob = await response.blob();

        // Check for the attachment name
        let fileName = response.headers.get('Attachment-Name');
        if (fileName) {
            try {
                fileName = decodeURIComponent(fileName);
            } catch {
                fileName = null; // use the attachment name instead
            }
        }

        // If the header is not present, fetch the attachment name
        if(!fileName) {
            // Fetch the attachment name
            const nameResponse = await fetch(`${baseUrl}/attachment/${deviceKey}/${attachmentID}/name`, {
                method: "GET",
            });
            fileName = await nameResponse.text();
        }
        return { blob, fileName };
    } catch (error) {
        console.error('Error occurred during getAttachment request:', error);
        throw error; // re-throw the error if you want to handle it further up the call stack
    }      
}

export async function postProvenance(deviceKey: string, record: any, attachments: readonly File[]) {
    if (!validateKey(deviceKey)) {
        throw new Error("Bad key provided.");
    }

    const baseUrl = useRuntimeConfig().public.baseUrl;
    const formData = new FormData();
    formData.append("provenanceRecord", JSON.stringify(record));
    for (const blob of attachments) {
        formData.append(blob.name, blob);
    }
    
    const fullUrl = baseUrl + "/provenance/" + deviceKey;
    try {
        let response = await fetchUrl(fullUrl, formData);
        return await response.json() as { record: string, attachments?: string[] };
    } catch (error) {
        // If we're offline stash the record to create later
        if (offlineModeFeatureFlag && error && error.toString().includes("Could not connect")) {
            stashOfflineRequest(deviceKey, "gdt-stash-queued", record);
            throw new Error('Status 202: User is offline but the record has been stashed');
        }
        throw error;
    }
}

export async function notifySubscribers(deviceKey: string, record: any) {
    const baseUrl = useRuntimeConfig().public.baseUrl;
    const formData = new FormData();
    formData.append("provenanceRecord", JSON.stringify(record));

    const response = await fetch(`${baseUrl}/notifySubscribers/${deviceKey}`, {
        method: 'POST',
        body: formData
    });

    if (response.status != 200 && response.status != 204) {
        throw new Error('notifySubscribers: Failed to notify all subscribers')
    }

    return response;
}

export async function postEmail(email: string) {
    const baseUrl = useRuntimeConfig().public.baseUrl;
    const formData = new FormData();
    formData.append("email", email);

                                            // backend urls are converted to all lowercase on deployment
    const response = await fetch(`${baseUrl}/feedbackvolunteer`, {
        method: 'POST',
        body: formData,
    });
    if (response.status != 200) {
        throw new Error('postEmail: Failed to save email address')
    }
}

//TODO: update function call parameters in createDevice.vue, createContainer.vue, and test/postNotificationEmail.spec.ts
//TODO: find file with field for already created record

export async function removeNotificationEmail(deviceKey: string, emailID: string) {
    if (!validateKey(deviceKey)) {
        throw new Error("Bad key provided.");
    }
    if (!emailID || typeof emailID !== 'string') {
        throw new Error("Bad emailID provided.");
    }

    const baseUrl = useRuntimeConfig().public.baseUrl;
    
    const payload = {
        id: emailID,
        recordKey: deviceKey,
    };

    // match backend json format 
    const response = await fetch(`${baseUrl}/notificationUnsubscribe`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
    });

    if (response.status !== 200) {
        let errorMessage = 'removeNotificationEmail: Failed to remove email';
        // Identify specific error message so we can know what went wrong.
        try {
            const responseData = await response.json();
            if (responseData.error) {
                errorMessage = `removeNotificationEmail: ${responseData.error}`;
            } else if (responseData.message) {
                errorMessage = `removeNotificationEmail: ${responseData.message}`;
            }
        } catch (e) {
            errorMessage = `removeNotificationEmail: ${response.status} ${response.statusText}`;
        }
        throw new Error(errorMessage);
    }
}

export async function getStatistics() {
    const baseUrl = useRuntimeConfig().public.baseUrl;
    const response = await fetch(`${baseUrl}/statistics`, {
        method: "GET",
    });
    
    return await response.json() as { 
        records: { record: string, timestamp: number }[];
        totalRecords: number;
        totalDevices: number;
    };
}

export async function getServerResponseStats() {
    const baseUrl = useRuntimeConfig().public.baseUrl;
    const response = await fetch(`${baseUrl}/stats/serverResponse`, {
        method: "GET",
    });
    
    return await response.json();
}

export async function getServerResponseTimeSeries(): Promise<{
    points: { x: number; y: number; requestCount?: number }[];
    updatedAt: string | null;
}> {
    const baseUrl = useRuntimeConfig().public.baseUrl;
    const response = await fetch(`${baseUrl}/stats/serverResponseTime`, {
        method: "GET",
    });

    if (!response.ok) {
        throw new Error('Unable to load server response time data', { cause: response.status });
    }

    const data = await response.json();
    if (!data || !Array.isArray(data.points)) {
        throw new Error('Unexpected server response time data format', { cause: 500 });
    }

    return { points: data.points, updatedAt: data.updatedAt ?? null };
}

async function fetchUrl(url: string, formData?: FormData) {
    let response = undefined;
    const MAX_RETRIES = 3;

    for (let i = 1; i <= MAX_RETRIES; i++) {
        try {
            if (typeof formData !== 'undefined') {
                response = await fetch(`${url}`, {
                    method: "POST",
                    body: formData,
                });
            } else {
                response = await fetch(`${url}`, {
                    method: "GET"
                });
            }

            if (response !== undefined && response.status == 200) {
                return response;
            }
        } catch (e) {
            console.log("Fetch attempt failed: " + e);
        }
    }

    if (response !== undefined && response.status !== 200 && response.status !== 429) {
        console.log(`Failed to post provenance: ${response.status} ${response.statusText}`)
        throw new Error(response.status + " " + response.statusText)
    } else if(response && response.status == 429) {
        throw new Error("We are experiencing a high volume of requests. Please try again later.")
    } else {
        throw new Error(`Could not connect to the server, check your internet connection and try again`);
    }
}

/**
 * @param options Optional. If omitted, fetch makes a GET request. Callers can set the method, headers, and body.
 * @param statusMessages Optional. Map of HTTP status codes to custom error messages.
 */
export async function fetchUrlWithErrorHandling(
    url: string,
    options?: RequestInit,
    statusMessages?: Readonly<Record<number, string>>
): Promise<Response> {
    let response: Response;

    try {
        // Supports any HTTP method accepted by fetch. Without options, fetch defaults to GET.
        response = await fetch(url, options);
    } catch {
        throw new Error("Could not connect to the server, check your internet connection and try again");
    }

    if (response.ok) {
        return response;
    }

    let errorMessage = `Request failed with status ${response.status}`;
    if (response.statusText) {
        errorMessage = `${response.status} ${response.statusText}`;
    }

    // Example of statusMessages: { 429: "We are experiencing a high volume of requests." }
    const statusErrorMessage = statusMessages?.[response.status];
    if (statusErrorMessage !== undefined) {
        errorMessage = statusErrorMessage;
    }

    throw new Error(errorMessage);
}

export async function offlineQueueConsumerWorker() {
    // Wait for other instances of the worker to close
    await new Promise((r) => setTimeout(r, 15000));

    const baseUrl = useRuntimeConfig().public.baseUrl;
    let deviceKey;
    let record;
    let offlineTimestamp;
    let workerIsActive = localStorage.getItem('gdt-offline-worker-active') || 'false';

    if (workerIsActive == 'true') {
        return;
    } else {
        localStorage.setItem('gdt-offline-worker-active', 'true');
        workerIsActive = 'true';
    }

    while (workerIsActive == 'true') {
        let response;
        
        // If a new instance of the worker was opened close this one
        workerIsActive = localStorage.getItem('gdt-offline-worker-active') || 'false';

        // 1. If there are requests in the unverified stash (record was posted but went offline before validation) grab the first one and attempt to verify it
        try {
            let unverifiedStash = localStorage.getItem("gdt-stash-unverified") || "[]";
            let requestToValidate = JSON.parse(unverifiedStash)[0];

            if (requestToValidate) {
                // Attempt to get the unverified request to confirm it posted successfully
                deviceKey = requestToValidate["key"];
                record = requestToValidate["data"];
                offlineTimestamp = requestToValidate["timestamp"];
                const requestExists = await confirmRequestFulfilled(deviceKey, record, offlineTimestamp);
                
                // If confirmRequestFulfilled returns false then the record was not found in our backend
                // and should be moved to the failed stash
                if (requestExists) {
                    stashOfflineRequest(deviceKey, "gdt-stash-fulfilled", record);
                } else {
                    stashOfflineRequest(deviceKey, "gdt-stash-failed", record);
                }
                removeFirstStashItem("gdt-stash-unverified");
            }
        } catch (error) {
            if (error && error.toString().includes("Could not connect")) {
                // If we're offline leave the request in the unverified stash and sleep for 5 seconds
                await new Promise((r) => setTimeout(r, 5000));
                continue;
            } else {
                // If we're online move the request to the failed stash
                stashOfflineRequest(deviceKey, "gdt-stash-failed", record);
                removeFirstStashItem("gdt-stash-unverified");
            }
        }

        // 2. If there are requests in the queued stash grab the first one and attempt to post it, otherwise sleep for 5 seconds
        try {
            let queuedRequest = getFirstStashItem("gdt-stash-queued");
            if (!queuedRequest) {
                await new Promise((r) => setTimeout(r, 5000));
                continue;
            }

            // Attempt to post the queued request
            deviceKey = queuedRequest["key"];
            record = queuedRequest["data"];
            offlineTimestamp = queuedRequest["timestamp"];
            const fullUrl = baseUrl + "/provenance/" + deviceKey;
            const formData = new FormData();
            formData.append("provenanceRecord", JSON.stringify(record));
            formData.append("offlineTimestamp", offlineTimestamp || "");
            response = await fetchUrl(fullUrl, formData);
            
            // Attempt to get the request to confirm it posted successfully
            const requestExists = await confirmRequestFulfilled(deviceKey, record, offlineTimestamp);
            if (requestExists) {
                stashOfflineRequest(deviceKey, "gdt-stash-fulfilled", record);
            } else {
                stashOfflineRequest(deviceKey, "gdt-stash-failed", record);
            }
            removeFirstStashItem("gdt-stash-queued");

        } catch (error) {
            if (!response && error && error.toString().includes("Could not connect")) {
                // If we're offline and post did not succeed, leave the request in the queue
                await new Promise((r) => setTimeout(r, 5000));
            } else if (response && error && error.toString().includes("Could not connect")) {
                // If we're offline and post did succeed, move queued record to unverified stash to validate later
                stashOfflineRequest(deviceKey, "gdt-stash-unverified", record);
                removeFirstStashItem("gdt-stash-queued");
            } else {
                // If we're online, move the request to failed
                stashOfflineRequest(deviceKey, "gdt-stash-failed", record);
                removeFirstStashItem("gdt-stash-queued");
            }
        }
    }
}

export function stashOfflineRequest(currentKey: string, stashName: string, record: object) {
    // Function to stash an offline request (works for queued, unverified, fulfilled, and failed stashes)
    try {
        let requests = [];
        let stash = localStorage.getItem(stashName) || "[]";
        let existingRequests;
        const timestamp = new Date().getTime();

        // Get the previous requests from the stash
        existingRequests = JSON.parse(stash);

        // Get the existing stashed requests, skip the loop if there are none
        if (JSON.stringify(existingRequests) !== "[]" && JSON.stringify(existingRequests) !== '["[]"]') {
            for (let storedRequest of existingRequests) {
                // If both the data and the key are the same as an existing record in the stash, exit without updating the stash
                if (record && (JSON.stringify(storedRequest["data"]) == JSON.stringify(record) 
                    && storedRequest["key"] == currentKey)) {
                    return;
                }

                requests.push(storedRequest);
            }
        }

        // Add the new request and set the new stash value
        requests.push({"key": currentKey, "data": record, "timestamp": timestamp});
        localStorage.setItem(stashName, JSON.stringify(requests));

    } catch (error) {
        console.log("Failed to Stash: " + error);
        throw error;
    }
}

export function removeOfflineRequest(currentRequest: any, stashName: string) {
    // Function to remove an offline request from the stash (works for queued, unverified, fulfilled, and failed stashes)
    try {
        let requests = [];
        let stash = localStorage.getItem(stashName) || "[]";
        let existingRequests;

        // Get the previous requests from the stash
        existingRequests = JSON.parse(stash);

        // If there are no previous requests exit the function (nothing to remove)
        if (JSON.stringify(existingRequests) == "[]" || JSON.stringify(existingRequests) == '["[]"]') {
            return;
        }

        // Remove request from the stash
        for (let i = 0; i < existingRequests.length; i++) {
            let requestKey = existingRequests[i]["key"];
            let requestData = existingRequests[i]["data"];
            let requestTimestamp = existingRequests[i]["timestamp"];

            // Add back all requests except the one we're removing
            if (requestKey != currentRequest["key"] || JSON.stringify(requestData) != JSON.stringify(currentRequest["data"]) || requestTimestamp != currentRequest["timestamp"]) {
                requests.push(existingRequests[i]);
            }
        }
        localStorage.setItem(stashName, JSON.stringify(requests))

    } catch (error) {
        console.log("Failed to Remove from Stash: " + error);
        throw error;
    }
}

export function getFirstStashItem(stashName: string) {
    // Get the first request from the stash and return it
    try {
        let stash = localStorage.getItem(stashName) || "[]";
        let existingRequests = JSON.parse(stash);
        return existingRequests[0];

    } catch (error) {
        console.log(`Failed to Return First Item from the Stash:`, error);
        throw error;
    }
}

export function removeFirstStashItem(stashName: string) {
    // Get the first request from the stash and remove it
    try {
        let stash = localStorage.getItem(stashName) || "[]";
        let existingRequests = JSON.parse(stash);
        
        const index = existingRequests.indexOf(existingRequests[0]);
        if (index > -1) {
            existingRequests.splice(index, 1);
        }

        localStorage.setItem(stashName, JSON.stringify(existingRequests))

    } catch (error) {
        console.log(`Failed to Remove First Item from the Stash`, error);
        throw error;
    }
}

export async function confirmRequestFulfilled(recordKey: string, record: any, timestamp: number): Promise<boolean> {
    try {
        // Get the request from the backend (calling fetch rather than getProv to avoid getProv returning stashed records)
        const baseUrl = useRuntimeConfig().public.baseUrl;
        const fullUrl = baseUrl + "/provenance/" + recordKey;
        let response = await fetchUrl(fullUrl);
        let provenance = await response.json();

        // Compare the stashed record to every record in the provenance to confirm it was successfully created
        for (let provRecord of provenance) {
            if (JSON.stringify(provRecord.record) == JSON.stringify(record) && provRecord.offlineTimestamp == timestamp) {
                return true;
            }
        }

        return false;

    } catch(error) {
        throw error;
    }
}

export function getProvenanceOffline(deviceKey: string) {
    // Check all stashes and see if provenance records of the given key are stored
    const stashes = ["gdt-stash-queued", "gdt-stash-fulfilled", "gdt-stash-failed"];
    let records = new Array<{record: any} & { attachments: string[], timestamp: number }>();

    try {
        for (let stash of stashes) {
            let stashedProvenances = JSON.parse(localStorage.getItem(stash) || '[]');

            for (let i = 0; i < stashedProvenances.length; i++) {
                // If a provenance record we're looking for is stashed then add it to our records to return
                if (stashedProvenances[i]["key"] == deviceKey) {
                    records.push({ "record": stashedProvenances[i]["data"], "attachments": [], "timestamp": stashedProvenances[i]["timestamp"] })
                }
            }
        }

        records.sort((a, b) => b["timestamp"] - a["timestamp"])
        return records;

    } catch (error) {
        console.log("Failed to Retrieve Provenance History from Stash: " + error);
        throw error;
    }
}

export async function postNotificationEmail(email:string, recordKey: string, tags: string[] = []) {
    const baseUrl = useRuntimeConfig().public.baseUrl;
    const response = await fetchUrlWithErrorHandling(
        `${baseUrl}/notificationSubscription`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, recordKey, tags }),
        },
        {
            429: "We are experiencing a high volume of requests. Please try again later.",
            500: "We could not send the verification email. Please try again later.",
        }
    );

    console.log('postNotificationEmail status:', response.status);

    const data = await response.json();
    return data.token as string;
}

export async function postVerifyCode(token: string, code: string) {
    const baseUrl = useRuntimeConfig().public.baseUrl;
    const response = await fetch(`${baseUrl}/verifycode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, code }),
    });
    if (response.status != 200) {
        throw new Error('postVerifyCode: Failed to verify code')
    }

    const data = await response.json();
    return data.recordKey as string;

}

export async function getPendingVerification(token: string) {
    const baseUrl = useRuntimeConfig().public.baseUrl;
    const response = await fetch(`${baseUrl}/pendingverification?token=${token}`, {
        method: 'GET',
    });
    // if (response.status != 200) {
    //     throw new Error('getPendingVerfication: invalid or expired token')
    // }
    if (response.status === 404) return null;
    const data = await response.json();
    return data.recordKey as string ?? null;
}

export async function postResendCode(token: string) {
    const baseUrl = useRuntimeConfig().public.baseUrl;
    const response = await fetch(`${baseUrl}/resendcode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
    });
    if (response.status !== 200) {
        throw new Error('postResendCode: Failed to resend code')
    }
}

export async function getBrowserStats() {
    
        const baseUrl = useRuntimeConfig().public.baseUrl;
        const response = await fetch(baseUrl + "/stats/browsers", {
            method: 'GET',
        });

        const stats = await response.text()
        if (!stats) throw new Error(`Empty response (status ${response.status})`)
    
    try {     
        return JSON.parse(stats);
    } catch (error) {
        throw new Error(`Server error (status ${response.status}): ${stats.slice(0, 200)}`)
    }
}

// NOTE: Temporarily commented out until v4
// export async function subscribeGroupToChildren(groupKey: string, childKey: string, tags: string[]) {
//     const baseUrl = useRuntimeConfig().public.baseUrl;
//     const response = await fetch(`${baseUrl}/subscribeGroupToChildren`, {
//         method: 'POST',
//         headers: { 'Content-Type': 'application/json' },
//         body: JSON.stringify({ groupKey, childKey, tags }),
//     });
//     if (response.status != 200) {
//         console.log("subscribeGroupToChildren Error:", response)
//         throw new Error('subscribeGroupToChildren: Failed to subscribe group emails to new children')
//     }
// }


export async function getRequestStats() {
    
        const baseUrl = useRuntimeConfig().public.baseUrl;
        const response = await fetch(baseUrl + "/stats/requests", {
            method: 'GET',
        });

        const stats = await response.text()
        if (!stats) throw new Error(`Empty response (status ${response.status})`)
    
    try {     
        return JSON.parse(stats);
    } catch (error) {
        throw new Error(`Server error (status ${response.status}): ${stats.slice(0, 200)}`)
    }
}

export async function getCountryStats() {
    
        const baseUrl = useRuntimeConfig().public.baseUrl;
        const response = await fetch(baseUrl + "/stats/country", {
            method: 'GET',
        });

        const stats = await response.text()
        if (!stats) throw new Error(`Empty response (status ${response.status})`)
    
    try {     
        return JSON.parse(stats);
    } catch (error) {
        throw new Error(`Server error (status ${response.status}): ${stats.slice(0, 200)}`)
    }
}

export async function getStateStats() {
    
        const baseUrl = useRuntimeConfig().public.baseUrl;
        const response = await fetch(baseUrl + "/stats/state", {
            method: 'GET',
        });

        const stats = await response.text()
        if (!stats) throw new Error(`Empty response (status ${response.status})`)
    
    try {     
        return JSON.parse(stats);
    } catch (error) {
        throw new Error(`Server error (status ${response.status}): ${stats.slice(0, 200)}`)
    }
}

export async function getCityStats() {
    
        const baseUrl = useRuntimeConfig().public.baseUrl;
        const response = await fetch(baseUrl + "/stats/city", {
            method: 'GET',
        });

        const stats = await response.text()
        if (!stats) throw new Error(`Empty response (status ${response.status})`)
    
    try {     
        return JSON.parse(stats);
    } catch (error) {
        throw new Error(`Server error (status ${response.status}): ${stats.slice(0, 200)}`)
    }
}
