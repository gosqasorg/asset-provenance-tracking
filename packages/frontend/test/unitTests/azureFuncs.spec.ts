import * as z from 'zod';
import { describe, expect, it, vi } from 'vitest';
import { makeEncodedDeviceKey } from '../../../backend/src/utils/keyFuncs';
import { confirmRequestFulfilled, stashOfflineRequest, removeOfflineRequest, getFirstQueueItem, removeFirstQueueItem, offlineQueueConsumerWorker } from '~/services/azureFuncs';

async function createRequest (
  name: string,
  description: string
): Promise<[string, FormData, number]> {
  const key = await makeEncodedDeviceKey();
  const record = {
    blobType: 'deviceInitializer',
    deviceName: name,
    description: description,
    tags: [],
    children_key: '',
    hasParent: false,
    isPublicKey: false
  };

  const timestamp = new Date().getTime();
  const formData = new FormData();
  formData.append('provenanceRecord', JSON.stringify(record));
  return [key, formData, timestamp];
}

function resetStashValues(): void {
  // reset the values in localStorage to avoid overlap between tests
  localStorage.setItem('gdt-stash-queued', '');
  localStorage.setItem('gdt-stash-unverified', '');
  localStorage.setItem('gdt-stash-failed', '');
  localStorage.setItem('gdt-stash-fulfilled', '');
}

// Mock global fetch so a real network request isn't made when fetch is called in functions to be tested
const mockFetch = vi.fn();
global.fetch = mockFetch;

// TODO: Update these tests to match new confirmRequestFulfilled layout (Use createRequest instead, need to merge main to handle timestamp!)
// describe("Test confirmRequestFulfilled", () => {
//   it("Test to confirmRequestFulfilled for new record and record entry created offline", async () => {
//     const mockRecord = [{record: {description: 'mockRecord'}}];
//     mockFetch.mockResolvedValue({ok: true, status: 200,json: () => Promise.resolve(mockRecord)})

//     let [recordKey, recordData, timestamp] = await createRequest(
//       'Queued Record',
//       'Test for queue stash'
//     );

//     // const record = {description: 'mockRecord'}
//     // const timestamp = 1796246790958
//     const resultNewRecord = await confirmRequestFulfilled(recordKey, recordData, timestamp)

//     expect(resultNewRecord).toBe(true);
//   })
// });

describe("Stash and Remove Offline Requests", () => {
  it("Stash and Remove from Queue Stash", async () => {
    resetStashValues();
    let [queuedKey, queuedData] = await createRequest(
      'Queued Record',
      'Test for queue stash'
    );

    // Stash the request and confirm it was successful
    stashOfflineRequest(queuedKey, "gdt-stash-queued", queuedData.get('provenanceRecord'));

    let requestFromStash = JSON.parse(localStorage.getItem('gdt-stash-queued') || '{}');
    let queuedRequest = requestFromStash[0];
    expect(requestFromStash.length).toEqual(1);
    expect(queuedRequest["key"]).toEqual(queuedKey);
    expect(queuedRequest["data"]).toStrictEqual(queuedData.get('provenanceRecord'));

    // Try to add the same record twice and confirm it wasn't added
    stashOfflineRequest(queuedKey, "gdt-stash-queued", queuedData.get('provenanceRecord'));

    requestFromStash = JSON.parse(localStorage.getItem('gdt-stash-queued') || '{}');
    queuedRequest = requestFromStash[0];
    expect(requestFromStash.length).toEqual(1);
    expect(queuedRequest["key"]).toEqual(queuedKey);
    expect(queuedRequest["data"]).toStrictEqual(queuedData.get('provenanceRecord'));

    // Remove the request and confirm it was successful
    removeOfflineRequest(queuedKey, "gdt-stash-queued");

    requestFromStash = JSON.parse(localStorage.getItem('gdt-stash-queued') || '{}');
    queuedRequest = requestFromStash[0];
    expect(requestFromStash).toEqual([]);
    expect(queuedRequest).toBeUndefined();
  });

  it("Stash and Remove 2 Requests from Failed Stash", async () => {
    resetStashValues();
    let [failedKey, failedData] = await createRequest(
      'Failed Record',
      'Test for failed stash'
    );
    let [failedKey2, failedData2] = await createRequest(
      'Failed Record 2',
      'Second test for failed stash'
    );

    // Stash 2 failed requests and confirm both were successfully stored
    stashOfflineRequest(failedKey, "gdt-stash-failed", failedData.get('provenanceRecord'));
    stashOfflineRequest(failedKey2, "gdt-stash-failed", failedData2.get('provenanceRecord'));

    let requestFromStash = JSON.parse(localStorage.getItem('gdt-stash-failed') || '{}');
    let failedRequest = requestFromStash[0];
    let failedRequest2 = requestFromStash[1];
    expect(requestFromStash.length).toEqual(2);
    expect(failedRequest["key"]).toEqual(failedKey);
    expect(failedRequest2["key"]).toEqual(failedKey2);
    expect(failedRequest["data"]).toStrictEqual(failedData.get('provenanceRecord'));
    expect(failedRequest2["data"]).toStrictEqual(failedData2.get('provenanceRecord'));

    // Remove both failed requests and confirm they were successfully removed
    removeOfflineRequest(failedKey, "gdt-stash-failed");

    requestFromStash = JSON.parse(localStorage.getItem('gdt-stash-failed') || '{}');
    failedRequest = requestFromStash[0];
    // First request was removed, so the new first request should be failedKey2/failedData2
    expect(requestFromStash.length).toEqual(1);
    expect(failedRequest["key"]).toEqual(failedKey2);
    expect(failedRequest["data"]).toStrictEqual(failedData2.get('provenanceRecord'));

    removeOfflineRequest(failedKey2, "gdt-stash-failed");

    requestFromStash = JSON.parse(localStorage.getItem('gdt-stash-failed') || '{}');
    failedRequest = requestFromStash[0];
    expect(requestFromStash.length).toEqual(0);
    expect(failedRequest).toBeUndefined();
  });

  it("Stash and Remove from Fulfilled Stash", async () => {
    resetStashValues();
    let [fulfilledKey, fulfilledData] = await createRequest(
      'Fulfilled Record',
      'Test for fulfilled stash'
    );

    // Stash the request and confirm it was successful
    stashOfflineRequest(fulfilledKey, "gdt-stash-fulfilled");

    let requestFromStash = localStorage.getItem('gdt-stash-fulfilled') || '';
    let fulfilledKeys = requestFromStash.split(",");
    let returnedKey = fulfilledKeys[0];
    expect(fulfilledKeys.length).toEqual(1);
    expect(returnedKey).toEqual(fulfilledKey);

    // Try to add the same record twice and confirm it wasn't added
    stashOfflineRequest(fulfilledKey, "gdt-stash-fulfilled");

    requestFromStash = localStorage.getItem('gdt-stash-fulfilled') || '';
    fulfilledKeys = requestFromStash.split(",");
    returnedKey = fulfilledKeys[0];
    expect(fulfilledKeys.length).toEqual(1);
    expect(returnedKey).toEqual(fulfilledKey);

    // Remove the request and confirm it was successful
    removeOfflineRequest(fulfilledKey, "gdt-stash-fulfilled");

    requestFromStash = localStorage.getItem('gdt-stash-fulfilled') || '';
    fulfilledKeys = requestFromStash.split(",");
    returnedKey = fulfilledKeys[0];
    expect(requestFromStash).toEqual('');
    expect(returnedKey).toEqual('');
  });
});

describe("Get/Remove First Queued Request", async() => {
  it("Get First Queued Request", async() => {
    resetStashValues();

    // Attempt to get a request when none are in the queue and confirm there's no error
    let firstQueueItem = getFirstQueueItem();
    expect(firstQueueItem).toBeUndefined();

    // Attempt to get the only request in the queue
    let [queuedKey, queuedData] = await createRequest('Queued Record', 'Test record for getFirstQueueItem');
    let [queuedKey2, queuedData2] = await createRequest('Queued Record 2', 'Second test record for getFirstQueueItem');

    stashOfflineRequest(queuedKey, "gdt-stash-queued", queuedData.get('provenanceRecord'));
    firstQueueItem = getFirstQueueItem();

    expect(firstQueueItem["key"]).toEqual(queuedKey);
    expect(firstQueueItem["data"]).toEqual(queuedData.get('provenanceRecord'));

    // Attempt to get the first request of multiple and confirm we got the correct one
    stashOfflineRequest(queuedKey2, "gdt-stash-queued", queuedData2.get('provenanceRecord'));
    firstQueueItem = getFirstQueueItem();

    expect(firstQueueItem["key"]).toEqual(queuedKey);
    expect(firstQueueItem["data"]).toEqual(queuedData.get('provenanceRecord'));
    expect(firstQueueItem["key"]).not.toEqual(queuedKey2);
    expect(firstQueueItem["data"]).not.toEqual(queuedData2.get('provenanceRecord'));
  });

  it("Remove First Queued Request", async() => {
    resetStashValues();

    // Attempt to remove a request when none are in the queue and confirm there's no error
    removeFirstQueueItem();
    let firstQueueItem = getFirstQueueItem();
    expect(firstQueueItem).toBeUndefined();

    // Attempt to remove the only request in the queue
    let [queuedKey, queuedData] = await createRequest('Queued Record', 'Test record for getFirstQueueItem');
    let [queuedKey2, queuedData2] = await createRequest('Queued Record 2', 'Second test record for getFirstQueueItem');

    stashOfflineRequest(queuedKey, "gdt-stash-queued", queuedData.get('provenanceRecord'));
    removeFirstQueueItem();
    firstQueueItem = getFirstQueueItem();
    expect(firstQueueItem).toBeUndefined();

    // Attempt to remove the first request of multiple and confirm we removed the correct one
    stashOfflineRequest(queuedKey, "gdt-stash-queued", queuedData.get('provenanceRecord'));
    stashOfflineRequest(queuedKey2, "gdt-stash-queued", queuedData2.get('provenanceRecord'));
    removeFirstQueueItem();
    firstQueueItem = getFirstQueueItem();

    expect(firstQueueItem["key"]).not.toEqual(queuedKey);
    expect(firstQueueItem["data"]).not.toEqual(queuedData.get('provenanceRecord'));
    expect(firstQueueItem["key"]).toEqual(queuedKey2);
    expect(firstQueueItem["data"]).toEqual(queuedData2.get('provenanceRecord'));
  });
});

describe("Offline Worker Spotty Connection Tests", async() => {
  // Wait for the offline worker to start
  offlineQueueConsumerWorker();
  await new Promise((r) => setTimeout(r, 10000));

  // Test POST failures (offline AND regular failure [aka post failed for another reason])
  it("Test POST Failure", async() => {
    resetStashValues();

    // Mock fetch to return undefined (post comes first so we can generally just mock fetch)
    mockFetch.mockResolvedValue(undefined);

    // Put a record into the queue
    let [queuedKey, queuedData] = await createRequest(
      'POST Offline',
      'Check for record loss on POST failure offline'
    );
    stashOfflineRequest(queuedKey, "gdt-stash-queued", queuedData.get('provenanceRecord'));
    await new Promise((r) => setTimeout(r, 5005));

    // Confirm that fetch ran and that the record is still in the queue
    expect(mockFetch).toHaveLastResolvedWith(undefined);
    let queuedStash = JSON.parse(localStorage.getItem('gdt-stash-queued') || '[]');
    expect(queuedStash.length).toEqual(1);

    // Mock fetch to return 500
    mockFetch.mockResolvedValue({ok: false, status: 500});
    await new Promise((r) => setTimeout(r, 5005));

    // Confirm that the record was moved into the failed stash
    queuedStash = JSON.parse(localStorage.getItem('gdt-stash-queued') || '[]');
    const failedStash = JSON.parse(localStorage.getItem('gdt-stash-failed') || '[]');
    expect(queuedStash.length).toEqual(0);
    expect(failedStash.length).toEqual(1);
  }, 20000);

  // Test GET offline failures (post passes get offline)
  // GET fails offline, then comes back online and succeeds
  it("Test GET Failure Offline Then Success", async() => {
    resetStashValues();

    // Mock post requests to succeed and get requests to return undefined
    mockFetch
      .mockResolvedValueOnce({ok: true, status: 200})  // POST should succeed
      .mockResolvedValue(undefined)  // GET should fail

    // TODO: Need to reimplement this and replace below with it (createRequest needs to create a timestamp)
    // Put a record into the queue
    // let [queuedKey, queuedData] = await createRequest(
    //   'GET Offline',
    //   'Check for record loss on GET failure offline'
    // );
    // stashOfflineRequest(queuedKey, "gdt-stash-queued", queuedData.get('provenanceRecord'));

    let queuedKey = "FL1BcCTptCKMy9SJrpK4eA";
    let queuedData = {"blobType":"deviceRecord","description":"entry6","tags":[],"children_key":""};
    let offlineTimestamp = 1791235398794;
    localStorage.setItem("gdt-stash-queued", '[{"key":"FL1BcCTptCKMy9SJrpK4eA","data":{"blobType":"deviceRecord","description":"entry6","tags":[],"children_key":""},"timestamp":1791235398794}]')
    await new Promise((r) => setTimeout(r, 5005));

    // Confirm that the record was successfully "posted" (index 1 checks the first fetch which was POST)
    expect(mockFetch).toHaveNthResolvedWith(1, {ok: true, status: 200});

    // Confirm the the request was moved to the unverified stash to validate later
    expect(mockFetch).toHaveLastResolvedWith(undefined);
    let queuedStash = JSON.parse(localStorage.getItem('gdt-stash-queued') || '[]');
    let unverifiedStash = JSON.parse(localStorage.getItem('gdt-stash-unverified') || '[]');
    expect(queuedStash.length).toEqual(0);
    expect(unverifiedStash.length).toEqual(1);

    // Mock fetch to pass again and confirm that the record is valid and moved to fulfilled
    const mockRecord = [{record: queuedData, offlineTimestamp: offlineTimestamp}];
    mockFetch
      .mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve(mockRecord)})  // GET should succeed

    await new Promise((r) => setTimeout(r, 5005));
    unverifiedStash = JSON.parse(localStorage.getItem('gdt-stash-unverified') || '[]');
    let fulfilledStash = (localStorage.getItem('gdt-stash-fulfilled') || '').split(",");
    expect(unverifiedStash.length).toEqual(0);
    expect(fulfilledStash.length).toEqual(1);
  }, 20000);

  // GET fails offline, then comes back online and fails
  it("Test GET Failure Offline Then Failure", async() => {
    resetStashValues();

    // Mock post requests to succeed and get requests to return undefined
    mockFetch
      .mockResolvedValueOnce({ok: true, status: 200})  // POST should succeed
      .mockResolvedValue(undefined)  // GET should fail

    // Put a record into the queue
    let [queuedKey, queuedData] = await createRequest(
      'GET Offline',
      'Check for record loss on GET failure offline'
    );
    stashOfflineRequest(queuedKey, "gdt-stash-queued", queuedData.get('provenanceRecord'));
    await new Promise((r) => setTimeout(r, 5005));

    // Confirm that the record was successfully "posted" (index 1 checks the first fetch which was POST)
    expect(mockFetch).toHaveNthResolvedWith(1, {ok: true, status: 200});

    // Confirm the the request was moved to the unverified stash to validate later
    expect(mockFetch).toHaveLastResolvedWith(undefined);
    let queuedStash = JSON.parse(localStorage.getItem('gdt-stash-queued') || '[]');
    let unverifiedStash = JSON.parse(localStorage.getItem('gdt-stash-unverified') || '[]');
    expect(queuedStash.length).toEqual(0);
    expect(unverifiedStash.length).toEqual(1);

    // Mock fetch to fail online (404) and confirm that the record is invalid and moved to failed
    mockFetch
      .mockResolvedValue({ok: false, status: 404})  // GET should fail online

    await new Promise((r) => setTimeout(r, 5005));
    unverifiedStash = JSON.parse(localStorage.getItem('gdt-stash-unverified') || '[]');
    let failedStash = JSON.parse(localStorage.getItem('gdt-stash-failed') || '[]');
    expect(unverifiedStash.length).toEqual(0);
    expect(failedStash.length).toEqual(1);
  }, 20000);

  // Test GET online failures (post passes get 404)
  it("Test GET Failure Online", async() => {
    resetStashValues();

    // Mock post requests to succeed and get requests to return 404
    mockFetch
      .mockResolvedValueOnce({ok: true, status: 200})  // POST should succeed
      .mockResolvedValue({ok: false, status: 404})  // GET should fail

    // Put a record into the queue
    let [queuedKey, queuedData] = await createRequest(
      'GET Online',
      'Check for record loss on GET failure online'
    );
    stashOfflineRequest(queuedKey, "gdt-stash-queued", queuedData.get('provenanceRecord'));
    await new Promise((r) => setTimeout(r, 5005));

    // Confirm that the record was successfully "posted" (index 1 checks the first fetch which was POST)
    expect(mockFetch).toHaveNthResolvedWith(1, {ok: true, status: 200});
    
    // Confirm that the get request failed and the record was moved into the failed stash
    expect(mockFetch).toHaveLastResolvedWith({ok: false, status: 404});
    const queuedStash = JSON.parse(localStorage.getItem('gdt-stash-queued') || '[]');
    const failedStash = JSON.parse(localStorage.getItem('gdt-stash-failed') || '[]');
    expect(queuedStash.length).toEqual(0);
    expect(failedStash.length).toEqual(1);
  }, 20000);
});
