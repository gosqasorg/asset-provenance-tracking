import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { ContainerClient } from "@azure/storage-blob";
import { ClientSecretCredential } from "@azure/identity";
import { containerClient } from '../functions/httpTrigger.js';

const directoryId = process.env["AZURE_TENANT_ID"];
const appRegistrationId = process.env["AZURE_CLIENT_ID"];
const secretValue = process.env["AZURE_CLIENT_SECRET"];
const workspaceId = process.env["AZURE_WORKSPACE_ID"];

// Todo: Create ticket to resolve the below:
// Todo: Rename this file "LogAnalyticsAPIUtils"
// Todo: Note in this file what data is available. 
// Todo: move time trigger and endpoint into httpTrigger
// Todo: Statscache Getters: We can never return blank data. Must check to see if they are null before returning. If their data value is null, kick off an unawaited call to get the data, and return an error with the message "loading". In frontend, catch this and display "Loading", and poll. 

// Helper Function 
async function getToken(): Promise<string> {
    const credential = new ClientSecretCredential(directoryId, appRegistrationId, secretValue);
    const tokenResponse = await credential.getToken("https://api.loganalytics.io/.default");
    return tokenResponse.token;
}

export async function runQuery(name: string,query: string, token: string, context?: InvocationContext): Promise<[string, number][]> {
    const log = context ?? console;
    try {
        log.log(`Gathering Log Analytics for ${name} query`);
        const res = await fetch(
            `https://api.loganalytics.io/v1/workspaces/${workspaceId}/query`, 
            {
                method: "POST",
                headers: { 
                    'Authorization': `Bearer ${token}`, 
                    'Content-Type': 'application/json' },
                body: JSON.stringify({ query }),
        });

        // check if good response
        if (res.ok) {
            const rows = (await res.json())?.tables[0]?.rows
            // check if rows are in a proper array
            if (!Array.isArray(rows)) {
                throw new Error("Response shape of tables.rows[0] isn't correct")
            }

            log.log(`Query returned ${rows.length} rows`);
            return rows
        }
        throw new Error(` Log Analytics returned ${res.status}: ${await res.text()}`)
    } catch(error) {
        throw new Error (`Leaving runQuery: error occurred: ${error}`)
    }
}

export async function queryCount(name: string, query: string, token: string, context?: InvocationContext): Promise<number> {
    const rows = await runQuery(name, query, token, context)
    const val = rows[0]?.[0]
    if (typeof val !== "number"){
        throw new Error (`Leaving queryCount: Expected number got ${JSON.stringify(rows)}`)
    }
    return val;
}

export function findDeviceIdFromName(blobName: string): string {
    // blobNames look like: 'gosqas/63f4b781c0688d83d40908ff368fefa6a2fa4cd470216fd83b3d7d4c642578c0/prov/1a771caa4b15a45ae97b13d7a336e1e9c9ec1c91c70f1dc8f7749440c0af8114'
    // where the id is that last part (before the last slash)
    return blobName.split("/", 4)[1];
}

class StatsCache {
    /*
     * To add data to the cache:
     * 1. Write a function that gets the data
     * 2. Add a new instance variable to hold said data
     * 3. Edit the function to set the instance variable
     * 4. Add a call to the function to usageRefresh, below
     * 5. Add a getter
     */


    // Cache storage variables
    private totals = null;
    private queryStats = null;
    private browserStats = null;
    private failureStats = null;
    private blobCreationTimestamps = null;
    private blobCreationTimestampsSetterIsRunning = false;

    private serverResponseTimes = null;

    // The running update for each cache
    private totalsUpdate = null 
    private queryStatsUpdate = null
    private browserUpdate = null
    private failureUpdate = null
    private serverResponseUpdate = null

    // Getters
    async getTotals(context?: InvocationContext)  {
        // if browser stats isnt filled
        if (this.totals === null) {
            // wait for update, and if its null call the updater function as backup
            await (this.totalsUpdate ??= this.updateTotals(containerClient, context));
        }

        return this.totals
    }

    async getQueryStats(context?: InvocationContext) {
        if (this.queryStats === null) {
            await (this.queryStatsUpdate ??= this.updateStats(context));
        }
        return this.queryStats;
    }

    async getBrowserStats(context?: InvocationContext) {
        if (this.browserStats === null) {
            await (this.browserUpdate ??= this.updateBrowser(context));
        }
        return this.browserStats;
    }

    async getFailureStats(context?: InvocationContext) {
        if (this.failureStats === null) {
            await (this.failureUpdate ??= this.updateFailureStats(context));
        }
        return this.failureStats;
    }

    async getServerResponseStats(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
        if (this.serverResponseTimes === null) {
            await (this.serverResponseUpdate ??= this.updateServerResponseStats(context));
        }
        return { body: JSON.stringify(this.serverResponseTimes), status: 200 };
}

    async getBlobCreationTimestamps(context) {
        context.log('StatsCache.getBlobCreationTimestamps: Called.')

        if(this.blobCreationTimestamps) {
            context.log(`StatsCache.getBlobCreationTimestamps: blobCreationTimestamps is populated! Returning successfully`)
            return {
                data: this.blobCreationTimestamps,
                status: 200,
                message: 'Success'
            }
        }

        context.log('StatsCache.getBlobCreationTimestamps: blobCreationTimestamps is null.')
        context.log('StatsCache.getBlobCreationTimestamps: is setblobCreationTimestamps running?')
        context.log(`StatsCache.getBlobCreationTimestamps: ${this.blobCreationTimestampsSetterIsRunning ? "Yes" : "No"}.`)

        if(!this.blobCreationTimestampsSetterIsRunning) {
            context.log(`StatsCache.getBlobCreationTimestamps: kicking off setblobCreationTimestamps()`)
            await this.setblobCreationTimestamps(context)
            context.log(`StatsCache.getBlobCreationTimestamps: Returned from setblobCreationTimestamps()`)
        }


        return {
            status: 200,
            data: this.blobCreationTimestamps
        }
/*
        context.log(`StatsCache.getBlobCreationTimestamps: 202, loading, try again in 120sec.`)
        return {
            status: 202,
            message: "Loading",
            "Retry-After": 120
        }
*/
    }


    // Updater Functions that get called by the timer trigger below to update the cache storage variables
    async updateTotals(containerClient: ContainerClient, context?: InvocationContext) : Promise<void> {
        const log = context ?? console; // use the context logger if available else use console 
        try {
            log.log("Updating total stats");

            const containerExists = await containerClient.exists();
            let totalRecords = 0;
            let totalAttachments = 0;
            const uniqueRecords = new Set<string>();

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

            this.totals = { totalRecords, totalDevices: uniqueRecords.size, totalAttachments };    
            log.log("Successfully updated total stats");
        } catch (error) {
            this.totalsUpdate = null
            throw new Error (`Error occured while updating total stats: ${error}`)
        }
    }

    async updateStats(context?: InvocationContext) : Promise<void> {
        const log = context ?? console;
        try {
            log.log("Updating query stats");

            let token = await getToken();
            let successful = "AppRequests | where Name == 'postProvenance' |  where ResultCode == 200"

            const timesToCheck = ['ago(1h)', 'ago(24h)', 'ago(7d)']
            let valsAtTimes = [0, 0, 0]

            // Get time-based record entry counts
            for (let v in timesToCheck) {
                valsAtTimes[v] = await queryCount( "updateStats: Time", `${successful} | where TimeGenerated > ${timesToCheck[v]} | count`, token, context);
            }

            let records1h = valsAtTimes[0]
            let records24h = valsAtTimes[1]
            let records7d = valsAtTimes[2]

            // Get time-based unique record counts
            for (let v in timesToCheck) {
                valsAtTimes[v] = await queryCount("updateStats: Unique Records", `${successful} | where TimeGenerated > ${timesToCheck[v]} | distinct Url | count`, token, context);
            }
            let devices1h = valsAtTimes[0]
            let devices24h = valsAtTimes[1]
            let devices7d = valsAtTimes[2]

            const d = new Date()
            let today = d.getDay()  // returns 0-6 (0 is Sunday, 6 is Saturday)
            let minutes = d.getMinutes() / 60
            let hours = d.getHours() + minutes
            let counted = 0
            let recordsPerDayY = [0, 0, 0, 0, 0, 0, 0]

            // Get record entries per day (last 7 days) for the graph
            for (let i = 0; i <= today; i++) {
                let recent = await queryCount("updateStats: Daily Records", `${successful} | where TimeGenerated > ago(${hours}h) | count`, token, context);
                
                // Add the records we found to the current day, subtracting records we already counted
                recordsPerDayY[today - i] = recent - counted
                counted = recent
                hours += 24
            }

            // Get record entries per hour (last 7 days, time in UTC) for the graph
            let recordsPerHourY = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

            for (let hour = 0; hour < 24; hour++) {
                let hourly = await queryCount("updateStats: Hourly Records", `${successful} | where TimeGenerated > ago(7d) | where datetime_part('hour', TimeGenerated) == ${hour} | count`, token, context);
                recordsPerHourY[hour] = hourly
            }

            // Get number of calls to postProvenance that failed in the last 3 months
            let totalFailures = await queryCount("updateStats: Failure Stats", `AppRequests | where Name == 'postProvenance' | where ResultCode != 200 | count`, token, context);

            // Get number of calls to postProvenance that succeeded in the last 3 months
            let totalSuccesses = await queryCount("updateStats: Success Stats", `${successful} | count`, token, context);

            this.queryStats = {records1h, records24h, records7d, devices1h, devices24h, devices7d, recordsPerDayY, recordsPerHourY, totalFailures, totalSuccesses}
            log.log("Successfully updated query stats");
        } catch (error) {
            this.queryStatsUpdate = null
            throw new Error (`Error occured while updating stats: ${error}`)
        }
    }

    async updateBrowser(context?: InvocationContext): Promise<void> {
        const log = context ?? console;
        try {
            log.log("Updating browser stats");

            let token = await getToken();
            const rows = await runQuery("updateBrowser", `
                AppRequests
                | extend ua = tostring(parse_json(Properties)["user_agent.original"])
                | extend UserBrowsers = case(
                    ua contains "ClaudeBot", "ClaudeBot",
                    ua contains "Googlebot", "Googlebot",
                    ua contains "bingbot", "Bingbot",
                    ua contains "Baiduspider", "Baiduspider",
                    ua contains "bot" or ua contains "crawler" or ua contains "spider", "Other bot",
                    ua contains "curl", "curl",
                    ua contains "node", "Node",
                    ua contains "python" or ua contains "Python", "Python",
                    ua contains "MSIE" or ua contains "Trident", "Internet Explorer",
                    ua contains ".NET", ".NET",
                    ua contains "Edg/", "Edge",
                    ua contains "Chrome", "Chrome",
                    ua contains "Firefox", "Firefox",
                    ua contains "Safari", "Safari",
                    ua contains "DuckDuckGo", "DuckDuckGo",
                    ua == "", "Unknown",
                    "Other"
                )
                | summarize count() by UserBrowsers
                | order by count_ desc
            `, token, context);
            

            this.browserStats = rows
            log.log("Successfully updated browser stats");
        } catch (error) {
            this.browserUpdate = null
            throw new Error (`Error occured while updating browser stats: ${error}`)
        }
    }

    async updateFailureStats(context?: InvocationContext): Promise<void> {
        const log = context ?? console;
        try {
            log.log("Updating failure stats");

            let token = await getToken();
            let query = `
            AppExceptions
            | where TimeGenerated > ago(365d)
            | where ExceptionType contains "RpcException"
            | summarize FailureCount = count() by bin(TimeGenerated, 1d)
                `
            const rows = await runQuery("updateFailureStats", query, token, context)
            this.failureStats = rows
            log.log("Successfully updated failure statistics");
        } catch (error) {
            this.failureUpdate = null
            throw new Error (`Error occured while updating failure stats: ${error}`)
        }
    }

    async updateServerResponseStats(context?: InvocationContext): Promise<void> {
        const log = context ?? console;
        try {
            log.log("Updating server response stats");

            const timesToCheck = ['ago(1d)', 'ago(7d)', 'ago(30d)', 'ago(90d)', 'ago(180d)','ago(365d)']
            const indexes = ['oneDay', 'oneWeek', 'oneMonth', 'threeMonths', 'sixMonths', 'oneYear'];
            const serverResults = {
                oneDay: [],
                oneWeek: [],
                oneMonth: [],
                threeMonths: [],
                sixMonths: [],
                oneYear: []
            }
            let token = await getToken();

            for (let v in timesToCheck) {
                const rows = await runQuery("updateServerResponseStats", `
                    AppRequests
                    | where TimeGenerated > ${timesToCheck[v]}
                    | summarize requestCount=sum(ItemCount), avgDuration=avg(DurationMs) by PerformanceBucket
                    | order by avgDuration asc
                    | project-away avgDuration
                `, token, context)

                // Filter the data to the correct format to graph
                let filteredCounts = [];
                for (let rowIndex in rows) {
                    filteredCounts[rowIndex] = { time: rows[rowIndex][0], count: rows[rowIndex][1]};
                }

                serverResults[indexes[v]] = filteredCounts;
            }
            this.serverResponseTimes = serverResults;
            log.log("Successfully updated server response stats");
        } catch (error) {
            this.serverResponseUpdate = null
            throw new Error(`Error occured while updating server response stats: ${error}`)
        }
    }

    async usageRefresh(context?: InvocationContext): Promise<void> {
        // holds the promise for the updater function 
        // so getters await their completion
        // is null if the promise fails

        // waiting for updates
        await Promise.allSettled([
            this.totalsUpdate = this.updateTotals(containerClient, context),
            this.queryStatsUpdate = this.updateStats(context),
            this.browserUpdate = this.updateBrowser(context),
            this.failureUpdate = this.updateFailureStats(context),
            this.serverResponseUpdate = this.updateServerResponseStats(context)
        ])
    }

    // Todo: see inside function
    async setblobCreationTimestamps(context) {
        if(this.blobCreationTimestampsSetterIsRunning) {
            return 
        }
        this.blobCreationTimestampsSetterIsRunning = true

        context.log('setblobCreationTimestamps: Called')

        if(this.blobCreationTimestamps) {// TODO: add timestamp check
            context.log('setblobCreationTimestamps: statistics already set! returning preexisting value')
            context.log(this.blobCreationTimestamps)
            context.log('setblobCreationTimestamps: ^^^ preexisting stats value')
            return this.blobCreationTimestamps
        }
        context.log('setblobCreationTimestamps: statistics not set. Initializing...')

        let i = 0
        context.log(`setblobCreationTimestamps: ${++i}`)

        context.log(`setblobCreationTimestamps: does container exist?`)
        let containerExists;
        try {
            containerExists = await containerClient.exists();
        } catch(error) {
            context.error('setblobCreationTimestamps: Encountered unexpected error! Details to follow:')
            context.error('setblobCreationTimestamps: Note: it may be incorrect env vars leading to an auth fail')
            context.error(error)
            context.error(error.message)
            context.error(JSON.stringify(error))
            return undefined // Calling context needs undefined
        }
        if (!containerExists) { 
            context.log(`setblobCreationTimestamps: No. Exiting.`)
            return undefined // Calling context needs undefined 
        }

        // Build up a JSON return value
        // NOTE: We seem to have to read the properties of the blob to get the
        // metadata.  There is a field called "metadata" on the blob itself
        // which does not contain our metadata. I don't know if this is terribly
        // expensive, or if we could improve it. I insist we should not worry about
        // performance until we measure it to be a problem, but this is an "orang flag"--
        // some caution around this issue is warranted.

        context.log(`setblobCreationTimestamps: Aggregating blob metadata...`)
        let page
        let blob
        let pageNumber = 1
        let pageSize = 2 ** 8
        let promises = []
        for await (page of containerClient.listBlobsFlat().byPage({ maxPageSize: pageSize })) {
            promises.push(this.getDataForPageOfBlobs(page.segment.blobItems, pageNumber, pageSize, context))  // Deliberately not awaited to parallelize longrunning async calls
            context.log(`Processing initiated for blobs ${pageNumber * pageSize} - ${++pageNumber * pageSize}`)
        }
        context.log('setblobCreationTimestamps: Blob metadata aggregated.')

        context.log('setblobCreationTimestamps: Unpacking blob data')
        const records = [];
        for(const promise of promises) {
            records.push(...(await promise))
        }

        // Set
        this.blobCreationTimestamps = records
        this.blobCreationTimestampsSetterIsRunning = false
        context.log('setblobCreationTimestamps: Blob data unpacked and set')

        //context.log(`setblobCreationTimestamps: ${JSON.stringify(records)}`)
        context.log(`setblobCreationTimestamps: got data for ${records.length} blobs`)
        context.log('setblobCreationTimestamps: Returning successfully.')
    }

    async getDataForPageOfBlobs(blobItems, pageNumber, pageSize, context) {
        let i = 0;
        let blob;
        const records = []
        for(blob of blobItems) {
            const blobClient = containerClient.getBlockBlobClient(blob.name);
            const props = await blobClient.getProperties();
            const metadata = props.metadata;
            context.log(JSON.stringify(props.metadata))
            context.log(JSON.stringify(props))

            context.log(`getDataForPageOfBlobs: batch: ${pageNumber}. Item: ${++i + pageNumber * pageSize}, Type: ${blob.name.includes('ttachment') ? "Attachment" : "Record"}, Timestamp: ${metadata.gdttimestamp}`)

            records.push(
                //{ 
                    //createdOn: props.createdOn,
                    //timestamp: 
                    Number.parseInt(metadata.gdttimestamp, 10)
                    //type: `${blob.name.includes('ttachment') ? "Attachment" : "Record"}`
                //}
            );
        }

        return records
    }
}

export const usageStatsCache = new StatsCache();

// fill the cache when the app starts
// app.hook doesnt have an InvocationContext, so we can't pass in context
app.hook.appStart(() => {
    usageStatsCache.usageRefresh()
});

// Timer trigger to refresh usage stats every hour
app.timer('refreshUsageStats', {
    schedule: '0 0 * * * *',
    handler: async (_myTimer, context) => {
        try {
            context.log('Refreshing usage stats cache');
            await usageStatsCache.usageRefresh(context);
        } catch (error) {
            context.error('Error occured while refreshing usage stats cache: ', error)
        }
    },
}); 

app.timer('setServerResponseStats', {
    schedule: '0 0 * * * *',
    runOnStartup: true,
    handler: async (myTimer, context) => { 
        await new Promise(r => setTimeout(r, 600000));  // Lag so as not to collide with others on startup
        await setServerResponseStats(context) 
    }
});

// Timer trigger and endpoint to get and return server response statistics
let serverResponseTimes = {
    oneDay: [],
    oneWeek: [],
    oneMonth: [],
    threeMonths: [],
    sixMonths: [],
    oneYear: []
}

async function setServerResponseStats(context: InvocationContext): Promise<void> {
    try {
        const timesToCheck = ['ago(1d)', 'ago(7d)', 'ago(30d)', 'ago(90d)', 'ago(180d)','ago(365d)']
        const indexes = ['oneDay', 'oneWeek', 'oneMonth', 'threeMonths', 'sixMonths', 'oneYear'];

        for (let v in timesToCheck) {
            const rows = await runQuery(`
                AppRequests
                | where TimeGenerated > ${timesToCheck[v]}
                | summarize requestCount=sum(ItemCount), avgDuration=avg(DurationMs) by PerformanceBucket
                | order by avgDuration asc
                | project-away avgDuration
            `, context)

            // Filter the data to the correct format to graph
            let filteredCounts = [];
            for (let rowIndex in rows) {
                filteredCounts[rowIndex] = { time: rows[rowIndex][0], count: rows[rowIndex][1]};
            }

            serverResponseTimes[indexes[v]] = filteredCounts;
        }
    } catch (error) {
        context.error("setServerResponseStats error:", error);
    }
}

// Shape of the line chart data:
//   points: Array of points, each with: 
//     x: start of the 10 minutes, in ms
//     y: average response time, in ms
//     requestCount: number of requests (used in bubble chart)
//   updatedAt: when the data was last updated
interface ServerResponseTime {
    points: Array<{
        x: number;
        y: number;
        requestCount?: number;
    }>;
    updatedAt: string | null;
}

// The variable that holds the cached server response time data. It's set by setServerResponseTimeSeries, and returned by getServerResponseTime. 
const serverResponseTimeStore: ServerResponseTime = {
    points: [],
    updatedAt: null,
};

// Gets the data from Azure and saves it in serverResponseTimeStore.
async function setServerResponseTimeSeries(context: InvocationContext): Promise<void> {
    try {
        const token = await getToken(); 
        // Query:
        //   1. Start with all requests made to the server
        //   2. Keep only the past year
        //   3. Group them by 10 minutes, and get each group's average duration and request count
        //   4. Return: time, average duration, request count
        const rows = await runQuery("setServerResponseTimeSeries", `
            AppRequests
            | where TimeGenerated > ago(365d)
            | summarize avgRequestDuration=avg(DurationMs), requestCount=count() by bin(TimeGenerated, 10m)
            | project TimeGenerated, avgRequestDuration, requestCount
        `, token, context) as [string, number, number?][];

        if (!rows) {
            throw new Error('Server response time query returned no result');
        }

        // Prepare the query results for the chart:
        //   1. Make one point per row: { x: time in ms, y: average response time in ms, requestCount: number of requests }
        //   2. Remove points with an invalid time, response time, or count
        //   3. Sort from oldest to newest
        const points = rows
            .map(([timeGenerated, avgRequestDuration, requestCount]) => ({
                x: Date.parse(timeGenerated),
                y: Number(avgRequestDuration),
                requestCount: requestCount == null ? undefined : Number(requestCount),
            }))
            .filter(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))
            .filter(({ requestCount }) => requestCount === undefined || (Number.isFinite(requestCount) && requestCount >= 0))
            .sort((a, b) => a.x - b.x);

        serverResponseTimeStore.points = points;
        serverResponseTimeStore.updatedAt = new Date().toISOString();

        context.log(`Updated server response time data with ${points.length} points`);
    } catch (error) {
        context.error("setServerResponseTimeSeries error:", error);
    }
}

// app.timer('setServerResponseStats', {
//     schedule: '0 0 * * * *',
//     runOnStartup: true,
//     handler: (_myTimer, context) => setServerResponseStats(context)
// });

// Refreshes the line chart data every hour
app.timer('setServerResponseTimeSeries', {
    schedule: '0 0 * * * *',
    runOnStartup: true,
    handler: (_myTimer, context) => setServerResponseTimeSeries(context)
});

async function getServerResponseStats(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    return { body: JSON.stringify(serverResponseTimes), status: 200 };
}

app.get("getServerResponse", {
    authLevel: 'anonymous',
    route: 'stats/serverResponse',
    handler: getServerResponseStats
})


// Sends the line chart data to the frontend
async function getServerResponseTime(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
    if (!serverResponseTimeStore.updatedAt) {
        return {
            status: 503,
            jsonBody: { error: 'Server response time data is not available yet' },
        };
    }

    return { status: 200, jsonBody: serverResponseTimeStore };
}

// The endpoint that the frontend calls to get the line chart data
app.get('getServerResponseTime', {
    authLevel: 'anonymous',
    route: 'stats/serverResponseTime',
    handler: getServerResponseTime
})
