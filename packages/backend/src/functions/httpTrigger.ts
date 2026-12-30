 // Working
import bs58 from 'bs58';
import JSON5 from 'json5';
import * as z from "zod";
import { webcrypto as crypto } from 'node:crypto';

// Azure
import { ClientSecretCredential } from "@azure/identity";
import { TableClient, AzureNamedKeyCredential } from '@azure/data-tables'
import { isImage, imageIsNotPermitted } from './azureContentModerationAPIUtils.js'
import { app, HttpRequest, HttpResponseInit, InvocationContext, Timer } from "@azure/functions";
import { RestError, BlockBlobClient, ContainerClient, StorageSharedKeyCredential } from "@azure/storage-blob";

// Local
import { sendEmail } from './sendEmail.js'
import { VERSION_INFO } from '../version.js';
import { usageStatsCache } from '../utils/statsCache.js';
import { makeEncodedDeviceKey } from '../utils/keyFuncs.js';
import { notifySubscribers, retrieveNotifEmails, subscribeToNotifications, unsubscribeFromNotifications, getExistingEmails, setupBlobClient } from './emailNotificationUtils.js';
import { mapData } from '../utils/mapData.js'

// To deploy this project from the command line, you need:
//  * Azure CLI : https://learn.microsoft.com/en-us/cli/azure/
//  * Azure Functions Core Tools: https://github.com/Azure/azure-functions-core-tools/blob/v4.x/README.md

// Once you've logged into Azure via 'az login' to an Azure account w/ PubInv permissions,
// you deploy this function project via this command:
//  > func azure functionapp publish gosqasbe

// Docs
// https://learn.microsoft.com/en-us/javascript/api/@azure/functions/httpresponseinit?view=azure-node-latest

/*=================  Setup  =================*/

let accountName; if (isEmpty(accountName = process.env["AZURE_STORAGE_ACCOUNT_NAME"])) {
    throw new Error('Env vars not set')
}
let accountKey; if (isEmpty(accountKey = process.env["AZURE_STORAGE_ACCOUNT_KEY"])) {
    throw new Error('Env vars not set')
} 

const baseUrl = accountName === "devstoreaccount1"
    ? `http://127.0.0.1:10000/devstoreaccount1`
    : `https://${accountName}.blob.core.windows.net`;

const cred = new StorageSharedKeyCredential(accountName, accountKey);
export const containerClient = new ContainerClient(`${baseUrl}/gosqas`, cred);

const MAX_ATTACHMENTS_LIMIT = 1000;
const MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024; // 5MB


/*==============  Interfaces  ============*/

interface ProvenanceRecord {
    record: any,
    attachments?: readonly string[],
}

interface DecryptedBlob {
    data: Uint8Array<ArrayBuffer>;
    contentType: string;
    timestamp: number;
    filename?: string;
}

interface NamedBlob {
    name?: string,
    blob: Blob,
}


/*============== Small Helper Functions (to be moved to forthcoming httpTriggerUtils.ts)  ============*/

function findDeviceIdFromName(blobName: string): string {
    // blobNames look like: 'gosqas/63f4b781c0688d83d40908ff368fefa6a2fa4cd470216fd83b3d7d4c642578c0/prov/1a771caa4b15a45ae97b13d7a336e1e9c9ec1c91c70f1dc8f7749440c0af8114'
    // where the id is that last part (before the last slash)
    return blobName.split("/", 4)[1];
}

function isEmpty(str) {
    return (!str || str.length === 0 );
}

async function sha256(data: NodeJS.BufferSource) {
    const buffer = await crypto.subtle.digest("SHA-256", data);
    return new Uint8Array(buffer);
}

export function toHex(data: Uint8Array<ArrayBuffer>): string {
    return Buffer.from(data).toString("hex");
}

export function fromHex(hex: string): Uint8Array {
    return new Uint8Array(Buffer.from(hex, 'hex'));
}

export function decodeKey(key: string): Uint8Array<ArrayBuffer> {
    const theKey = bs58.decode(key);

    switch (theKey.length) {
        case 16:
        case 24:
        case 32:
            return theKey as Uint8Array<ArrayBuffer>
        default:
            throw new Error(`Invalid Key Length ${theKey.length}`, { cause: 400 });
    }
}

export async function calculateDeviceID(key: string | Uint8Array<ArrayBuffer>): Promise<string> {
    // if key is a string, convert it to a buffer
    key = typeof key === 'string' ? decodeKey(key) : key;
    const hash = await sha256(key);
    return toHex(hash);
}

function fnv1(input: Uint8Array): bigint {
    const fnvOffset = 14695981039346656037n
    const fnvPrime = 1099511628211n
    let hash = fnvOffset;
    for (let i = 0; i < input.length; i++) {
        hash = BigInt.asUintN(64, hash * fnvPrime)
        hash ^= BigInt(input[i])
    }
    return hash;
}

function calculateLegacyDeviceID(key: string | Uint8Array): bigint {
    // if key is a string, convert it to a buffer
    key = typeof key === 'string' ? decodeKey(key) : key;
    return fnv1(key);
}

export async function encrypt(key: Uint8Array<ArrayBuffer>, data: NodeJS.BufferSource, salt?: Uint8Array<ArrayBuffer>): Promise<{ salt: Uint8Array; encryptedData: Uint8Array; }> {
    const $key = await crypto.subtle.importKey("raw", key.buffer, "AES-CBC", false, ['encrypt']);
    salt ??= crypto.getRandomValues(new Uint8Array(16));
    const encryptedData = await crypto.subtle.encrypt({ name: "AES-CBC", iv: salt }, $key, data);
    return { salt, encryptedData: new Uint8Array(encryptedData) };
}

export async function decrypt(key: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>, encryptedData: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
    const $key = await crypto.subtle.importKey("raw", key.buffer, "AES-CBC", false, ["decrypt"]);
    const result = await crypto.subtle.decrypt({ name: "AES-CBC", iv: salt }, $key, encryptedData);
    return new Uint8Array(result);
}

async function pathExists(containerClient: ContainerClient, path: string) {
    const iterResult = await containerClient.listBlobsFlat({ prefix: path }).next();
    if (iterResult.done) {
        return false;
    } else {
        return true;
    }
}

async function countExistingAttachments(
    containerClient: ContainerClient, 
    deviceID: string, 
    deviceKey: Uint8Array<ArrayBuffer>, 
    limit: number = MAX_ATTACHMENTS_LIMIT, 
    context: InvocationContext): Promise<number> 
{

    let count = 0;

    for await (const blob of containerClient.listBlobsFlat({ prefix: `prov/${deviceID}` })) {
        const blobClient = containerClient.getBlockBlobClient(blob.name);
        
        try {
            const { data } = await decryptBlob(blobClient, deviceKey, context);
            const json = new TextDecoder().decode(data);
            const prov = JSON.parse(json) as { attachments?: string[] };
            
            if (Array.isArray(prov.attachments)) {
                count += prov.attachments.length;
                if (count >= limit) {
                    return count; 
                }
            }
        } catch {
            continue;
        }
    }
    return count;
}

async function decryptBlob(client: BlockBlobClient, deviceKey: Uint8Array<ArrayBuffer>, context: InvocationContext): Promise<DecryptedBlob> {
    context.log("Entering decryptBlob()")
    const props = await client.getProperties();
    const salt = props.metadata?.["gdtsalt"];
    if (!salt) {
        context.error("Returning from decryptBlob() with error: Missing salt")
        throw new Error(`Missing Salt ${client.name}`, { cause: 500 });
    }
    const timestamp = parseInt(props.metadata?.["gdttimestamp"]);
    if (isNaN(timestamp) || !isFinite(timestamp)) {
        context.error("Returning from decryptBlob() with error: Invalid timestamp")
        throw new Error(`Invalid Timestamp ${client.name}`, { cause: 500 });
    }

    const buffer = await client.downloadToBuffer();
    const saltBuffer = fromHex(salt);
    const data = await decrypt(deviceKey, saltBuffer as Uint8Array<ArrayBuffer>, buffer as Uint8Array<ArrayBuffer>);
    const hash = props.metadata?.["gdthash"];
    if (hash) {
        if (!areEqual(fromHex(hash), await sha256(data))) {
            context.error("Returning from decryptBlob() with error: Invalid hash")
            throw new Error(`Invalid Hash ${client.name}`, { cause: 500 });
        }
    }

    const contentType = props.metadata?.["gdtcontenttype"];
    const encryptedName = props.metadata?.["gdtname"] ?? "";
    const encodedName = encryptedName.length > 0 ? await decrypt(deviceKey, saltBuffer as Uint8Array<ArrayBuffer>, fromHex(encryptedName) as Uint8Array<ArrayBuffer>) : undefined;
    const filename = encodedName ? new TextDecoder().decode(encodedName) : undefined;

    context.log("Returning successfully from decryptBlob()")
    return { data, contentType, timestamp, filename };

    function areEqual(first: Uint8Array, second: Uint8Array) {
        return first.length === second.length
            && first.every((value, index) => value === second[index]);
    }
}

export function deduplicateKeys(keys: string[]): string[] {
    return Array.from(new Set(keys))
}


/*============== Validation functions ============*/

// TODO: split up into two schemata or two functions: records and groups differ
export function validateRecordJSON(json: any, context) {
    /* --- Records post to the backend with:
     * 
     *  {
     *      "blobType":"deviceInitializer",
     *      "deviceName":"foo",              // Required from user
     *      "description":"bar",             // Required from user
     *      "tags":[],                       // It's our responsibility for the rest to be here.
     *      "children_key":"",
     *      "hasParent":false,
     *      "isPublicKey":false
     *  }
     *
     *  // Groups have, at least:
     *  {
     *      "blobType":"deviceInitializer",
     *      "deviceName":"foo",
     *      "description":"bar",
     *      "tags":[],"publicKey":"",
     *      "children_key":[],
     *      "children_name":[],
     *      "hasParent":false,
     *      "isPublicKey":false
     *  }
     *
     */

    const Valid = z.object({
        blobType: z.string().optional(),
        description: z.string(),
        deviceName: z.string(),
        tags: z.array(z.string()).optional(),
        children_key: z.union([z.string(), z.array(z.string())]),
        children_name: z.array(z.string()).optional(),  // Only groups may have children name
        hasParent: z.boolean().optional(),
        isPublicKey: z.boolean().optional()
    });

    try {
        Valid.parse(json);
        return true;
    } catch (e) {
        context.error("Format of JSON provided was invalid.")
        context.error(JSON.stringify(json))
        context.error(e.cause)
        context.error(e.message)
        return false;
    }
}

export function validateEntryJSON(json: any, context) {
    // Record entries only have blobType, description, childrenkeys, tags, and send to all children
    // Note: our frontend presently allows totally empty entries, so these all are truly optional
    // The goal is to ensure nothing outside of these items is passed
    const Valid = z.object({
        blobType: z.string().optional(),
        description: z.string().optional(),
        children_key: z.union([z.string(), z.array(z.string())]).optional(),
        tags: z.array(z.string()).optional(),
        send_to_all_children: z.boolean().optional()
    });

    try {
        Valid.parse(json);
        return true;
    } catch (e) {
        context.error("Format of JSON provided was invalid.")
        context.error(JSON.stringify(json))
        context.error(e.cause)
        context.error(e.message)
        return false;
    }
}


/* ===============================================================
   ============= Section 1 of 2: Time Triggers ===================
/* =============================================================== */

/*==============  Time Triggers, and Their Functions and Utilities  ============*/

/* ----- Functions invoked by time triggers ----- */

export async function livenessChecker(livenessTimer: Timer, context: InvocationContext) {

    const staging = 'https://red-stone-00f5d251e.5.azurestaticapps.net/'
    const production = 'https://blue-stone-05ede120f.5.azurestaticapps.net/'
    const frontendUrl = process.env['frontend_url']

    const stageResponse = await fetch(staging);
    const prodResponse = await fetch(production);

    // On dev and checking if production is down then send email stating prod is down
    if ((frontendUrl.includes('dev') || frontendUrl.includes('red')) && prodResponse.status != 200) {
        await livenessCheckEmailer('Important: Production Server Down', 'Production server is down!', context)
    }

    // On prod and checking if dev is down then send email staing dev is down
    if ((frontendUrl.includes('blue') || frontendUrl.includes('https://gosqas.org/')) && stageResponse.status !=200) {
        await livenessCheckEmailer('Important: Staging Server Down', 'Staging server is down!', context)
    }
}

async function endpointLivenessChecker(livenessTimer: any, context: InvocationContext) {
    const totalEndpoints = 22;
    const apiUrl = process.env["api_url"];
    const frontendUrl = process.env['frontend_url'];
    const testEmail = process.env["LIVENESS_CHECK_TEST_EMAIL"];
    let responses = [];
    let environment = "";
    let key = "";
    let attachmentID = "";
    let response: Response;

    if ((frontendUrl.includes('blue') || frontendUrl.includes('https://gosqas.org/'))) {
        environment = "Production";
        key = "WeKm1MtJDQd9VYsaCkrGhN";
        attachmentID = "d6594c4cc6cbf4c585e798ae1b9d05f14e1bd32197cc93e6b576681d92fcf7f0";
    } else if ((frontendUrl.includes('red') || frontendUrl.includes('dev'))) {
        environment = "Development";
        key = "LHqbxvinufVyxnd2ErwnpM";
        attachmentID = "25e54cce79774f7973ec7d3e609d5d3e0c9ca58936b6b00c7f9c16cbca06d6f5";
    } else {
        // If we're running locally skip the endpoint check (since email endpoints will always fail locally)
        return;
    }

    try {
        // Create groups/records for later tests
        const group = {
            deviceName: "Endpoint Test Group",
            description: "Testing our endpoints",
            tags: [],
            number_of_children: 1,
            hasPublicKey: true,
        };
        const record = {
            blobType: 'deviceInitializer',
            deviceName: "Endpoint Test Record",
            description: "Testing our endpoints",
            tags: [],
            children_key: '',
            hasParent: false,
            isPublicKey: false,
        }
        const recordEntry = {
            description: "Endpoint Test Entry",
            tags: []
        };

        let groupFormData = new FormData();
        groupFormData.append("provenanceRecord", JSON.stringify(group));
        let recordFormData = new FormData();
        recordFormData.append("provenanceRecord", JSON.stringify(record));
        let entryFormData = new FormData();
        entryFormData.append("provenanceRecord", JSON.stringify(recordEntry));

        /*===== Non-Email Endpoints =====*/
        // createRecord Endpoint Test (need to save the key for email testing so we're calling this endpoint separately)
        let keyToEmail = "";
        try {
            response = await fetchWithRetry(context, `${apiUrl}/createRecord`, recordFormData);
            keyToEmail = ((await response.json()).recordUrl).split('/');
            keyToEmail = keyToEmail[keyToEmail.length - 1];

            responses.push({"endpoint":"createRecord", "status": response.status});
        } catch (error) {
            responses.push({"endpoint":"createRecord", "status": error.cause ? error.cause.status || 500 : 500});
            throw new Error("createRecord Error:", error);
        }

        let endpointInfo: ({
            name: string;
            url: string;
            header?: HeadersInit;
            requestBody?: FormData | string;
        })[] = [
            {"name":"addEntry", "url":`/addEntry/${key}`, "requestBody": entryFormData},
            {"name":"createGroup", "url":`/createGroup`, "requestBody": groupFormData},
            {"name":"getAttachment", "url":`/attachment/${key}/${attachmentID}`},
            {"name":"getAttachmentName", "url":`/attachment/${key}/${attachmentID}/name`},
            {"name":"getBrowserStats", "url":`/stats/browsers`},
            {"name":"getNewDeviceKey", "url":`/getNewDeviceKey`},
            {"name":"getProvenance", "url":`/provenance/${key}`},
            {"name":"getProvenanceAlt", "url":`/getProvenance/${key}`},
            {"name":"getStatistics", "url":`/statistics`},
            {"name":"getVersion", "url":`/version`},
            {"name":"postProvenance", "url":`/provenance/${key}`, "requestBody": entryFormData},
            {"name":"sendToAllChildren", "url":`/provenance/sendToChildren/${key}`, "requestBody": entryFormData},
            {"name":"upgradeProvenance", "url":`/upgrade/${key}`},
            {"name":"recall", "url":`/recall/${keyToEmail}`, "requestBody": entryFormData}
        ];
        await testEndpoints(endpointInfo, responses, context);

        /*===== Email Endpoints =====*/
        // Various email endpoints
        let emailFormData = new FormData();
        emailFormData.append("email", testEmail);

        endpointInfo = [
            {"name":"postEmail", "url":`/feedbackVolunteer`, "requestBody": emailFormData},
            {"name":"notifySubscribers", "url":`/notifySubscribers/${keyToEmail}`, "requestBody": recordFormData},
        ];
        await testEndpoints(endpointInfo, responses, context);

        // Generate the token to subscribe our test email with (regular fetch to avoid multiple email failures)
        try {
            response = await fetch(`${apiUrl}/notificationSubscription`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ "email": testEmail, "recordKey": keyToEmail })
            });

            // The next email endpoints depend on this one, so if this failed do not attempt the others
            if (response.status !== 200) {
                throw new Error("postNotificationEmail failed to create a token", { cause: { status: response.status } });
            };
            
            responses.push({"endpoint":"postNotificationEmail", "status": response.status});
        } catch (error) {
            responses.push({"endpoint":"postNotificationEmail", "status": error.cause ? error.cause.status || 500 : 500});
            throw new Error("postNotificationEmail Error:", error);
        }

        const data = await response.json();
        const token = data.token as string;
        let code = "";

        endpointInfo = [{"name":"postResendCode", "url":`/resendCode`, "header":{'Content-Type': 'application/json'}, "requestBody": JSON.stringify({ token })}];
        await testEndpoints(endpointInfo, responses, context);

        // Get the verification code using the token
        const tableUrl = accountName === "devstoreaccount1"
            ? `http://127.0.0.1:10002/devstoreaccount1` 
            : `https://${accountName}.table.core.windows.net`;

        const credential = new AzureNamedKeyCredential(accountName, accountKey);
        const tableClient = new TableClient(tableUrl, 'PendingEmailVerifications', credential);
        const entities = tableClient.listEntities({
            queryOptions: { filter: `PartitionKey eq '${token}'` }
        });
        for await (const e of entities) {
            code = e.rowKey
            break;
        }

        // Validate the token and subscribe the test email to the record
        endpointInfo = [{"name":"getPendingVerification", "url":`/pendingVerification?token=${token}`}];
        await testEndpoints(endpointInfo, responses, context);

        try {
            response = await fetch(`${apiUrl}/verifyCode`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, code })
            });

            if (response.status !== 200) {
                throw new Error("postVerifyCode failed to validate a token/code", { cause: { status: response.status } });
            };

            responses.push({"endpoint":"postVerifyCode", "status": response.status});
        } catch (error) {
            responses.push({"endpoint":"postVerifyCode", "status": error.cause ? error.cause.status || 500 : 500});
            throw new Error("postVerifyCode Error:", error);
        }
        
        // Get the emailID to unsubscribe with
        let blobName: string;
        let blobClient: BlockBlobClient;
        try {
            [blobName, blobClient] = await setupBlobClient(containerClient, keyToEmail);
        } catch (error) {
            throw new Error("setupBlobClient failed in endpointLivelinessChecker:", error);
        }
        let [emailSet, emailIDSet] = await getExistingEmails(blobClient);

        const emailIndex = Array.from(emailSet).indexOf(testEmail);
        let emailID = "";
        if (emailIndex >= 0) {
            const existingEmailIDs = Array.from(emailIDSet);
            emailID = existingEmailIDs[emailIndex];
        }

        // Unsubscribe from email notifications
        endpointInfo = [{"name":"deleteNotificationEmail", "url":`/notificationUnsubscribe`, "header":{'Content-Type': 'application/json'}, "requestBody": JSON.stringify({ id: emailID, recordKey: keyToEmail })}];
        await testEndpoints(endpointInfo, responses, context);

    } catch (error) {
        context.error("endpointLivelinessChecker Error:", error)
    }

    // Loop through all our responses and send an email if any of them aren't 200 or if we didn't test all endpoints
    let allResponses = [];
    let failedResponses = [];
    for (const storedResponse of responses) {
        if (storedResponse.status !== 200) {
            failedResponses.push(storedResponse.endpoint);
        }
        allResponses.push(`${storedResponse.endpoint}: ${storedResponse.status}`);
    }

    if (failedResponses.length > 0 || responses.length < totalEndpoints) {
        const message = `<div>Endpoints ${failedResponses.join(', ')} are down on ${environment}. Note: Some endpoint tests might not have run due to earlier endpoint failures, see all statuses below.<br><br>${allResponses.join('<br>')}</div>`;
        await livenessCheckEmailer(`Important: Some Endpoints Are Down on ${environment}`, message, context);
    }
}

async function testEndpoints(endpointInfo: any[], responses: any[], context: InvocationContext) {
    const apiUrl = process.env["api_url"];
    for (const endpoint of endpointInfo) {
        try {
            let response = await fetchWithRetry(context, `${apiUrl}${endpoint["url"]}`, endpoint["requestBody"], endpoint["header"])
            // Allow status 204 (which means already subscribed/nothing to notify)
            if (response.status == 204) { responses.push({"endpoint": endpoint["name"], "status": 200}) }
            else { responses.push({"endpoint": endpoint["name"], "status": response.status}) };
        } catch (error) {
            responses.push({"endpoint": endpoint["name"], "status": error.cause ? error.cause.status || 500 : 500});
        }
    }
}

export async function livenessCheckEmailer(subject: string, message: string, context: InvocationContext) {
    const emails = process.env['LIVENESS_CHECK_EMAIL_RECIPIENTS'];

    try {
        for (const email of emails.split(',')) {
            const emailResponse = await sendEmail(
                process.env['SENDER_EMAIL'],
                email,
                subject,
                message,
                'GOSQAS DEVS',
                context
            )
            if (emailResponse.status === "Failed") {
                throw emailResponse
            }
        }
    }
    catch (error) {
        context.error(`livenessCheckEmailer Error: ${error}`);
        context.error(message);
    }
}

async function setStatisticsTotals() {
    await containerClient.createIfNotExists();
    const containerExists = await containerClient.exists();
    const blobName = `statistics/totals`

    // Get new total records, record entries, and attachments from containerClient
    let totalRecords = 0
    let totalAttachments = 0
    let totalDevices = 0
    let uniqueRecords = new Set<string>();

    if (containerExists) {
        for await (const blob of containerClient.listBlobsFlat()) {
            // Only count blobs that are records or legacy records, skip attachments
            if (blob.name.includes('prov/')) {
                totalRecords++
                uniqueRecords.add(findDeviceIdFromName(blob.name))
            } else if (!(blob.name.includes('statistics/'))) {
                totalAttachments++
            }
        }
    }

    totalDevices = uniqueRecords.size

    // Update the blob with our new values
    const payloadObj = { totalRecords: totalRecords, totalDevices: totalDevices, totalAttachments: totalAttachments};
    const data = JSON.stringify(payloadObj);

    const uploadOptions = {
        tier: "Cool",
        blobHTTPHeaders: {
            blobContentType: "application/json; charset=utf-8",
        },
    };

    try {
        await containerClient.uploadBlockBlob(
            blobName,
            data,
            data.length,
            uploadOptions
        )
    } catch(error) {
        const msg = error instanceof Error ? error.message : String(error);
    }
}


/* ----- Time Triggers ----- */

// Once per day update the total record, record entry, and attachment counts
app.timer('updateRecordCounts', {
    schedule: `0 0 * * *`,
    handler: setStatisticsTotals
})

app.timer('livenessChecker', {
    schedule: '0 0 * * * *', 
    handler: livenessChecker,
})

app.timer('endpointLivenessChecker', {
    schedule: `0 0 * * * *`,
    handler: endpointLivenessChecker
})

/*
// Timer trigger to refresh usage stats every hour, and on startup.
app.timer('refreshUsageStats', {
    schedule: '0 0 * * * *',
    runOnStartup: true,
    handler: (myTimer, context) => { usageStatsCache.usageRefresh(context) },
});


/* ===============================================================
   ============= Section 2 of 2: API =============================
/* =============================================================== */



// Dev
let theStatistics
let theStatisticsUpdatedTimestamp



export async function getBlobCreationTimestampsHandler(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    context.log('getBlobCreationTimestampsHandler: Called')

    context.log('getBlobCreationTimestampsHandler: attempting to get statistics')
    let statsResponse = await usageStatsCache.getBlobCreationTimestamps(context)

    context.log('getBlobCreationTimestampsHandler: Success. Got timestamps. Returning.')

    return {
        jsonBody: statsResponse.data,
        status: statsResponse.status,
        headers: { "Content-Type": "application/json"}
    };
};



app.get("getBlobCreationTimestamps", {
    authLevel: 'anonymous',
    route: 'getBlobCreationTimestamps',
    handler: getBlobCreationTimestampsHandler
})

/*==============  Core Utility Functions (to remain in this file)  ============*/

export async function upload(client: ContainerClient, deviceKey: Uint8Array, data: NodeJS.BufferSource, type: 'attach' | 'prov', contentType: string, timestamp: number, fileName: string | undefined, context, offlineTimestamp?: number): Promise<string> {
    const dataHash = toHex(await sha256(data));
    let deviceID: string;
    try {
        deviceID = await calculateDeviceID(deviceKey as Uint8Array<ArrayBuffer>);
    } catch (error) {
        context.error('Throwing error from upload()')
        throw new Error(`Invalid key provided: ${error.message}`, {cause: 400});
    }
    const { salt, encryptedData } = await encrypt(deviceKey as Uint8Array<ArrayBuffer>, data);
    const blobID = toHex(await sha256(encryptedData as NodeJS.BufferSource));

    let blobName;
    if (type === 'prov') {
        blobName = `prov/${deviceID}/${blobID}`;
    } else if (type === 'attach') {
        blobName = `attach/${blobID}`;
    } else {
        context.error('Throwing error from upload()')
        throw new Error(`Invalid type provided: ${type}. Expected 'prov' or 'attach'.`, {cause: 400});
    }

    const { encryptedData: encryptedName } = fileName
        ? await encrypt(deviceKey as Uint8Array<ArrayBuffer>, new TextEncoder().encode(fileName), salt as Uint8Array<ArrayBuffer>)
        : { encryptedData: undefined };

    try {
        await client.uploadBlockBlob(blobName, encryptedData.buffer as NodeJS.BufferSource, encryptedData.length, {
            metadata: {
                gdtcontenttype: contentType,
                gdthash: dataHash,
                gdtsalt: toHex(salt as Uint8Array<ArrayBuffer>),
                gdttimestamp: `${timestamp}`,
                gdtofflinetimestamp: `${offlineTimestamp}`,
                gdtname: encryptedName ? toHex(encryptedName as Uint8Array<ArrayBuffer>) : ""
            },
            blobHTTPHeaders: {
                blobContentType: "application/octet-stream"
            }
        });
    } catch(e) {
        if(e instanceof RestError) {
            context.error('Throwing RestError from upload(): ', e.code, e.message)
            if(e.code <= 500 && e.code < 600) {
                throw new Error('Internal error', {cause: 500})
            } else if (e.code <= 400 && e.code < 500) {
                throw new Error('Invalid request', {cause: e.code})
            }
        }
        context.error('Throwing error from upload()', e)
        throw e
    }
    
    context.log('Returning with success from upload()')    
    return blobID;
}

async function uploadProvenance(
    containerClient: ContainerClient, 
    deviceKey: Uint8Array, 
    timestamp: number, 
    record: any, 
    attachments: NamedBlob[], 
    context,
    offlineTimestamp?: number): Promise<{ record: string; attachments: NamedBlob[]; oversizedAttachments: string[] | undefined}> 
{

    const attachmentIDs = new Array<string>();
    const oversizedAttachments = new Array<string>();
    for (const attach of attachments) {
        if (typeof attach === 'string') continue;
        // Count attachment bytes in chunks until MAX_ATTACHMENT_SIZE is reached
        let byteCount = 0;
        const reader = attach.blob.stream().getReader(); // Get a reader for the blob stream
        try{
            while (true) {
                const { done, value } = await reader.read();
                if (done) break; // Exit loop when reading is complete
                byteCount += value.length; // Increment byte count
                if (byteCount > MAX_ATTACHMENT_SIZE) {
                    const fileName = attach.name ?? "Unknown";
                    oversizedAttachments.push(fileName);
                    // Log the oversized attachment
                    context.log(`Attachment "${fileName}" exceeds maximum allowed size of ${MAX_ATTACHMENT_SIZE / (1024 * 1024)}MB`);
                    //Stop reading further
                    try {
                        await reader.cancel();
                    } catch (ignoreError) {
                        // Ignore cancel errors
                    }
                    break;
                }

            }
            reader.releaseLock(); // Release the lock on the reader after reading is successful + completed
        } catch (error) {
            try{
                reader.releaseLock(); // Release the lock on the reader
            } catch (e) {
                // Do nothing since the lock is already released
            }
            if (error.statusCode === 400) {
                byteCount = 0;
                attach.blob = null as any; // Set the blob to null to help garbage collection
                const fileName = attach.name ?? "Unknown";
                oversizedAttachments.push(fileName);
                context.log(`Attachment "${fileName}" exceeds maximum allowed size of ${MAX_ATTACHMENT_SIZE / (1024 * 1024)}MB`);
            }
            throw error; // Throw other errors
        }
    }

    // If ANY attachment is oversized, return early without uploading anything
    if (oversizedAttachments.length > 0) {
        return {record: '',attachments: [],oversizedAttachments: oversizedAttachments};
    }
    for (const attach of attachments) {    // Upload all attachments if they pass the size check
        if (typeof attach === 'string') continue;
        const data = await attach.blob.arrayBuffer()
        const attachmentID = await upload(containerClient, deviceKey, data, "attach", attach.blob.type, timestamp, attach.name, context);
        attachmentIDs.push(attachmentID);
    }

    const provRecord = { record, attachments: attachmentIDs };

    const data = new TextEncoder().encode(JSON.stringify(provRecord));
    
    // Upload does throw error, to be caught by endpoint handler
    const recordID = await upload(containerClient, deviceKey, data, "prov", "application/json", timestamp, undefined, context, offlineTimestamp);
    return { record: recordID, attachments, oversizedAttachments: undefined};
}

async function addRecordWithTags(baseUrl, deviceKey, tags, description) {
    let theUrl = `${baseUrl}${deviceKey}`;

    const updateData = {
      blobType: 'deviceRecord',
      description: description || "Adding record with tags",
      tags: tags,
      children_key: '',
    };
    
    const updateFormData = new FormData();
    updateFormData.append("provenanceRecord", JSON.stringify(updateData));
    
    return await fetch(theUrl, {
      method: "POST",
      body: updateFormData,
    });
}

async function fetchWithRetry(context: InvocationContext, url: string, requestBody?: any, header?: HeadersInit) {
    let response = undefined;
    const MAX_RETRIES = 3;

    for (let i = 1; i <= MAX_RETRIES; i++) {
        response = undefined // resets each retry attempt
        try {
            if (typeof requestBody !== 'undefined' && header == undefined) {
                response = await fetch(`${url}`, {
                    method: "POST",
                    body: requestBody,
                });
            } else if (typeof requestBody !== 'undefined' && header !== undefined) {
                response = await fetch(`${url}`, {
                    method: "POST",
                    headers: header,
                    body: requestBody,
                });
            } else {
                response = await fetch(`${url}`, {
                    method: "GET"
                });
            }

            if (response !== undefined && response.ok) {
                return response;
            }
        } catch (e) {
            context.log(`Fetch attempt failed: ${url}: ` + e);
        }
    }

    if (response !== undefined && !response.ok) {
        context.log(`Failed to ${url}: ${response.status} ${response.statusText}`)
        throw new Error(url + " failed: " + response.status + " " + response.statusText, { cause: 500 })
    } else {
        throw new Error(`Could not connect to ${url}, check your internet connection and try again`, { cause: 500 });
    }
}


/*=================  Core functions invoked by endpoint handlers (endpoint operators)  =====================*/

async function upgradeProvenance(containerClient: ContainerClient, key: Uint8Array<ArrayBuffer>, context) {
    key = typeof key === 'string' ? decodeKey(key) : key;
    const deviceID = await calculateDeviceID(key);
    if (await pathExists(containerClient, `prov/${deviceID}`)) {
        return undefined; // already converted
    }

    const legacyDeviceID = calculateLegacyDeviceID(key);
    const records = new Array<unknown>();
    for await (const blob of containerClient.listBlobsFlat({ prefix: `legacy/prov/${legacyDeviceID}` })) {
        const blobClient = containerClient.getBlockBlobClient(blob.name);
        const { data, timestamp } = await decryptBlob(blobClient, key, context);
        const json = new TextDecoder().decode(data);
        const record = JSON.parse(json) as { attachments?: { attachmentID: string }[] };
        const attachmentIDs = record.attachments?.slice() ?? [];
        delete record.attachments;
        if ('name' in record) {
            const name = record['name'];
            record["deviceName"] = name;
        }

        const attachments = new Array<NamedBlob>();
        for (const attachment of attachmentIDs) {
            const attachmentClient = containerClient.getBlockBlobClient(`legacy/attach/${attachment.attachmentID}`);
            const { data, contentType, filename } = await decryptBlob(attachmentClient, key, context);
            attachments.push({
                blob: new Blob([data], { type: contentType }),
                name: filename
            });
        }

        // This does throw error, to be caught by endpoint handler
        const uploaded = await uploadProvenance(containerClient, key, timestamp, record, attachments, context);
        records.push(uploaded);
    }
    return records;
}

export async function getDecryptedBlob(request: HttpRequest, context: InvocationContext): Promise<DecryptedBlob | undefined> {
    let deviceKey: Uint8Array<ArrayBuffer>;
    try {
        deviceKey = decodeKey(request.params.deviceKey);
    } catch (error) {
        return undefined;
    }
    if (request.params.deviceKey.length != 22) { return undefined; }
    const attachmentID = request.params.attachmentID;
    context.log(`getDecryptedBlob`, { accountName, deviceKey: request.params.deviceKey, attachmentID });

    const containerExists = await containerClient.exists();
    if (!containerExists) { return undefined; }

    const blobClient = containerClient.getBlockBlobClient(`attach/${attachmentID}`);
    const exists = await blobClient.exists();
    if (!exists) { return undefined; }

    return await decryptBlob(blobClient, deviceKey, context);
}

export function postProvenanceMiddleware(body: FormData): Boolean {

    // This may seem simple but it is expected to grow
    const sizeLimit: number = 2*10**9  // 2 gigabytes, this may change

    return JSON.stringify(body).length <= sizeLimit
}



/*=================  Endpoints + Endpoint handlers  =====================*/

/* ----- Pseudo handlers (to be split into handler/operator) ----- */

// --- GETs --- //

export function errorHandler(functionName, error, context) {

  context.error(`Returning unsuccessfully from ${functionName}`)

  if (JSON.stringify(error).includes("ZodError")) {
    let message = 'Error: Check argument format.'
    context.error(message)
    context.error(`${functionName}: returning 400 on zodError`)
    return {
        status: 400,
        jsonBody: { data: error.issues },
        headers: { "Content-Type": "text/plain" }
    }
  }

  // Uncategorizable errors
  // To be assessed + addressed in upcoming ticket
  // Validate the error itself
  if(!('cause' in error)) {
    const message = `${functionName} returning error without cause. Error: ${JSON.stringify(error)}`
    context.error(message)

    // During dev, crash everything so we can find errors that don't follow the format of always having a cause.
    // throw Error(message)

    // During prod, log and return. We can't go down over one error
    // Note re: duplication: two instances is not a pattern
    return {
      status: 500,
      body: "Internal server error. Not to worry: we stay vigilant for these.",
      headers: { "Content-Type": "text/plain" }
    }
  }

  if(error.cause == 404) {
    context.error(`Cause: ${error.cause}`)
    context.error(error.message)
    return {
      status: 404,
      body: "Not found",
      headers: { "Content-Type": "text/plain" }
    } 
  }

  if (error.cause == 400) {
    context.error(`Cause: ${error.cause}`)
    context.error(error.message)
    return { 
      status: 400,
      body: error.message,
      headers: { "Content-Type": "text/plain" },
      jsonBody: { error: error.message }
    }
  }

  // Regarding the lack of conditional on the 500 case:
  // If the error is ours (500) or any other type we're not catching, which we'd like to highlight as a 500
  context.error(`${functionName}: experienced 500 internal server error or uncategorized error`)
  context.error(`Cause: ${error.cause}`)
  context.error(JSON.stringify(error))
  const message = "Internal server error. Not to worry: we stay vigilant for these.";
  return {
    status: 500,
    body: message,  // With Viz, we intend to show 500s as a time series + table, much like the first map. 
    headers: { "Content-Type": "text/plain" },
    jsonBody: { error: message }
  }
}

export async function getProvenance(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    try{
        context.log("Entering getProvenance()")
        let deviceKey: Uint8Array<ArrayBuffer>;
        let deviceID: string;
        try {
            deviceKey = decodeKey(request.params.deviceKey);
            deviceID = await calculateDeviceID(deviceKey);
        } catch (error) {
            context.error("Returning from getProvenance(): bad request")
            return { status: 400, body: error.message };
        }

        context.log(`getProvenance`, { accountName, deviceKey: request.params.deviceKey, deviceID });

        const containerExists = await containerClient.exists();
        if (!containerExists) { 
            context.error("Returning from getProvenance(): bad request");
            return { 
                status: 404,
                jsonBody: []
            };
        }

        // 
        const provExists = await pathExists(containerClient, `prov/${deviceID}`);
        if (!provExists) {
            await upgradeProvenance(containerClient, deviceKey, context);
        }

        const records = new Array<ProvenanceRecord & { deviceID: string, timestamp: number, offlineTimestamp: number }>();
        for await (const blob of containerClient.listBlobsFlat({ prefix: `prov/${deviceID}` })) {
            const blobClient = containerClient.getBlockBlobClient(blob.name);
            const props = await blobClient.getProperties();
            const offlineTimestamp = parseInt(props.metadata?.["gdtofflinetimestamp"]);
            let data: Uint8Array<ArrayBuffer>;
            let timestamp: number;
            try {
                ({ data, timestamp } = await decryptBlob(blobClient, deviceKey, context));
            } catch (error) {
                context.error('Returning with error from getProvenance(): ', error)
                if (error.cause == 500) {
                    return { 
                        status: 500,
                        jsonBody: { error: 'Internal Server Error' }
                    }
                } else {
                    // There may be other types of 500 errors that we want to add logging to as we continue to improve this going forward
                    return {
                        status: 500,
                        jsonBody: { error: 'Internal Server Error' }
                    }
                }
            }
            const json = new TextDecoder().decode(data);
            const parsed_json = JSON.parse(json);
            const provRecord = parsed_json as ProvenanceRecord;
            records.push({ ...provRecord, deviceID, timestamp, offlineTimestamp });
        }
        records.sort((a, b) => b.timestamp - a.timestamp)

        context.log("Returning successfully from getProvenance()")
        return { jsonBody: records };
        
    } catch (error) {
        return errorHandler("getProvenance", error, context)
    }
    
}

// Headers can only hold plain ASCII text, so encoding filenames incase they have special characters
// then decoding them on the frontend
export function encodeAttachmentFilename(filename: string) : {fallback: string; encoded: string } {
    const encoded = encodeURIComponent(filename); 

    // some tools don't use filename* so a fallback is made where unwanted chars are replaces with an underscore
    let fallback = filename.replace(/[^a-zA-Z0-9._-]+/g, '_') 
    fallback = fallback.trim() || 'attachment'; // incase filename is empty
    
    return { fallback, encoded };
}


export async function getAttachment(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    const decryptedBlob = await getDecryptedBlob(request, context);
    if (!decryptedBlob) { return { status: 404 } }

    const { data, contentType, filename } = decryptedBlob;
    const headers = new Headers();
    headers.append("Access-Control-Allow-Headers", "Attachment-Name");
    try {
        if (contentType) { headers.append("Content-Type", contentType); }
        if (filename) {
            const { fallback, encoded } = encodeAttachmentFilename(filename);
            headers.append("Content-Disposition", `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`);
            headers.append("Attachment-Name", encoded);     
        }
    } catch (error) {
        return { status: 404, body: error.message };
    }

    return { body: data, headers };
};

export async function getAttachmentName(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    const decryptedBlob = await getDecryptedBlob(request, context);
    if (!decryptedBlob) { return { status: 404 } }

    const { filename } = decryptedBlob;
    return { body: filename };
};

export async function getNewDeviceKey(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    try{
        const key = await makeEncodedDeviceKey();
        return {
            status: 200, 
            body: key,  //makeEncodedDeviceKey(),
            headers: { "Content-Type": "text/plain" }
        }
    } catch(error) {
        context.error('getNewDeviceKey: Failed to create a new key', error.message)
        return {
            status: 500,
            body: "",
            headers: { "Content-Type": "text/plain" }
        }
    }
}

export async function getRequestStats(_request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    context.log('Collecting requests statistics')
    try {
        const rows = mapData.getRequestStats();
        return { body: JSON.stringify(rows), status: 200, headers: { 'Content-Type': 'application/json'} };
    } catch (error) {
        context.error("getRequestStats error: ", error)
        return { body: "Error fetching requests stats", status: 500 }
    }
}

export async function getCountryStats(_request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    context.log('Collecting country statistics')
    try {
        const rows = mapData.getCountryStats(); 
        return { body: JSON.stringify(rows), status: 200, headers: { 'Content-Type': 'application/json'} };
    } catch (error) {
        context.error("getRequestStats error: ", error)
        return { body: "Error fetching requests stats", status: 500 }
    }
}

export async function getStateStats(_request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    context.log('Collecting state statistics')
    try {
        const rows = mapData.getStateStats(); 
        return { body: JSON.stringify(rows), status: 200, headers: { 'Content-Type': 'application/json'} };
    } catch (error) {
        context.error("getRequestStats error: ", error)
        return { body: "Error fetching requests stats", status: 500 }
    }
}

export async function getCityStats(_request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    context.log('Collecting city statistics')
    try {
        const rows = mapData.getCityStats(); 
        return { body: JSON.stringify(rows), status: 200, headers: { 'Content-Type': 'application/json'} };
    } catch (error) {
        context.error("getRequestStats error: ", error)
        return { body: "Error fetching requests stats", status: 500 }
    }
}


export async function getStatistics(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    const queryStats = await usageStatsCache.getQueryStats();
    const totals = await usageStatsCache.getTotals();

    const toReturn = { ...queryStats, ...totals }
    context.log('getStatistics: returning ' + JSON.stringify(toReturn))

    return {
        jsonBody: toReturn,
        headers: { "Content-Type": "application/json" }
    }; 
};

async function getBrowserStats(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    context.log('Entering getBrowserStats')
    try {
        const rows = await usageStatsCache.getBrowserStats();
        return { body: JSON.stringify(rows), status: 200, headers: { 'Content-Type': 'application/json' } };
    } catch (error) {
        context.log("getBrowserStats error:", error);
        return { body: "Error fetching browser stats", status: 500 }
    }
}

export async function getVersion(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    // This is a simple function that returns the version of the server.
    return { 
        jsonBody: VERSION_INFO,
        headers: { "Content-Type": "application/json" }
    };
}

async function getConnectionStatus(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    // This is a simple function that will return undefined if we're offline and 200 otherwise
    return { status: 200 };
}


// --- POSTS --- //

export async function postProvenance(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    try {
        let deviceKey: Uint8Array<ArrayBuffer>;
        let deviceID: string;
        try {
            deviceKey = decodeKey(request.params.deviceKey);
            deviceID = await calculateDeviceID(deviceKey);
        } catch (error) {
            return { status: 400, body: error.message };
        }

        await containerClient.createIfNotExists();
        const formData = await request.formData();
        context.log(`postProvenance`, { accountName, deviceKey: request.params.deviceKey, deviceID, formData: formData });

        // --- Guard Clauses --- //
        if (!postProvenanceMiddleware(formData)) {return {status: 304 }; }  

        const provenanceRecord = formData.get("provenanceRecord");
        if (typeof provenanceRecord !== 'string') { return { status: 400 }; }

        const record = JSON5.parse(provenanceRecord);

        let condition = "deviceName" in record && (!validateRecordJSON(record, context) && !validateEntryJSON(record, context))
        if (condition) {
            { return { status: 400, jsonBody: { error: "Format of provided JSON is invalid" } }; }
        }

        // -- Handle Attachments -- // 

        // https://stackoverflow.com/questions/9756120/how-do-i-get-a-utc-timestamp-in-javascript#comment73511758_9756120
        const timestamp = new Date().getTime();
        // A timestamp to track when a request was added to the offline queue (or undefined if created online)
        const offlineTimestamp = formData.get("offlineTimestamp") !== ""
            ? Number(formData.get("offlineTimestamp"))
            : undefined;
        const attachments = new Array<NamedBlob>();
        for (const attach of formData.values()) {
            if (typeof attach === 'string') continue;
            context.log("Attachment Type: " + typeof(attach))

            // Content Moderation        
            // Silently skip if not permitted
            context.log('Checking attachment')
            if(await isImage(attach, context) && await imageIsNotPermitted(attach, context)) {
                context.log(`Content Moderation flagged image named: ${attach.name}`)
                continue
            }
            context.log('Image is permitted')
            
            attachments.push({ blob: attach, name: attach.name });
        }

        if (attachments.length > 0) {
            const existingCount = await countExistingAttachments(containerClient, deviceID, deviceKey, MAX_ATTACHMENTS_LIMIT, context);

            if (existingCount + attachments.length > MAX_ATTACHMENTS_LIMIT) {
                return { status: 304 };
            }
        }

        let body
        try {
            body = await uploadProvenance(containerClient, deviceKey, timestamp, record, attachments, context, offlineTimestamp);
        } catch(error) {
            context.error('Returning with error from postProvenance(): ', error)
            if(error.cause == 400) {
                return { 
                    status: 400,
                    jsonBody: { error: error.message }
                }
            } else {
                return {
                    status: 500,
                    jsonBody: { error: 'Internal Server Error' }
                }
            }

        }
        if (body.oversizedAttachments) {
            context.error('postProv: returning 400')
            return {
                status: 400,
                jsonBody: {
                    error: `The following file(s) exceed the maximum allowed size of ${MAX_ATTACHMENT_SIZE / (1024 * 1024)}MB: ${body.oversizedAttachments.join(', ')}`,
                    oversizedAttachments: body.oversizedAttachments,
                    attachments: body.attachments
                }
            }
        }
  
        context.log('Returning successfully from postProvenance')
        return { jsonBody: body ?? { converted: true}};

    } catch(error) { 
        context.error('Returning unsuccessfully from postProvenance')
        if (error instanceof z.ZodError) {
            context.error(`postProvenance: zodError: ${error.message}`)
            context.error('createGroupHandler: returning 400')
            return {
                status: 400,
                jsonBody: { data: error.message },
                headers: { "Content-Type": "text/plain" }
            }
        }

        return {
            status: 500,
            jsonBody: { data: error.message },
            headers: { "Content-Type": "text/plain" }
        }
    }
}


export async function notifyChildren(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    /*
    // Send to All Children: Send new record's tags and description to all children
    */
    const baseUrl = process.env['backend_url'];

    // Confirm that the device key is valid
    const deviceKey = request.params.deviceKey;
    try {
        decodeKey(request.params.deviceKey);
    } catch (error) {
        return { status: 400, body: error.message };
    }

    try {

        let getRecords = await fetch(`${baseUrl}${deviceKey}`)
        const records = await getRecords.json()

        if (records[0].record.tags.includes("sent_to_all_children")) {
            let length = Object.keys(records).length;
            let keysToCheck = Array.from(new Set(records[length - 1].record.children_key));

            // Send record entry to all children
            while (keysToCheck.length != 0) {
                let key = keysToCheck[0] as string;
                let getKey = await fetch(`${baseUrl}${key}`);
                const keyProvenance = await getKey.json();

                // Make sure key is NOT a public key (public keys do not have the ability to recieve records from the group)
                if (!keyProvenance[0].record.isPublicKey) {
                    let uniqueChildKeys = deduplicateKeys(keyProvenance[0].record.children_key);

                    if (uniqueChildKeys.includes(deviceKey.toString())) {
                        uniqueChildKeys.splice(uniqueChildKeys.indexOf(deviceKey.toString()), 1);
                    }

                    keysToCheck = keysToCheck.concat(uniqueChildKeys);

                    const keyFormData = new FormData();
                    keyFormData.append("provenanceRecord", JSON.stringify({
                        blobType: 'deviceRecord',
                        description: records[0].record.description || "Record Entry sent from Group",
                        children_key: '',
                        tags: records[0].record.tags,
                    }));
                    
                    let response = await fetch(`${baseUrl}${key}`, {
                        method: "POST",
                        body: keyFormData,
                    })

                    // NOTE: Once we re-implement subscribing groups to children in v4 we need to remove the call to notifySubscribers below
                    // If users are subscribed to child records notify them
                    let emailResponse = await notifySubscribers(containerClient, key, keyFormData, context);
                    if (emailResponse.status != 200 && emailResponse.status != 204) { return { status: emailResponse.status } }
                }

                keysToCheck.shift();
            }
        }

        return {
            status: 200
        }
    } catch (error) {
        context.error(`Error sending record entry to all children: ${error}`);
        return {
            status: 500
        }
    }
}


// Recall: Pin and send new record entry to all children
export async function recall(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    /*
    // Recall: Pin and send new record entry to all children
    */

    const baseUrl = process.env['backend_url'];
    const deviceKey = request.params.deviceKey;

    // Confirm that the device key is valid
    try {
        decodeKey(request.params.deviceKey);
    } catch (error) {
        return { status: 400, body: error.message };
    }

    context.log(deviceKey)
    context.error(deviceKey)

    // Prevent the record from being recalled more than once
    let getRecords = await fetch(`${baseUrl}${deviceKey}`)
    const records = await getRecords.json()

    for (let record of records) {
      if (record.record.tags && (record.record.tags).includes("recall")) {
        context.error(`Record has already been recalled`);
              return {
                  status: 400,
                  body: "Record has already been recalled"
              }
      }
      }

    const formData = await request.formData();
    const recordStr = formData.get("provenanceRecord"); 
    const record = JSON5.parse(formData.get("provenanceRecord") as string) || { tags: []};

    record.tags ??= [];
    if (!record.tags.includes("recall")) record.tags.push("recall");
    const tags = record.tags
    
    const description = record.description || "";

    await addRecordWithTags(baseUrl, deviceKey, tags, "Recalled")

    // Email users if they are subscribed to the group
    let emailResponse = await notifySubscribers(containerClient, deviceKey, formData, context);
    if (emailResponse.status != 200 && emailResponse.status != 204) { return { status: emailResponse.status } }

    try {
        let getRecords = await fetch(`${baseUrl}${deviceKey}`)
        const records = await getRecords.json()


        if (records[0].record.tags.includes("recall")) {
            let length = Object.keys(records).length;
            let keysToCheck = Array.from(new Set(records[length - 1].record.children_key));

            // Send recalled record to all children
            while (keysToCheck.length != 0) {
                let key = keysToCheck[0] as string;
                let getKey = await fetch(`${baseUrl}${key}`);
                const keyProvenance = await getKey.json();


                // Make sure key is NOT a public key (public keys do not have the ability to recall)
                if (!keyProvenance[0].record.isPublicKey) {

                    let uniqueChildKeys = deduplicateKeys(keyProvenance[0].record.children_key);
                    if (uniqueChildKeys.includes(deviceKey.toString())) {
                        uniqueChildKeys.splice(uniqueChildKeys.indexOf(deviceKey.toString()), 1);
                    }

                    keysToCheck = keysToCheck.concat(uniqueChildKeys);

                    const keyFormData = new FormData();
                    keyFormData.append("provenanceRecord", JSON.stringify({
                        blobType: 'deviceRecord',
                        description: records[0].record.description,
                        children_key: '',
                        tags: records[0].record.tags,
                    }));
                    
                    let response = await fetch(`${baseUrl}${key}`, {
                        method: "POST",
                        body: keyFormData,
                    })

                    // NOTE: Once we re-implement subscribing groups to children we need to remove the call to notifySubscribers below
                    // If users are subscribed to child records notify them
                    let emailResponse = await notifySubscribers(containerClient, key, keyFormData, context);
                    if (emailResponse.status != 200 && emailResponse.status != 204) { return { status: emailResponse.status } }
                }

                keysToCheck.shift();
            }
        }

        return {
            status: 200
        }
    } catch (error) {
        context.error(`Error recalling children: ${error}`);
        return {
            status: 500
        }
    }
}

export async function postEmail(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    try {
        const tableUrl = accountName === "devstoreaccount1"
            ? `http://127.0.0.1:10002/devstoreaccount1`
            : `https://${accountName}.table.core.windows.net`;

        let table = 'UserFeedbackEmails'
        const credential = new AzureNamedKeyCredential(accountName, accountKey);
        const tableClient = new TableClient(tableUrl, table, credential)
        await tableClient.createTable();  // Create if not exist, no error if it does

        const formData = await request.formData();
        let email; if (typeof (email = formData.get('email')) !== 'string') {
            throw new Error('postEmail: Unexpected non-string value received', { cause: 404 })
        }

        const entity = {
            partitionKey: 'UserFeedbackVolunteers',
            rowKey: email,
        }

        const response = await tableClient.createEntity(entity);
        context.log(response)

        context.log('postEmail: Added feedback volunteer contact info')
        return {
            status: 200,
            body: "Created",
            headers: { "Content-Type": "text/plain" }
        }
    } catch(error) {
        // If the email is already subscribed to volunteer emails then return success, otherwise throw the error code
        if (error && error.details && error.details.odataError && error.details.odataError.code?.includes("EntityAlreadyExists")) {
            context.log("The email is already subscribed to user feedback")
            return {
                status: 200,
                body: "Already Created",
                headers: { "Content-Type": "text/plain" }
            }
        }

        return {
            status: error.statusCode || 500,
            body: "Failed to Create",
            headers: { "Content-Type": "text/plain" }
        }
    }
}

export async function postNotificationEmail(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    context.log('httpTrigger: entering postNotificationEmail')

    // checks email format, recordKey is non-empty string, and tags is an array of strings
    const notificationSignupSchema = z.object({
        email: z.email(),
        recordKey: z.string().min(1),
        tags: z.array(z.string()).default([]),
    });

    try {
        // parse email, recordKey and tags from body
        const body = await request.json();
        context.log('body:', body);

        let notificationSignupData;

        try {
            notificationSignupData = notificationSignupSchema.parse(body);
        } catch (error) {
            if (error instanceof z.ZodError) {
                context.error('postNotificationEmail: returning 400')
                return {
                    jsonBody: {error: error.issues},
                    status: 400
                }
            }
            throw error;
        }

        const { email, recordKey, tags } = notificationSignupData;

        context.log("Received signup for " + email)

        // Pending Verifications Table (copied from postEmail - will refactor later)
        const tableUrl = accountName === "devstoreaccount1"
            ? `http://127.0.0.1:10002/devstoreaccount1`
            : `https://${accountName}.table.core.windows.net`;


        let table = 'PendingEmailVerifications'
        const credential = new AzureNamedKeyCredential(accountName, accountKey);
        const tableClient = new TableClient(tableUrl, table, credential)
        await tableClient.createTable();  // Create if not exist, no error if it does

        // generate code
        const code = (crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).toString().padStart(6, "0");
        const token = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString('base64url');

        // store email, code, rec and tags in table
        const codeExpiration = 10 * 60 * 1000;
        const entity = {
            partitionKey: token,
            rowKey: code,
            email: email,
            verified: false,
            expiresAt: Date.now() + codeExpiration,
            recordKey: recordKey,
            tags: JSON.stringify(tags),
        };

        await tableClient.upsertEntity(entity);

        const frontendUrl = process.env['frontend_url'];
        const verifyLink = `${frontendUrl}/verify?token=${token}&code=${code}`;
        
        try {
            const { sendEmail } = await import('./sendEmail.js'); //  This prevents the top-level code in sendEmail.ts from running at startup.

            // Validation email body with link included here for later work, see issue 1121. 
            // `Your verification code is: ${code} \n\nOr click this link to verify automatically:${verifyLink} \nExpires in 10 minutes.\nIf you didn't request this, ignore this email.`,
            const emailResult = await sendEmail(
                process.env['SENDER_EMAIL'],
                email,
                "GOSQAS Verification Code",
                `<div>Dear GDT User,<br><br>Your verification code is: ${code}<br><br>Or click this link to verify automatically:<br>${verifyLink}<br><br>The code expires in 10 minutes. If you didn't request this, ignore this email.<br><br>Best regards,<br>The GDT Team</div>`,
                "GOSQAS Notification",
                context
            )

            context.log('Email send result:', emailResult);

            if (emailResult.status !== "Succeeded") {
                throw emailResult
            }

        } catch (error) {
            context.error("Error sending email: " + error); 
            throw error  
        }

        // Return Success (frontend checks for properly formed email)
        return {
            jsonBody: {message: "Success", token: token },
            status: 200
        } 
        
    } catch(error) {
        context.error(error.message);
        context.log(error)
        if(Object.hasOwn(error, 'message') && Object.hasOwn(error.message, 'statusCode') && error.message.statusCode == 429) {
            return {
                jsonBody: { message: "" }, // Deliberately blank
                status: 429
            }
        } else {
            return {
                jsonBody: {message: "Internal Server Error"},
                status: 500,
            }
        }
    }
}

export async function getPendingVerification(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    try {
        const token = request.query.get('token');   
 
        if (!token) { 
            context.error('getPendingVerification: returning 400')
            return {
                jsonBody: { error: "Token required" }, 
                status: 400
            }
        }

    const tableUrl = accountName === "devstoreaccount1"
            ? `http://127.0.0.1:10002/devstoreaccount1` 
            : `https://${accountName}.table.core.windows.net`;

        // const tableUrl =  `https://gdtteststorage.table.core.windows.net` 

    const credential = new AzureNamedKeyCredential(accountName, accountKey);
    const tableClient = new TableClient(tableUrl, 'PendingEmailVerifications', credential);

    // query by partitionKey (token)
    const entities = tableClient.listEntities({
        queryOptions: { filter: `PartitionKey eq '${token}'` }
    });

    // get first match
    let entity = null;
    for await (const e of entities) {
        entity = e;
        break;
    }

    // not found
    if (!entity) {
        return {
            jsonBody: { error: "Invalid or expired code" },
            status: 404
        }
    }

    // expired - delete and return 404
    if (Date.now() > entity.expiresAt) {
        await tableClient.deleteEntity(entity.partitionKey as string, entity.rowKey as string);
        return {
            jsonBody: { error: "Expired", recordKey: entity.recordKey as string },
            status: 410
        }
    }

    // valid - return 200
    return {
        jsonBody: { message: "Valid", recordKey: entity.recordKey as string },
        status: 200
    }

    } catch(error) {
        context.error(error.message);
        return {
            jsonBody: { message: "Internal Error" },
            status: 500
        }
    }
}

// setup TableClient for PendingVerifications
// on success should call signupForNotifications - cause email is now verfied
export async function postVerifyCode(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    try {
        // get email and code
        const body = await request.json() as any;
        const token = body.token;
        const code = body.code;

        if (!token || !code) {
            context.error('postVerifyCode: returning 400')
            return {
                jsonBody: { error: "Token and code required" },
                status: 400
            }
        }

        // get the PendingVerifications table
        const tableUrl = accountName === "devstoreaccount1"
            ? `http://127.0.0.1:10002/devstoreaccount1`
            : `https://${accountName}.table.core.windows.net`;

        // const tableUrl =  `https://gdtteststorage.table.core.windows.net`
        let table = 'PendingEmailVerifications'
        const credential = new AzureNamedKeyCredential(accountName, accountKey);
        const tableClient = new TableClient(tableUrl, table, credential)
        await tableClient.createTable();  // Create if not exist, no error if it does


        // look up directly by partitionKey (token) and rowKey (code)
        let entity = null;
        try {
            entity = await tableClient.getEntity(token, code);
        } catch {
            // not found
        }

        // not found, expired - same generic msg
        if (!entity || Date.now() > entity.expiresAt) {
            context.error('postVerifyCode: returning 400')
            return {
                jsonBody: { error: "Invalid or expired code" },
                status: 400
            }
        }

        // get tags as array of strings if entity exists and has tags. 
        const tags = typeof entity.tags === 'string'
            ? z.array(z.string()).parse(JSON.parse(entity.tags))
            : [];

        await tableClient.updateEntity({ partitionKey: token, rowKey: code, verified: true }, 'Merge');

        // Proof of concept 
        // on success, delete pending entity and call signupForNotifications
        await containerClient.createIfNotExists();
        const response = await subscribeToNotifications(containerClient, entity.recordKey as string, entity.email as string, tags);
        if (response.status !== 200) {
            context.error("postVerifyCode: failed to subscribe to notifications")
            return {
                jsonBody: {error: "postVerifyCode: failed to subscribe to notifications"},
                status: response.status || 500
            }
        }

        return {
            jsonBody: {message: "Success", recordKey: entity.recordKey as string},
            status: 200
        } 
    } catch(error) {
        if (error instanceof z.ZodError) {
            context.error('postVerifyCode: returning 400')
            return {
                jsonBody: {error: error.issues},
                status: 400
            }
        }     
        context.error(error.message);
        return {
            jsonBody: {message: "Internal Error"},
            status: 500,
        }  
    }
} 

// Additional helper function to resend code using the token instead of the email
// keeping the email out of the url is better for privacy
export async function postResendCode(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    context.log('Entering postResendCode')
    try {
        const body = await request.json() as any;   
        const token = body.token;

        if (!token) {
            context.error('postResendCode: returning 400')
            return {
                jsonBody: {error: "Token required"},
                status: 400
            }
        }

        // get the pendingemailver table
        const tableUrl = accountName === "devstoreaccount1"
             ? `http://127.0.0.1:10002/devstoreaccount1`
             : `https://${accountName}.table.core.windows.net`;


        let table = 'PendingEmailVerifications'
        const credential = new AzureNamedKeyCredential(accountName, accountKey);
        const tableClient = new TableClient(tableUrl, table, credential)

        // find the old entity by partitionKey (token)
        const entities = tableClient.listEntities({
            queryOptions: {filter: `PartitionKey eq '${token}'`}
        });

        let entity = null;
        for await (const e of entities) {
            entity = e;
            break;
        }

        // not found
        if (!entity) {
            return {
                jsonBody: { error: "Invalid or expired code" },
                status: 404
            }
        }

        // gen new code
        const code = (crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).toString().padStart(6, "0");

        // delete old entity (token, oldCode) and create new (token, newCode)
        const codeExpiration = 10 * 60 * 1000;
        await tableClient.deleteEntity(token, entity.rowKey as string);
        const updatedEntity = {
            partitionKey: token,
            rowKey: code,
            email: entity.email as string,
            verified: false,
            expiresAt: Date.now() + codeExpiration,
            recordKey: entity.recordKey as string,
            tags: entity.tags as string ?? '[]'
        };

        await tableClient.createEntity(updatedEntity);

        const frontendUrl = process.env['frontend_url'];
        const verifyLink = `${frontendUrl}/verify?token=${token}&code=${code}`;

        try {
            const { sendEmail } = await import('./sendEmail.js'); //  This prevents the top-level code in sendEmail.ts from running at startup.
            
            // Validation email body with link included here for later work, see issue 1121. 
            // `Your verification code is: ${code} \n\nOr click this link to verify automatically:${verifyLink} \n\nExpires in 10 minutes.\nIf you didn't request this, ignore this email.`,
            const emailResult = await sendEmail(
                process.env['SENDER_EMAIL'],
                entity.email as string,
                "GOSQAS Verification Code",
                `<div>Dear GDT User,<br><br>Your verification code is: ${code}<br><br>Or click this link to verify automatically:<br>${verifyLink}<br><br>The code expires in 10 minutes. If you didn't request this, ignore this email.<br><br>Best regards,<br>The GDT Team</div>`,
                "GOSQAS Notification",
                context
            ) 

            context.log('Email resend results:', emailResult);

            if (emailResult.status !== "Succeeded") {
                throw emailResult
            }

        } catch (error) {
            context.error("Error sending email: " + error);   
            throw error
        }

        // Return Success (frontend has checks for properly formed email)
        return {
            jsonBody: {message: "Success" },
            status: 200
        } 
        
    } catch(error) {
        context.error(error.message);
        return {
            jsonBody: {message: "Internal Server Error"},
            status: 500,
        }

    }
}

export async function deleteNotificationEmail(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    try {
        const body = await request.json() as any;
        const emailID = body.id;
        const recordKey = body.recordKey;
        const tags: string[] = [];

        if (!emailID || !recordKey) {
            context.error('deleteNotificationEmail: returning 400')
            return {
                jsonBody: {error: "Error: email id and record key required"},
                status: 400
            }
        }

        await containerClient.createIfNotExists();
        const response = await unsubscribeFromNotifications(containerClient, recordKey, emailID, tags); 

        context.error("Unsubscribed from the record");
        return response;
        
    } catch(error) {
        context.error(error.message);

        return {
            jsonBody: {message: "Internal Server Error"},
            status: 500,
        }
    }
}


/* ----- True Handlers ----- */

// --- GETs --- //

async function upgradeProvenanceHandler(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    try {
        const deviceKey = decodeKey(request.params.deviceKey);
        const body = await upgradeProvenance(containerClient, deviceKey, context);
        return { jsonBody: body ?? { "already-converted": true } };
    } catch (error) {
        return { status: 400, body: error.message };
    }
}


// --- POSTs --- //

async function notifySubscribersHandler(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    await containerClient.createIfNotExists();
    const formData = await request.formData();

    try {
        return await notifySubscribers(containerClient, request.params.deviceKey, formData, context);
    } catch(error) {
        return {
            status: error.statusCode || 500,
            jsonBody: {
                error: 'Failed to send email'
            }
        }
    }
}

async function createChild(context: InvocationContext, description: string, custom_title: string, tags: string[] = [], isPublicKey: boolean = false ) {
    /* 
    Note to self: Curious that since children are created before the group parent (implied by groups taking the 
    list of child keys), hasParent is set before the parent exists. What if parent creation fails? Retries don't
    solve all cases. Then the db gets littered. How large an issue this is is tbd. This may happen, but be nothing
    to worry about. Question for later: possible to see the "last accessed" date of blob in Azure? Is there an
    access count? Can we enact a policy of "delete if not accessed since creation and it's been three years"?
    */ 

    try {
        const baseUrl = process.env['backend_url'];
        const childKey = await makeEncodedDeviceKey();

        // Create child and group records
        const childFormData = new FormData();
        childFormData.append("provenanceRecord", JSON.stringify({
            blobType: "deviceInitializer",
            deviceName: custom_title,
            description: description || "",
            children_key: "",
            tags: tags,
            hasParent: true,
            isPublicKey: isPublicKey
        }));

        // https://developer.mozilla.org/en-US/docs/Web/API/Response
        const theResponse = await fetchWithRetry(context, `${baseUrl}${childKey}`, childFormData);

        const theJson = await theResponse.json()
        const dataUrl = theResponse.url.split('/')
        const theRecordKey = dataUrl[dataUrl.length - 1]
        context.log(theRecordKey)
        return theRecordKey

    } catch(e) {
        context.error('createChild Error: Failed to create child record')
        return '';
    }
}

async function createChildren(context, description: string, number_of_children: number,  custom_child_titles: string[], hasPublicKey: boolean, tags: string[] = []) {
    const childrenKeys = []  // Named to correspond with metadatum name expected by frontend
    let thisChild;
    
    for (let i = 0; i < number_of_children; i++) {  // iterates the custom children names
        if(!(thisChild = await createChild(context, description, custom_child_titles[i], tags))) {
            continue;
        }
        childrenKeys.push(thisChild)
    }

    if (hasPublicKey){
        const publicTags = [...tags, "publickey"]
        thisChild = await createChild(context,description,"Public Key", publicTags, true)
        if(thisChild){ // checks to see that public key was made.
            childrenKeys.push(thisChild)
        }
    }

    return childrenKeys; 
}

async function createGroup(context, name, description, n_children: number = 0, custom_child_titles: string[], hasPublicKey: boolean, tags: string[], attachments: NamedBlob[] = []) {
    const frontendUrl = process.env['frontend_url'];
    const backendUrl = process.env['backend_url'];

    n_children = Math.max(0, n_children ?? 0);

    // determines if parent deviceName + record number, custom titles, or a blank title to be used for child deviceName
    if (!Array.isArray(custom_child_titles)) {
        custom_child_titles = []
        for (let i = 0; i < n_children; i++) {
                custom_child_titles.push(`${name} #${i + 1}`)
        }
    };

    let customLen = custom_child_titles.length
    if (n_children > customLen) {
        for (let i = 0; i < n_children - customLen; i++) {
            custom_child_titles.push("")
        }
    };
    // Create children first
    let childKeys = await createChildren(context, description, n_children, custom_child_titles, hasPublicKey, tags)
    let totalChildren = n_children + (hasPublicKey ? 1 : 0)
    if (childKeys.length !== totalChildren) {
        throw new Error(`Failed to create all child records: expected ${totalChildren}, got ${childKeys.length}`, { cause: 500 });
    }

    const groupKey = await makeEncodedDeviceKey()
    const groupFormData = new FormData();

    let public_key = '';
    if(hasPublicKey){
        public_key = childKeys.at(-1);
    }

    groupFormData.append("provenanceRecord", JSON.stringify({
        blobType: "deviceInitializer",
        deviceName: name,
        description: description,
        number_of_children: n_children,
        children_key: childKeys,   
        children_name: custom_child_titles,
        ...(public_key ? { publicKey: public_key } : {}), // only gets added if public key is present
        tags: tags,         
        hasParent: false,
        isPublicKey: false
    })); context.log(groupFormData)

    for (const attachment of attachments) {
        groupFormData.append("attachment", attachment.blob, attachment.name);
    }
    const createInitUrl = `${backendUrl}${groupKey}`
    const groupResponse = await fetch(createInitUrl, {
        method: "POST",
        body: groupFormData,
    });
    if (!groupResponse.ok) {
        const errorBody = await groupResponse.text().catch(() => "");
        throw new Error(`Failed to create group record ${groupKey}: ${groupResponse.status} ${errorBody}`, { cause: 500 });
    }

    let groupUrlRecordPage = `${frontendUrl}/record/${groupKey}`
    context.log(groupUrlRecordPage)

    return groupUrlRecordPage;
}

const GroupCreationOrderSchema = z.object({
    deviceName: z.string(),
    description: z.string(),
    tags: z.array(z.string()).optional(),
    publicKey: z.string().optional(),
    number_of_children: z.number().optional(),
    hasPublicKey: z.boolean().optional(),
    custom_record_titles: z.array(z.string()).optional(),
    children_name: z.array(z.string()).optional(),
    create_public_key: z.boolean().optional()
});

export async function createGroupHandler(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {

    context.log('Entering createGroupHandler')

    const GroupCreationOrderSchema = z.object({
        deviceName: z.string(),
        description: z.string(),
        tags: z.array(z.string()).optional(),
        publicKey: z.string().optional(),
        number_of_children: z.number().optional(),
        hasPublicKey: z.boolean().optional(),
        custom_record_titles: z.array(z.string()).optional(),
        children_name: z.array(z.string()).optional(),
        create_public_key: z.boolean().optional()
    });  
      
    try{
        context.error(request.headers.get('content-type')) // dev
        const attachments: NamedBlob[] = [];
        const formData = await request.formData();

        const recordStr = formData.get("provenanceRecord"); 
        if (typeof recordStr !== "string") {
            context.error('Throwing error from createGroupHandler')
            throw new Error("Missing provenanceRecord in form data", { cause: 400 });
        }

        let theRequest = JSON.parse(recordStr); // contentType: multipart/form-data
        for (const value of formData.values()) {
            if (typeof value === "string") continue;
            attachments.push({name: value.name || "attachment", blob: value});
        }

        GroupCreationOrderSchema.parse(theRequest)
        let title = theRequest['deviceName']
        let description = theRequest['description']
        let n_children = theRequest['number_of_children']
        let hasPublicKey = theRequest['hasPublicKey']
        let tags = theRequest['tags']
        let custom_child_titles = theRequest['children_name']
        let theGroupRecordPageUrl = await createGroup(context, title, description, n_children, custom_child_titles, hasPublicKey, tags, attachments)
        context.log(theGroupRecordPageUrl)

        context.log('Returning successfully from createGroupHandler')
        return {
            status: 200,
            jsonBody: { groupUrl: theGroupRecordPageUrl },
            headers: { "Content-Type": "application/json" }
        }
    } catch(error) {
        context.error('Returning unsuccessfully from createGroupHandler')
        context.error('Failed to create group: ', error.message)
        let message;

        if (error instanceof z.ZodError) {
            message = 'Error: Check argument format.'
            context.error(message)
            context.error('createGroupHandler: returning 400')
            return {
                status: 400,
                jsonBody: { data: message },
                headers: { "Content-Type": "text/plain" }
            }
        }

        if (error instanceof SyntaxError) {
            message = 'Error: Check json structure.'
            context.error(message)
            context.error('createGroupHandler: returning 400')
            return {
                status: 400,
                jsonBody: { data: message },
                headers: { "Content-Type": "text/plain" }
            }
        }

        message = 'Error: Internal server error.'
        context.error(message)
        return {
            status: 500,
            jsonBody: { data: message },
            headers: { "Content-Type": "text/plain" }
        }
    }
}

export async function subscribeGroupToChildren(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {

    context.log("Entering subscribeGroupToChildren")

    // parse email, recordKey, and tags from body
    const body = await request.json() as any;
    const groupKey = body.groupKey;
    const childKey = body.childKey;
    const tags = body.tags ?? [];

    if (!groupKey || !childKey) {
        return {
            jsonBody: {error: "Error: group and child keys required"},
            status: 400
        }
    }

    context.log(`Subscribing emails from ${groupKey} to ${childKey}`);

    await containerClient.createIfNotExists();

    try {
        // 1. Setup the blobClient and get emails subscribed to the groupKey
        let blobName: string;
        let blobClient: BlockBlobClient;
        try {
            [blobName, blobClient] = await setupBlobClient(containerClient, groupKey);
        } catch (error) {
            context.error(`Error: subscribeGroupToChildren setup failed: ${error.message}`)
            return {
                jsonBody: {message: `Error: subscribeGroupToChildren setup failed: ${error.message}`},
                status: 400
            }
        }
        let [emailSet, emailIDSet] = await getExistingEmails(blobClient);

        // 2. Subscribe all emails from the groupKey to the childKey
        for (let email of emailSet) {
            let response = await subscribeToNotifications(containerClient, childKey, email, tags);
            if (response.status !== 200) {
                context.error("Error: subscribeGroupToChildren failed to subscribe email to child")
                return {
                    jsonBody: {error: "Error: subscribeGroupToChildren failed to subscribe email to child"},
                    status: response.status || 500
                }
            }
        }
    } catch (error) {
        context.error('Error: subscribeGroupToChildren failed to subscribe', error.message)

        return {
            jsonBody: {message: 'Error: subscribeGroupToChildren failed to subscribe group to children'},
            status: 500
        }
    }

    context.log("Returning successfully from subscribeGroupToChildren")
    
    // 3. If all emails are succesfully subscribed return success
    return {
        jsonBody: { message: "Successfully subscribed group to children email notifications" },
        status: 200
    }
}

async function createRecord(context, name, description, tags, attachments) {
    context.log('Entering createRecord')
    const baseUrl = process.env['backend_url'];
    const frontendUrl = process.env['frontend_url'];
    const deviceKey = await makeEncodedDeviceKey();
    const decodedDeviceKey = decodeKey(deviceKey);

    try {
        const data = {
            blobType: 'deviceInitializer',
            deviceName: name,
            description: description,
            tags: tags,
            children_key: '',
            hasParent: false,
            isPublicKey: false,
        };

        // use uploadProvenance to post the record and any attachments
        await containerClient.createIfNotExists();
        const timestamp = new Date().getTime();
        const body = await uploadProvenance(containerClient, decodedDeviceKey, timestamp, data, attachments, context);
        if (body.oversizedAttachments) {
            context.error('createRecord: returning 400')
            return {
                status: 400,
                jsonBody: {
                    error: `The following file(s) exceed the maximum allowed size of ${MAX_ATTACHMENT_SIZE / (1024 * 1024)}MB: ${body.oversizedAttachments.join(', ')}`,
                    oversizedAttachments: body.oversizedAttachments,
                    attachments: body.attachments
                }
            }
        }

        return `${frontendUrl}/record/${deviceKey}`;

    } catch (error) {
        context.error('createRecord Error: Failed to create record' + error); 
        return '';
    }
}

const RecordCreationOrderSchema = z.object({
    blobType: z.string().optional(),
    deviceName: z.string(),
    description: z.string(),
    children_key: z.union([z.string(), z.array(z.string())]),
    children_name: z.array(z.string()).optional(),
    hasParent: z.boolean().optional(),
    isPublicKey: z.boolean().optional(),
    tags: z.array(z.string()).optional(),
});

export async function createRecordHandler(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    context.log('Entering createRecordHandler')

    const RecordCreationOrderSchema = z.object({
        blobType: z.string().optional(),
        deviceName: z.string(),
        description: z.string(),
        children_key: z.union([z.string(), z.array(z.string())]),
        children_name: z.array(z.string()).optional(),
        hasParent: z.boolean().optional(),
        isPublicKey: z.boolean().optional(),
        tags: z.array(z.string()).optional(),
    });

    try{
        const formData = await request.formData();
        const recordStr = formData.get("provenanceRecord");
        if (typeof recordStr !== "string") {
            throw new Error("Missing provenanceRecord in form data", { cause: 400 });
        }

        let theRequest = JSON.parse(recordStr);
        RecordCreationOrderSchema.parse(theRequest);
        let name = theRequest['deviceName'];
        let description = theRequest['description'];
        let tags = theRequest['tags'];

        // if there's an attachment create a blob to add to the record
        const attachments = new Array<NamedBlob>();
        for (const value of formData.values()) {
            if (typeof value === "string") continue;
            attachments.push({ name: value.name || "attachment", blob: value });
        }

        let recordUrl = await createRecord(context, name, description, tags, attachments)
        context.log(recordUrl)
        context.log('Returning successfully from createRecordHandler')
        return {
            status: 200,
            jsonBody: { recordUrl: recordUrl },
            headers: { "Content-Type": "text/plain" }
        }
    } catch(error) {
        context.error('Returning unsuccessfully from createRecordHandler')
        context.error('createRecordHandler: Failed to create record: ', error.message)
        let message;

        if (error instanceof z.ZodError) {
            message = 'Error: Check argument format.'
            context.error(message)
            context.error('createRecordHandler: returning 400 on zodError')
            return {
                status: 400,
                jsonBody: { data: message },
                headers: { "Content-Type": "text/plain" }
            }
        }

        if (error instanceof SyntaxError) {
            message = 'Error: Check json structure.'
            context.error(message)
            context.error('createRecordHandler: returning 400 on syntaxError')
            return {
                status: 400,
                jsonBody: { data: message },
                headers: { "Content-Type": "text/plain" }
            }
        }

        message = 'Error: Internal server error.'
        context.error(message)
        return {
            status: 500,
            jsonBody: { data: message },
            headers: { "Content-Type": "text/plain" }
        }
    }
}

export async function addEntryHandler(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    context.log('Entering addEntryHandler for /addEntry')
    // no longer permanently consumes the body, instead makes a copy of the request object that enables body consumption and reuse
    // see: https://developer.mozilla.org/en-US/docs/Web/API/Request/clone
    const backendUrl = process.env['backend_url'];
    const requestClone = request.clone();
    const deviceKey = requestClone.params.deviceKey;
    let formData = await requestClone.formData();
    const attachmentValues = formData.values();
    const record = JSON.parse(formData.get("provenanceRecord") as string);

    // Check the first record entry in the provenance to see if the key is a group or not
    const provenance = await getProvenance(request, context);
    if (provenance.status == 400) { return provenance; } // if the key is invalid return an error
    const creationRecord = provenance.jsonBody[provenance.jsonBody.length - 1];
    if (!creationRecord) {
        context.error('addEntryHandler: returning 400')
        return {
            status: 400,
            jsonBody: { error: "Provenance needs to exist before adding entries." }
        }
    }
    const isGroup = Array.isArray(creationRecord.record.children_key);

    // If the entry is marked "send_to_all_children" and the key is a group then add the "sent_to_all_children" tag
    const sendEntryToAllChildren = record.send_to_all_children;
    if (isGroup && sendEntryToAllChildren) {
        record.tags.push("sent_to_all_children");

        // Rebuild our formData to include the new tag
        formData = new FormData();
        formData.append("provenanceRecord", JSON.stringify(record));
        
        for (const attachment of attachmentValues) {
            if (typeof attachment === 'string') continue;
            formData.append(attachment.name, attachment);
        }
    }

    // TODO: Always call directly if possible. 
    // Post the new record entry (calling fetch instead of directly calling the function so we can send the updated formData)
    const response = await fetch(`${backendUrl}${deviceKey}`, {
        method: "POST",
        body: formData,
    });

    // If users are subscribed to notifications email them
    let emailResponse = await notifySubscribers(containerClient, deviceKey, formData, context);
    if (emailResponse.status != 200 && emailResponse.status != 204) { return { status: emailResponse.status } }

    if (response.status !== 200) { return { status: response.status }; }
    let postProvResponse = await response.json();

    // If we're sending the record to all children call notifyChildren
    if (isGroup && sendEntryToAllChildren) {
        const notifChildrenResponse = await notifyChildren(request, context);
        if (notifChildrenResponse.status !== 200) {
            context.error('Returning unsuccessfully from addEntryHandler: could not send to all children, code: ' + notifChildrenResponse.status)
            return {
                status: notifChildrenResponse.status,
                jsonBody: { error: "Record entry was unable to be sent to children." }
            }
        }
    }

    context.log('Returning successfully from addEntryHandler')
    return {
        jsonBody: postProvResponse,
        headers: { "Content-Type": "application/json" }
    }
}


/* ----- API Endpoints Section 2/2: Route Definitions ----- */

// --- GETs --- //

app.get("getAttachment", {
    authLevel: 'anonymous',
    route: 'attachment/{deviceKey}/{attachmentID}',
    handler: getAttachment,
})

app.get("getAttachmentName", {
    authLevel: 'anonymous',
    route: 'attachment/{deviceKey}/{attachmentID}/name',
    handler: getAttachmentName,
})

app.get('getNewDeviceKey', {
    authLevel: 'anonymous',
    route: 'getNewDeviceKey',
    handler: getNewDeviceKey,
})

app.get("getProvenance", {
    authLevel: 'anonymous',
    route: 'provenance/{deviceKey}',
    handler: getProvenance,
})

app.get("getProvenanceAlt", {
    authLevel: 'anonymous',
    route: 'getProvenance/{deviceKey}',
    handler: getProvenance,
})

app.get('getPendingVerification', {
    authLevel: 'anonymous',
    route: 'pendingVerification',
    handler: getPendingVerification,
})

app.get("upgradeProvenance", {
    authLevel: 'anonymous',
    route: 'upgrade/{deviceKey}',
    handler: upgradeProvenanceHandler
})

app.get("getVersion", {
    authLevel: 'anonymous',
    route: 'version',
    handler: getVersion
})

app.get("getConnectionStatus", {
    authLevel: 'anonymous',
    route: 'connectionStatus',
    handler: getConnectionStatus
})


// --- POSTs --- //

app.post("createRecord", {
    authLevel: 'anonymous',
    route: 'createRecord',
    handler: createRecordHandler
})

app.post("createGroup", {
    authLevel: 'anonymous',
    route: 'createGroup',
    handler: createGroupHandler
})

app.post('deleteNotificationEmail', {
    authLevel: 'anonymous',
    route: 'notificationUnsubscribe',
    handler: deleteNotificationEmail,
})

app.post("postProvenance", {
    authLevel: 'anonymous',
    route: 'provenance/{deviceKey}',
    handler: postProvenance
})

app.get("getStatistics", {
    authLevel: 'anonymous',
    route: 'statistics',
    handler: getStatistics
})

app.get("getBrowserStats", {
    authLevel: 'anonymous',
    route: 'stats/browsers',
    handler: getBrowserStats
})

app.post('postEmail', {
    authLevel: 'anonymous',
    route: 'feedbackVolunteer',
    handler: postEmail,
})

app.post('sendToAllChildren', {
    authLevel: 'anonymous',
    route: 'provenance/sendToChildren/{deviceKey}',
    handler: notifyChildren,
})

app.post('recall', {
    authLevel: 'anonymous',
    route: 'recall/{deviceKey}',
    handler: recall,
})

app.post('addEntry', {
    authLevel: 'anonymous',
    route: 'addEntry/{deviceKey}',
    handler: addEntryHandler
})

app.post('postResendCode', {
    authLevel: 'anonymous',
    route: 'resendCode',
    handler: postResendCode,
})

app.post("postNotificationEmail", {
    authLevel: 'anonymous',
    route: 'notificationSubscription',
    handler: postNotificationEmail
})

app.post("postVerifyCode", {
    authLevel: 'anonymous',
    route: 'verifyCode',
    handler: postVerifyCode
})

app.post("notifySubscribers", {
    authLevel: 'anonymous',
    route: 'notifySubscribers/{deviceKey}',
    handler: notifySubscribersHandler
})

app.post("subscribeGroupToChildren", {
    authLevel: 'anonymous',
    route: 'subscribeGroupToChildren',
    handler: subscribeGroupToChildren
})


app.get("getCountryStats", {
    authLevel: 'anonymous',
    route: 'stats/country',
    handler: getCountryStats
})

app.get("getStateStats", {
    authLevel: 'anonymous',
    route: 'stats/state',
    handler: getStateStats
})

app.get("getCityStats", {
    authLevel: 'anonymous',
    route: 'stats/city',
    handler: getCityStats
})
// app.post("subscribeGroupToChildren", {
//     authLevel: 'anonymous',
//     route: 'subscribeGroupToChildren',
//     handler: subscribeGroupToChildren
// })
