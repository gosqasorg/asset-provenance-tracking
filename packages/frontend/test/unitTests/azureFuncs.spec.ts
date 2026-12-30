import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeEncodedDeviceKey } from '../../../backend/src/utils/keyFuncs';
import { getAttachment, getProvenanceOffline, confirmRequestFulfilled, stashOfflineRequest, removeOfflineRequest, getFirstStashItem, removeFirstStashItem, postProvenance, getProvenance, updateOfflineFeatureFlag, offlineQueueConsumerWorker } from '~/services/azureFuncs';
import OfflineEdits from '~/pages/offline-edits.vue';
import Index from '~/pages/index.vue';
import CreateDevice from '~/components/Forms/CreateDevice.vue';

async function createRequest (
  name: string,
  description: string
): Promise<[string, FormData]> {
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

  const formData = new FormData();
  formData.append('provenanceRecord', JSON.stringify(record));
  return [key, formData];
}

async function createGroupRequest (
  name: string,
  description: string
): Promise<[string, FormData]> {
  const key = await makeEncodedDeviceKey();
  const record = {
    blobType: 'deviceInitializer',
    deviceName: name,
    description: description,
    tags: [],
    children_key: [],
    children_name: [],
    hasParent: false,
    isPublicKey: false
  };

  const formData = new FormData();
  formData.append('provenanceRecord', JSON.stringify(record));
  return [key, formData];
}

function resetStashValues(): void {
  // reset the values in localStorage to avoid overlap between tests
  localStorage.removeItem('gdt-stash-queued');
  localStorage.removeItem('gdt-stash-unverified');
  localStorage.removeItem('gdt-stash-failed');
  localStorage.removeItem('gdt-stash-fulfilled');
}

describe("Button Click Experiment", () => {
  // Note: These test use the vue test utils to interact with page elements
  it("Click Button and Detect Page Change", async () => {
    // Mock and spy on the router's push function
    const mockPush = vi.fn();

    // Mount the component with the mocked router (wrapper lets us interact with the page)
    const wrapper = mount(Index, {
      global: {
        stubs: ['RouterLink'], // Replaces RouterLink with a dummy so it doesn't attempt to load
        mocks: {
          $router: { push: mockPush },
          $route: { path: '/' }
        }
      }
    });

    // Grab the 'view our pilot program' button and click it
    await wrapper.find('#latest-news-button').trigger('click');

    // Confirm the button attempted to navigate to the correct page
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/dmdm');
  });

  it("Click Checkbox and Detect Visual Change", async () => {
    // Mock and spy on the router's push function
    const mockPush = vi.fn();
    const wrapper = mount(CreateDevice, {
      global: {
        stubs: ['RouterLink'],
        mocks: {
          $router: { push: mockPush },
          $route: { path: '/gdt' }
        }
      }
    });

    // Confirm the email input section is hidden
    expect(wrapper.find('#feedback-email-input').exists()).toBe(false);

    // 'Click' on the checkbox
    await wrapper.find('#notify-all').setValue(true);

    // Confirm the email input section appears
    expect(wrapper.find('#feedback-email-input').exists()).toBe(true);
  });
});

// Mock global fetch so a real network request isn't made when fetch is called in functions to be tested
// And disable the feature flag
const mockFetch = vi.fn();
global.fetch = mockFetch;
updateOfflineFeatureFlag(true);

// test for the getAttachment function
describe("getAttachment decoding", () => {
    it('decodes encoded attachment header correctly', async () => {
    const originalName = '🎲.png';
    mockFetch.mockResolvedValue({
      headers: new Headers({'Attachment-Name': encodeURIComponent(originalName)}),
      blob: () => Promise.resolve(new Blob(['data'], { type: 'image/png' }))
    });

    const key = await makeEncodedDeviceKey();
    const result = await getAttachment('http://test', key, 'testid');

    expect(result.fileName).toBe(originalName);
    
  });

})

describe("Stash and Remove Offline Requests", () => {
  it("Stash and Remove from Queue Stash", async () => {
    resetStashValues();
    let [queuedKey, queuedData] = await createRequest(
      'Queued Record',
      'Test for queue stash'
    );
    let provenanceRecord = JSON.parse(queuedData.get('provenanceRecord') as string);

    // Stash the request and confirm it was successful
    stashOfflineRequest(queuedKey, "gdt-stash-queued", provenanceRecord);

    let requestFromStash = JSON.parse(localStorage.getItem('gdt-stash-queued') || '[]');
    let queuedRequest = requestFromStash[0];
    expect(requestFromStash.length).toEqual(1);
    expect(queuedRequest["key"]).toEqual(queuedKey);
    expect(queuedRequest["data"]).toStrictEqual(provenanceRecord);

    // Try to add the same record twice and confirm it wasn't added
    stashOfflineRequest(queuedKey, "gdt-stash-queued", provenanceRecord);

    requestFromStash = JSON.parse(localStorage.getItem('gdt-stash-queued') || '[]');
    queuedRequest = requestFromStash[0];
    expect(requestFromStash.length).toEqual(1);
    expect(queuedRequest["key"]).toEqual(queuedKey);
    expect(queuedRequest["data"]).toStrictEqual(provenanceRecord);

    // Remove the request and confirm it was successful
    removeOfflineRequest(queuedRequest, "gdt-stash-queued");

    requestFromStash = JSON.parse(localStorage.getItem('gdt-stash-queued') || '[]');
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
    let provenanceRecord = JSON.parse(failedData.get('provenanceRecord') as string);
    let provenanceRecord2 = JSON.parse(failedData2.get('provenanceRecord') as string);

    // Stash 2 failed requests and confirm both were successfully stored
    stashOfflineRequest(failedKey, "gdt-stash-failed", provenanceRecord);
    stashOfflineRequest(failedKey2, "gdt-stash-failed", provenanceRecord2);

    let requestFromStash = JSON.parse(localStorage.getItem('gdt-stash-failed') || '[]');
    let failedRequest = requestFromStash[0];
    let failedRequest2 = requestFromStash[1];
    expect(requestFromStash.length).toEqual(2);
    expect(failedRequest["key"]).toEqual(failedKey);
    expect(failedRequest2["key"]).toEqual(failedKey2);
    expect(failedRequest["data"]).toStrictEqual(provenanceRecord);
    expect(failedRequest2["data"]).toStrictEqual(provenanceRecord2);

    // Remove both failed requests and confirm they were successfully removed
    removeOfflineRequest(failedRequest, "gdt-stash-failed");

    requestFromStash = JSON.parse(localStorage.getItem('gdt-stash-failed') || '[]');
    failedRequest = requestFromStash[0];
    // First request was removed, so the new first request should be failedKey2/failedData2
    expect(requestFromStash.length).toEqual(1);
    expect(failedRequest["key"]).toEqual(failedKey2);
    expect(failedRequest["data"]).toStrictEqual(provenanceRecord2);

    removeOfflineRequest(failedRequest2, "gdt-stash-failed");

    requestFromStash = JSON.parse(localStorage.getItem('gdt-stash-failed') || '[]');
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
    let provenanceRecord = JSON.parse(fulfilledData.get('provenanceRecord') as string);

    // Stash the request and confirm it was successful
    stashOfflineRequest(fulfilledKey, "gdt-stash-fulfilled", provenanceRecord);

    let requestFromStash = JSON.parse(localStorage.getItem('gdt-stash-fulfilled') || '[]');
    let fulfilledRequest = requestFromStash[0];
    expect(requestFromStash.length).toEqual(1);
    expect(fulfilledRequest["key"]).toEqual(fulfilledKey);
    expect(fulfilledRequest["data"]).toStrictEqual(provenanceRecord);

    // Try to add the same record twice and confirm it wasn't added
    stashOfflineRequest(fulfilledKey, "gdt-stash-fulfilled", provenanceRecord);

    requestFromStash = JSON.parse(localStorage.getItem('gdt-stash-fulfilled') || '[]');
    fulfilledRequest = requestFromStash[0];
    expect(requestFromStash.length).toEqual(1);
    expect(fulfilledRequest["key"]).toEqual(fulfilledKey);
    expect(fulfilledRequest["data"]).toStrictEqual(provenanceRecord);

    // Remove the request and confirm it was successful
    removeOfflineRequest(fulfilledRequest, "gdt-stash-fulfilled");

    requestFromStash = JSON.parse(localStorage.getItem('gdt-stash-fulfilled') || '{}');
    fulfilledRequest = requestFromStash[0];
    expect(requestFromStash.length).toEqual(0);
    expect(requestFromStash).toEqual([]);
    expect(fulfilledRequest).toBeUndefined();
  });
});

describe("Get/Remove First Queued Request", async() => {
  it("Get First Queued Request", async() => {
    resetStashValues();

    // Attempt to get a request when none are in the queue and confirm there's no error
    let firstQueueItem = getFirstStashItem("gdt-stash-queued");
    expect(firstQueueItem).toBeUndefined();

    // Attempt to get the only request in the queue
    let [queuedKey, queuedData] = await createRequest('Queued Record', 'Test record for getFirstStashItem');
    let [queuedKey2, queuedData2] = await createRequest('Queued Record 2', 'Second test record for getFirstStashItem');
    let provenanceRecord = JSON.parse(queuedData.get('provenanceRecord') as string);
    let provenanceRecord2 = JSON.parse(queuedData2.get('provenanceRecord') as string);

    stashOfflineRequest(queuedKey, "gdt-stash-queued", provenanceRecord);
    firstQueueItem = getFirstStashItem("gdt-stash-queued");

    expect(firstQueueItem["key"]).toEqual(queuedKey);
    expect(firstQueueItem["data"]).toEqual(provenanceRecord);

    // Attempt to get the first request of multiple and confirm we got the correct one
    stashOfflineRequest(queuedKey2, "gdt-stash-queued", provenanceRecord2);
    firstQueueItem = getFirstStashItem("gdt-stash-queued");

    expect(firstQueueItem["key"]).toEqual(queuedKey);
    expect(firstQueueItem["data"]).toEqual(provenanceRecord);
    expect(firstQueueItem["key"]).not.toEqual(queuedKey2);
    expect(firstQueueItem["data"]).not.toEqual(provenanceRecord2);
  });
});

describe("postProvenance, getProvenance, and getProvenanceOffline", () => {
  it("Test postProvenance Offline Stashing", async () => {
    // Create a provenance to stash
    resetStashValues();
    let [key, data] = await createRequest(
      'postProvenance Offline Stashing Test',
      'Test to confirm postProv stashes records while offline'
    );
    let provenanceRecord = JSON.parse(data.get('provenanceRecord') as string);

    // Mock fetch to be offline and attempt to post the record
    mockFetch.mockResolvedValue(undefined);
    try {
      await postProvenance(key, provenanceRecord, []);
      expect.fail("Expected postProvenance to fail offline to test offline mode features");
    } catch (error) {
      expect(error).toEqual(new Error('Status 202: User is offline but the record has been stashed'));
    }

    // Confirm that the record was stashed and can be retreived by our other functions
    let provenance = (await getProvenance(key))[0] || {record: ""};
    let requestsFromStash = JSON.parse(localStorage.getItem('gdt-stash-queued') || '[]');
    let stashedProvenance = requestsFromStash[0];
    expect(requestsFromStash.length).toEqual(1);
    expect(stashedProvenance["key"]).toEqual(key);
    expect(provenance["record"]).toStrictEqual(provenanceRecord);
    expect(stashedProvenance["data"]).toStrictEqual(provenanceRecord);
  });

  it("Test getProvenance Offline Mode", async () => {
    // Create a provenance to stash
    resetStashValues();
    let [key, data] = await createRequest(
      'getProvenance Offline Mode Test',
      'Test for the getProvenance\'s offline mode'
    );
    let provenanceRecord = JSON.parse(data.get('provenanceRecord') as string);

    // Mock fetch, "post" the record, then mock offline
    mockFetch.mockResolvedValue({ok: true, status: 200,json: () => Promise.resolve(provenanceRecord)});
    await postProvenance(key, provenanceRecord, []);
    mockFetch.mockResolvedValue(undefined);

    // Call getProvenance without stashing and confirm it throws an error as usual
    try {
      let provenance = await getProvenance(key);
      expect.fail("Expected getProvenance to fail offline to test offline mode features", provenance);
    } catch (error) {
      expect(error).toEqual(new Error('Could not connect to the server, check your internet connection and try again'));
    }
    
    // Stash the record and confirm getProvenance now returns it, even while offline
    stashOfflineRequest(key, "gdt-stash-queued", provenanceRecord);

    let provenance = (await getProvenance(key))[0] || {record: ""};
    let requestsFromStash = JSON.parse(localStorage.getItem('gdt-stash-queued') || '[]');
    let stashedProvenance = requestsFromStash[0];
    expect(requestsFromStash.length).toEqual(1);
    expect(stashedProvenance["key"]).toEqual(key);
    expect(provenance["record"]).toStrictEqual(provenanceRecord);
    expect(stashedProvenance["data"]).toStrictEqual(provenanceRecord);
  });

  it("Test getProvenanceOffline", async () => {
    // Create a provenance to stash
    resetStashValues();
    let [key, data] = await createRequest(
      'getProvenanceOffline Test',
      'Test for the getProvenanceOffline function'
    );
    let provenanceRecord = JSON.parse(data.get('provenanceRecord') as string);

    // Stash the provenance and confirm getProvenanceOffline can retreive it
    stashOfflineRequest(key, "gdt-stash-queued", provenanceRecord);
    let stashedProvenance = getProvenanceOffline(key);
    let stashedRecord = stashedProvenance[0] || {record: ""};
    expect(stashedProvenance.length).toBe(1);
    expect(stashedRecord["record"]).toStrictEqual(provenanceRecord);

    // Add a second record to the provenance (wait a few seconds so the timestamp isn't identical)
    await new Promise((r) => setTimeout(r, 1000));
    const provenanceRecord2 = {
      blobType: 'deviceInitializer',
      deviceName: 'getProvenanceOffline Test 2',
      description: 'Test for multiple records in the getProvenanceOffline function',
      tags: [],
      children_key: '',
      hasParent: false,
      isPublicKey: false
    };

    // Stash the new provenance and confirm getProvenanceOffline can retreive both of them
    stashOfflineRequest(key, "gdt-stash-queued", provenanceRecord2);
    stashedProvenance = getProvenanceOffline(key);
    stashedRecord = stashedProvenance[1] || {record: ""};
    let stashedRecord2 = stashedProvenance[0] || {record: ""};
    expect(stashedProvenance.length).toBe(2);
    expect(stashedRecord["record"]).toStrictEqual(provenanceRecord);
    expect(stashedRecord2["record"]).toStrictEqual(provenanceRecord2);

    // Attempt to get a provenance that was not stashed and confirm it returns nothing
    stashedProvenance = getProvenanceOffline("123456789101112asdfghi");
    expect(stashedProvenance).toEqual([]);

    stashedProvenance = getProvenanceOffline("invalidKey");
    expect(stashedProvenance).toEqual([]);
  });
});

describe("Create Records/Groups Offline", async () => {
  it ("Create Multiple Records/Groups While Offline", async () => {
    resetStashValues();

    // Manually call the worker and wait for it to start (takes 15 seconds to start, rest of the time is in the tests)
    offlineQueueConsumerWorker();
    await new Promise((r) => setTimeout(r, 10000));

    mockFetch.mockResolvedValue(undefined);

    // Create two records
    const offlineRequests = [];
    let [recordKey, recordData] = await createRequest(
      'Offline Records Test',
      '1: Test to see if we can create multiple records while offline'
    );
    let [recordKey2, recordData2] = await createRequest(
      'Offline Records Test 2',
      '2: Test to see if we can create multiple records while offline'
    );
    let provenanceRecord = JSON.parse(recordData.get('provenanceRecord') as string);
    let provenanceRecord2 = JSON.parse(recordData2.get('provenanceRecord') as string);
    offlineRequests.push({"key": recordKey, "data": provenanceRecord});
    offlineRequests.push({"key": recordKey2, "data": provenanceRecord2});

    // Create two groups
    let [groupKey, groupData] = await createGroupRequest(
      'Offline Groups Test',
      '1: Test to see if we can create multiple groups while offline'
    );
    let [groupKey2, groupData2] = await createGroupRequest(
      'Offline Groups Test 2',
      '2: Test to see if we can create multiple groups while offline'
    );
    let provenanceGroup = JSON.parse(groupData.get('provenanceRecord') as string);
    let provenanceGroup2 = JSON.parse(groupData2.get('provenanceRecord') as string);
    offlineRequests.push({"key": groupKey, "data": provenanceGroup});
    offlineRequests.push({"key": groupKey2, "data": provenanceGroup2});

    // Attempt to post the records and groups while offline
    for (let request of offlineRequests) {
      try {
        await postProvenance(request["key"], request["data"], []);
        expect.fail("Expected postProvenance to fail offline to test offline mode features");
      } catch (error) {
        expect(error).toEqual(new Error('Status 202: User is offline but the record has been stashed'));
      }
    }

    // Confirm the records and groups are now stored in the queue stash
    let requestsFromQueue = JSON.parse(localStorage.getItem('gdt-stash-queued') || '[]');
    expect(requestsFromQueue.length).toEqual(4);

    let stashedRecordRequest = requestsFromQueue[0];
    let stashedRecordRequest2 = requestsFromQueue[1];
    expect(stashedRecordRequest["key"]).toEqual(recordKey);
    expect(stashedRecordRequest["data"]).toStrictEqual(provenanceRecord);
    expect(stashedRecordRequest2["key"]).toEqual(recordKey2);
    expect(stashedRecordRequest2["data"]).toStrictEqual(provenanceRecord2);

    let stashedGroupRequest = requestsFromQueue[2];
    let stashedGroupRequest2 = requestsFromQueue[3];
    expect(stashedGroupRequest["key"]).toEqual(groupKey);
    expect(stashedGroupRequest["data"]).toStrictEqual(provenanceGroup);
    expect(stashedGroupRequest2["key"]).toEqual(groupKey2);
    expect(stashedGroupRequest2["data"]).toStrictEqual(provenanceGroup2);

    // Go back online and wait for the worker to create the records/groups
    // (using the timestamps from postProv's call to stashOfflineRequest in our mock so that confirmRequestFulfilled will work)
    const mockedGetReturn = [
      {"record": provenanceRecord, "offlineTimestamp": stashedRecordRequest["timestamp"]}, {"record": provenanceRecord2, "offlineTimestamp": stashedRecordRequest2["timestamp"]},
      {"record": provenanceGroup, "offlineTimestamp": stashedGroupRequest["timestamp"]}, {"record": provenanceGroup2, "offlineTimestamp": stashedGroupRequest2["timestamp"]}
    ];
    mockFetch.mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve(mockedGetReturn)});
    await new Promise((r) => setTimeout(r, 6000));

    // Confirm the records/groups are no longer in the queue stash
    requestsFromQueue = JSON.parse(localStorage.getItem('gdt-stash-queued') || '[]');
    expect(requestsFromQueue.length).toEqual(0);

    // Confirm the records/groups are in the fulfilled stash
    let fulfilledKeys = JSON.parse(localStorage.getItem('gdt-stash-fulfilled') || '[]');
    expect(fulfilledKeys.length).toEqual(4);

    let fulfilledRecordKey = fulfilledKeys[0];
    let fulfilledRecordKey2 = fulfilledKeys[1];
    expect(fulfilledRecordKey.key).toEqual(recordKey);
    expect(fulfilledRecordKey2.key).toEqual(recordKey2);

    let fulfilledGroupKey = fulfilledKeys[2];
    let fulfilledGroupKey2 = fulfilledKeys[3];
    expect(fulfilledGroupKey.key).toEqual(groupKey);
    expect(fulfilledGroupKey2.key).toEqual(groupKey2);
  }, 40000);

  it ("Fail To Create Records/Groups While Offline", async () => {
    resetStashValues();
    mockFetch.mockResolvedValue(undefined);

    // Create two records
    const offlineRequests = [];
    let [recordKey, recordData] = await createRequest(
      'Offline Failed Records Test',
      '1: Test to see if records that fail from the queue are moved to the failed stash'
    );
    let [recordKey2, recordData2] = await createRequest(
      'Offline Failed Records Test 2',
      '2: Test to see if records that fail from the queue are moved to the failed stash'
    );
    let provenanceRecord = JSON.parse(recordData.get('provenanceRecord') as string);
    let provenanceRecord2 = JSON.parse(recordData2.get('provenanceRecord') as string);
    offlineRequests.push({"key": recordKey, "data": provenanceRecord});
    offlineRequests.push({"key": recordKey2, "data": provenanceRecord2});

    // Create two groups
    let [groupKey, groupData] = await createGroupRequest(
      'Offline Failed Groups Test',
      '1: Test to see if groups that fail from the queue are moved to the failed stash'
    );
    let [groupKey2, groupData2] = await createGroupRequest(
      'Offline Failed Groups Test 2',
      '2: Test to see if groups that fail from the queue are moved to the failed stash'
    );
    let provenanceGroup = JSON.parse(groupData.get('provenanceRecord') as string);
    let provenanceGroup2 = JSON.parse(groupData2.get('provenanceRecord') as string);
    offlineRequests.push({"key": groupKey, "data": provenanceGroup});
    offlineRequests.push({"key": groupKey2, "data": provenanceGroup2});

    // Attempt to post the records and groups while offline
    for (let request of offlineRequests) {
      try {
        await postProvenance(request["key"], request["data"], []);
        expect.fail("Expected postProvenance to fail offline to test offline mode features");
      } catch (error) {
        expect(error).toEqual(new Error('Status 202: User is offline but the record has been stashed'));
      }
    }

    // Confirm the records and groups are now stored in the queue stash
    let requestsFromQueue = JSON.parse(localStorage.getItem('gdt-stash-queued') || '[]');
    expect(requestsFromQueue.length).toEqual(4);

    let stashedRecordRequest = requestsFromQueue[0];
    let stashedRecordRequest2 = requestsFromQueue[1];
    expect(stashedRecordRequest["key"]).toEqual(recordKey);
    expect(stashedRecordRequest["data"]).toStrictEqual(provenanceRecord);
    expect(stashedRecordRequest2["key"]).toEqual(recordKey2);
    expect(stashedRecordRequest2["data"]).toStrictEqual(provenanceRecord2);

    let stashedGroupRequest = requestsFromQueue[2];
    let stashedGroupRequest2 = requestsFromQueue[3];
    expect(stashedGroupRequest["key"]).toEqual(groupKey);
    expect(stashedGroupRequest["data"]).toStrictEqual(provenanceGroup);
    expect(stashedGroupRequest2["key"]).toEqual(groupKey2);
    expect(stashedGroupRequest2["data"]).toStrictEqual(provenanceGroup2);

    // Go back online, mock post failure, then wait for the worker to attempt to create the records/groups
    mockFetch.mockResolvedValue({ok: false, status: 400});
    await new Promise((r) => setTimeout(r, 10000));

    // Confirm the records/groups are no longer in the queue stash
    requestsFromQueue = JSON.parse(localStorage.getItem('gdt-stash-queued') || '[]');
    expect(requestsFromQueue.length).toEqual(0);

    // Confirm the records/groups are in the failed stash and not the fulfilled stash
    let fulfilledKeys = localStorage.getItem('gdt-stash-fulfilled');
    expect(fulfilledKeys).toBeNull();
    let failedRequests = JSON.parse(localStorage.getItem('gdt-stash-failed') || '[]');
    expect(failedRequests.length).toEqual(4);

    let failedRecord = failedRequests[0];
    let failedRecord2 = failedRequests[1];
    expect(failedRecord["key"]).toEqual(recordKey);
    expect(failedRecord["data"]).toStrictEqual(provenanceRecord);
    expect(failedRecord2["key"]).toEqual(recordKey2);
    expect(failedRecord2["data"]).toStrictEqual(provenanceRecord2);

    let failedGroup = failedRequests[2];
    let failedGroup2 = failedRequests[3];
    expect(failedGroup["key"]).toEqual(groupKey);
    expect(failedGroup["data"]).toStrictEqual(provenanceGroup);
    expect(failedGroup2["key"]).toEqual(groupKey2);
    expect(failedGroup2["data"]).toStrictEqual(provenanceGroup2);
  }, 30000);
});

describe("Test confirmRequestFulfilled", async () => {
  it("Test confirmRequestFulfilled successfully verifying a new record", async () => {
    // Turn off the worker from the previous test
    localStorage.setItem('gdt-offline-worker-active', 'false');
    await new Promise((r) => setTimeout(r, 8000));

    // Clear old stash values
    resetStashValues();

    let [recordKey, recordData] = await createRequest(
      'Unverified Record',
      'Test for confirmRequestFulfilled'
    );

    // Mock fetch as if the record has already been created (so getProvenance would return it)
    const timestamp = new Date().getTime();
    const record = JSON.parse(recordData.get('provenanceRecord') as string);
    mockFetch.mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve([{"record": record, "offlineTimestamp": timestamp}])});

    // Make sure that confirmRequestFulfilled returned true
    const recordValid = await confirmRequestFulfilled(recordKey, record, timestamp)
    expect(recordValid).toBe(true);
  }, 30000);

  it("Test confirmRequestFulfilled failing to verify a new record", async () => {
    resetStashValues();

    let [recordKey, recordData] = await createRequest(
      'Unverified Record',
      'Test for confirmRequestFulfilled'
    );

    // Mock fetch to throw an error
    const timestamp = new Date().getTime();
    const record = JSON.parse(recordData.get('provenanceRecord') as string);
    mockFetch.mockResolvedValue({
        status: 500,
        statusText: "Mock fetch failure"
    });

    // Make sure that confirmRequestFulfilled threw the mocked error
    try {
      await confirmRequestFulfilled(recordKey, record, timestamp)
      expect.fail('Expected confirmRequestFulfilled to throw a mocked error to test error handling');
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      expect(errorMessage).toBe("500 Mock fetch failure");
    }

    // Mock fetch to succeed but return a non-matching record
    const nonMatchingTimestamp = new Date().getTime() + 5;
    mockFetch.mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve([{"record": record, "offlineTimestamp": nonMatchingTimestamp}])});

    // Make sure that confirmRequestFulfilled returned false (since the record wasn't in the returned provenance)
    const recordValid = await confirmRequestFulfilled(recordKey, record, timestamp)
    expect(recordValid).toBe(false);
  });
});

describe("Offline Worker Spotty Connection Tests", async() => {
  // Test POST failures (offline AND regular failure [aka post failed for another reason])
  it("Test POST Failure", async() => {
    resetStashValues();

    // Wait for the offline worker to start
    expect(localStorage.getItem('gdt-offline-worker-active')).toBe('false');
    offlineQueueConsumerWorker();
    await vi.waitFor(() => expect(localStorage.getItem('gdt-offline-worker-active')).toBe('true'), { timeout: 20000, interval: 50 });

    // Mock fetch to return undefined (post comes first so we can generally just mock fetch)
    mockFetch.mockResolvedValue(undefined);

    // Put a record into the queue
    let [queuedKey, queuedData] = await createRequest(
      'POST Offline',
      'Check for record loss on POST failure offline'
    );
    let queuedRecord = JSON.parse(queuedData.get('provenanceRecord') as string);
    stashOfflineRequest(queuedKey, "gdt-stash-queued", queuedRecord);
    await new Promise((r) => setTimeout(r, 6000));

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
  }, 40000);

  // Test GET offline failures (post passes get offline)
  // GET fails offline, then comes back online and succeeds
  it("Test GET Failure Offline Then Success", async() => {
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
    let queuedRecord = JSON.parse(queuedData.get('provenanceRecord') as string);

    // stashOfflineRequest generates a timestamp, which is why we grab the queued record after stashing
    stashOfflineRequest(queuedKey, "gdt-stash-queued", queuedRecord);
    let queuedRequest = JSON.parse(localStorage.getItem("gdt-stash-queued") || '[]');
    
    await new Promise((r) => setTimeout(r, 7000));

    // Confirm that the record was successfully "posted" (index 1 checks the first fetch which was POST)
    expect(mockFetch).toHaveNthResolvedWith(1, {ok: true, status: 200});

    // Confirm the the request was moved to the unverified stash to validate later
    expect(mockFetch).toHaveLastResolvedWith(undefined);
    let queuedStash = JSON.parse(localStorage.getItem('gdt-stash-queued') || '[]');
    let unverifiedStash = JSON.parse(localStorage.getItem('gdt-stash-unverified') || '[]');
    expect(queuedStash.length).toEqual(0);
    expect(unverifiedStash.length).toEqual(1);

    // Mock fetch to pass again and confirm that the record is valid and moved to fulfilled
    const mockRecord = [{record: queuedData, offlineTimestamp: queuedRequest["timestamp"]}];
    mockFetch
      .mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve(mockRecord)})  // GET should succeed

    await new Promise((r) => setTimeout(r, 5005));
    unverifiedStash = JSON.parse(localStorage.getItem('gdt-stash-unverified') || '[]');
    let fulfilledStash = (localStorage.getItem('gdt-stash-fulfilled') || '').split(",");
    expect(unverifiedStash.length).toEqual(0);
    expect(fulfilledStash.length).toEqual(1);
  }, 20000);

  // GET fails offline, then comes back online and fails (404 not found)
  it("Test GET Failure Offline Then Failure (404 Not Found)", async() => {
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
    let queuedRecord = JSON.parse(queuedData.get('provenanceRecord') as string);
    stashOfflineRequest(queuedKey, "gdt-stash-queued", queuedRecord);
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

  // GET fails offline, then comes back online and fails (record returned doesn't match queued)
  it("Test GET Failure Offline Then Failure (Record Doesn't Match)", async() => {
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
    let queuedRecord = JSON.parse(queuedData.get('provenanceRecord') as string);
    stashOfflineRequest(queuedKey, "gdt-stash-queued", queuedRecord);
    await new Promise((r) => setTimeout(r, 5005));

    // Confirm that the record was successfully "posted" (index 1 checks the first fetch which was POST)
    expect(mockFetch).toHaveNthResolvedWith(1, {ok: true, status: 200});

    // Confirm the the request was moved to the unverified stash to validate later
    expect(mockFetch).toHaveLastResolvedWith(undefined);
    let queuedStash = JSON.parse(localStorage.getItem('gdt-stash-queued') || '[]');
    let unverifiedStash = JSON.parse(localStorage.getItem('gdt-stash-unverified') || '[]');
    expect(queuedStash.length).toEqual(0);
    expect(unverifiedStash.length).toEqual(1);

    // Mock fetch to succeed but return the wrong record, then confirm that the record was moved to failed
    const nonMatchingTimestamp = new Date().getTime() + 5;
    const mockRecord = [{record: queuedData, offlineTimestamp: nonMatchingTimestamp}];
    mockFetch
      .mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve(mockRecord)})  // GET should succeed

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
    let queuedRecord = JSON.parse(queuedData.get('provenanceRecord') as string);
    stashOfflineRequest(queuedKey, "gdt-stash-queued", queuedRecord);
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

describe("Confirm offline edits page buttons do not interrupt the worker", async() => {
  it("Dismiss all edits, Dismiss published edits, and Dismiss edit buttons", async() => {
    resetStashValues();

    // Turn off the worker
    localStorage.setItem('gdt-offline-worker-active', 'false');
    await new Promise((r) => setTimeout(r, 6000));

    const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const timestamp = new Date().getTime();

    // Mock fetch once to post the record after a delay (so we have time to click buttons before the record is done creating)
    const mockRecord = [{record: {blobType: 'deviceInitializer'}}];

    // Mock the first two calls to connectionStatus (checking if we're online/offline) so we can add a delay to postProvenance afterwards
    mockFetch.mockImplementationOnce(async () => {
      return { json: () => Promise.resolve(mockRecord) }
    })
    mockFetch.mockImplementationOnce(async () => {
      return { json: () => Promise.resolve(mockRecord) }
    })

    mockFetch.mockImplementationOnce(async () => {
      await delay(4000);
      return {
        json: () => Promise.resolve(mockRecord)
      }
    })

    // Put fulfilled, failed, and queued keys into localStorage for the wrapper to mount
    localStorage.setItem("gdt-stash-fulfilled",
      JSON.stringify([
        {key: "7MapKSJxYiB6CahokXiFEM",
        data:{
          deviceName: "Test Fulfilled Record",
          description: "Fulfilled record for testing offline edits buttons with worker"
        },
        timestamp},
        {key: "M16iySC5XmMDyPFQdJAaZT",
        data:{
          deviceName: "Test Fulfilled Record 2",
          description: "2nd fulfilled record for testing offline edits buttons with worker"
        },
        timestamp}
      ])
    );

    localStorage.setItem("gdt-stash-failed",
      JSON.stringify([{
        key: "SSBxU8g5s74EgqRNSCCFL6",
        data:{
          deviceName: "Test Failed Record",
          description: "Failed record for testing offline edits buttons with worker"
        },
        timestamp
      }])
    );

    localStorage.setItem("gdt-stash-queued",
      JSON.stringify([{
        key: "AX3MTiLXg1eTJutYedeFKn",
        data:{
          deviceName: "Test Record",
          description: "Record for testing offline edits buttons with worker"
        },
        timestamp
      }])
    );

    // Mount component so wrapper can render the component (Dismiss all edits button, dismiss published edits button, and dismiss edit button)
    const wrapper = mount(OfflineEdits);
    await delay(100)  // Wait for the page to load

    // Mocking fetch to return the queued record so confirmRequestFulfilled can validate it
    const record = {
      deviceName: "Test Record",
      description: "Record for testing offline edits buttons with worker"
    };
    const mockRecord2 = [{record: record, offlineTimestamp: timestamp}];
    mockFetch.mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve(mockRecord2)});

    // Calling worker without await so it can run in the background
    expect(localStorage.getItem('gdt-offline-worker-active')).toBe('false');  // make sure previous test's worker is off
    offlineQueueConsumerWorker();

    // The first wait is to make sure the worker started, the second is to make sure the first queued record starts creating
    await vi.waitFor(() => expect(localStorage.getItem('gdt-offline-worker-active')).toBe('true'), { timeout: 20000, interval: 50 });
    delay(1000);

    // Click on all the dismiss buttons while the worker is in the process of creating our queued record
    // Click on 'Dismiss edit' button to clear that specific published edit
    await wrapper.find('#offline-edits-container > div:nth-of-type(4) > .key-box > button:nth-of-type(2)').trigger('click');

    // Click 'Dismiss edit' button again to confirm
    await wrapper.find('.confirm-dismiss').trigger('click');

    // Test to check if 'Dismiss one edit' button is working along with confirmation button after worker started
    expect(JSON.parse(localStorage.getItem('gdt-stash-fulfilled') || '[]')).toEqual([
      {
        key: "M16iySC5XmMDyPFQdJAaZT",
        data:{
          deviceName: "Test Fulfilled Record 2",
          description: "2nd fulfilled record for testing offline edits buttons with worker"
        },
        timestamp
      }
    ]);

    // Click on the 'Dismiss published edits' button
    await wrapper.find('button.dismiss:nth-child(5)').trigger('click');
    // Click 'Dismiss published edits' button again to confirm
    await wrapper.find('.confirm-dismiss').trigger('click');

    // Test to see if published edits stash is empty after 'Dismiss published edits' button was clicked
    expect(localStorage.getItem('gdt-stash-fulfilled')).toBe(null)
    expect(localStorage.getItem('gdt-stash-queued')).not.toBe(null)

    // Click on the 'Dismiss all edits' button, then the confirmation button afterwards to clear all stashes
    await wrapper.find('button.dismiss:nth-child(4)').trigger('click');
    // Click on the 'Dismiss all edits' button again to confirm
    await wrapper.find('.confirm-dismiss').trigger('click');

    // Test to check if 'Dismiss all edits' button clears all keys in queued stash
    expect(localStorage.getItem('gdt-stash-queued')).toBe(null);

    // Test to see if failed stash is cleared after 'Dismiss all edits' button was clicked
    expect(localStorage.getItem('gdt-stash-failed')).toBe(null);

    // Wait for the worker to finish creating the queued record
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem('gdt-stash-fulfilled') || '[]')?.length).toBe(1), { timeout: 10000, interval: 50 });

    // Confirm that the record was moved to the fulfilled stash
    const fulfilledStash = JSON.parse(localStorage.getItem('gdt-stash-fulfilled') || '[]');
    expect(fulfilledStash.length).toBe(1);
    expect(fulfilledStash[0]["key"]).toBe('AX3MTiLXg1eTJutYedeFKn');
    expect(fulfilledStash[0]["data"]).toEqual({
      deviceName: "Test Record",
      description: "Record for testing offline edits buttons with worker"
    });
  });
}, 40000);

describe("Confirm offlineQueueConsumerWorker Doesn't Affect The Site", async() => {
  it ("Create And Read Record with Worker Running in the Background", async() => {
    resetStashValues();

    // Turn off the worker from the previous test (don't want overlap in case earlier tests fail)
    localStorage.setItem('gdt-offline-worker-active', 'false');
    await new Promise((r) => setTimeout(r, 6000));

    // Wait for the worker to restart
    offlineQueueConsumerWorker();
    await vi.waitFor(() => expect(localStorage.getItem('gdt-offline-worker-active')).toBe('true'), { timeout: 20000, interval: 50 });

    // Create a record to POST
    let [key, formData] = await createRequest(
      "Record Created with Worker Running",
      "Creating a record with the worker running to confirm nothing gets lost"
    );
    let record = JSON.parse(formData.get("provenanceRecord") as string);

    // Mock fetch to successfully post
    mockFetch.mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve(record)});

    // Attempt to POST and confirm it was successful
    try {
      const response = await postProvenance(key, record, []);
      expect(response).toEqual(record);
    } catch (error) {
      console.log("offlineQueueConsumerWorker Test: postProvenance threw an error", error);
      expect.fail("Expected postProvenance to not throw an error");
    }

    // Mock fetch to return the posted record
    mockFetch.mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve(
      [{"record": record, "attachments": [], "timestamp": 1797107555098}]
    )});

    // Attempt to GET the record and confirm it was successful
    try {
      const response = await getProvenance(key);
      expect(response[0]?.record).toEqual(record);
    } catch (error) {
      console.log("offlineQueueConsumerWorker Test: getProvenance threw an error", error);
      expect.fail("Expected getProvenance to not throw an error");
    }
  }, 40000);

  it ("Create and Read Record with Worker Actively Working in the Background", async() => {
    resetStashValues();

    // Create a record to POST
    let [key, formData] = await createRequest(
      "Record Created with Worker Running",
      "Creating a record with the worker running to confirm nothing gets lost"
    );
    let record = JSON.parse(formData.get("provenanceRecord") as string);
    let recordEntry = {
      "blobType": "deviceRecord",
      "description": "Record Entry Created with Worker Running",
      "tags": [],
      "children_key": ""
    };

    // Create a few records to put in the offline queue
    let [queuedKey1, queuedFormData1] = await createRequest(
      "Queued Record 1",
      "First queued record to make sure worker does not affect the site"
    );
    let [queuedKey2, queuedFormData2] = await createRequest(
      "Queued Record 2",
      "Second queued record to make sure worker does not affect the site"
    );
    let [queuedKey3, queuedFormData3] = await createRequest(
      "Queued Record 3",
      "Third queued record to make sure worker does not affect the site"
    );
    let queuedRecord1 = JSON.parse(queuedFormData1.get("provenanceRecord") as string);
    let queuedRecord2 = JSON.parse(queuedFormData2.get("provenanceRecord") as string);
    let queuedRecord3 = JSON.parse(queuedFormData3.get("provenanceRecord") as string);

    mockFetch.mockImplementation(async () => { 
      // Mock fetch with a delay so that the queue doesn't empty instantly
      await new Promise((r) => setTimeout(r, 100));
      return {ok: true, status: 200, json: () => Promise.resolve(record)};
    })

    // Add multiple records to the queue and wait for the worker to create the first one
    localStorage.setItem("gdt-stash-queued",
      JSON.stringify([{
        key: queuedKey1,
        data: queuedRecord1,
        timestamp: 1797107555098
      }, {
        key: queuedKey2,
        data: queuedRecord2,
        timestamp: 1797107555099
      }, {
        key: queuedKey3,
        data: queuedRecord3,
        timestamp: 1797107555100
      }])
    );
    
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem('gdt-stash-queued') as string).length).toBe(2), { timeout: 20000, interval: 50 });
    expect(JSON.parse(localStorage.getItem('gdt-stash-queued') as string).length).toBeGreaterThan(0);

    // Attempt to POST the record/entry and confirm it was successful
    try {
      let response = await postProvenance(key, record, []);
      expect(response).toEqual(record);

      response = await postProvenance(key, recordEntry, []);
      expect(response).toEqual(record);
    } catch (error) {
      console.log("offlineQueueConsumerWorker Test: postProvenance threw an error", error);
      expect.fail("Expected postProvenance to not throw an error");
    }

    // Mock fetch to return the posted record
    mockFetch.mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve(
      [{"record": recordEntry, "attachments": [], "timestamp": 1797107555099},
       {"record": record, "attachments": [], "timestamp": 1797107555098}]
    )});

    // Make sure the queue is not empty and that records are still being made
    expect(JSON.parse(localStorage.getItem('gdt-stash-queued') as string).length).toBeGreaterThan(0);

    // Attempt to GET the record and confirm it was successful
    try {
      const response = await getProvenance(key);
      expect(response[0]?.record).toEqual(recordEntry);
      expect(response[1]?.record).toEqual(record);
    } catch (error) {
      console.log("offlineQueueConsumerWorker Test: getProvenance threw an error", error);
      expect.fail("Expected getProvenance to not throw an error");
    }

    // Confirm that some of the queued records were created to make sure the worker was running in the background
    expect(JSON.parse(localStorage.getItem('gdt-stash-queued') as string).length).toBeLessThan(3);
    expect(JSON.parse(localStorage.getItem('gdt-stash-queued') as string).length).toBeGreaterThan(0);
  }, 30000);

  it ("Create and Read Group with Worker Running in the Background", async() => {
    resetStashValues();

    // Create a group with a child to POST
    let groupKey = "3bCbeLkdV6AocC5DyHqPiR";
    let childKey = "P2Cz27KJwBjsWx1ogy5fcs";
    let groupRecord = {
      "blobType": "deviceInitializer",
      "deviceName": "Group Created with Worker Running",
      "description": "Creating a group with the worker running to confirm nothing gets lost",
      "tags": [],
      "publicKey": "",
      "children_key": ["P2Cz27KJwBjsWx1ogy5fcs"],
      "children_name": ["Child Record Created with Worker Running"],
      "hasParent": false,
      "isPublicKey": false
    };
    let childRecord = {
      "blobType": "deviceInitializer",
      "deviceName": "Child Record Created with Worker Running",
      "description": "Creating a child record with the worker running to confirm nothing gets lost",
      "tags": [],
      "children_key": "",
      "hasParent": true,
      "isPublicKey": false
    };

    // Attempt to POST and confirm it was successful
    try {
      // Mock fetch to successfully post the child
      mockFetch.mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve(childRecord)});

      let response = await postProvenance(childKey, childRecord, []);
      expect(response).toEqual(childRecord);

      // Mock fetch to successfully post the group
      mockFetch.mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve(groupRecord)});

      response = await postProvenance(groupKey, groupRecord, []);
      expect(response).toEqual(groupRecord);
    } catch (error) {
      console.log("offlineQueueConsumerWorker Test: postProvenance threw an error", error);
      expect.fail("Expected postProvenance to not throw an error");
    }

    // Attempt to GET the group/child and confirm it was successful
    try {
      // Mock fetch to return the posted child
      mockFetch.mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve(
        [{"record": childRecord, "attachments": [], "timestamp": 1797107555098}]
      )});

      let response = await getProvenance(childKey);
      expect(response[0]?.record).toEqual(childRecord);

      // Mock fetch to return the posted group
      mockFetch.mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve(
        [{"record": groupRecord, "attachments": [], "timestamp": 1797107555099}]
      )});

      response = await getProvenance(groupKey);
      expect(response[0]?.record).toEqual(groupRecord);
    } catch (error) {
      console.log("offlineQueueConsumerWorker Test: getProvenance threw an error", error);
      expect.fail("Expected getProvenance to not throw an error");
    }
  });

  it ("Create and Read Group with Worker Actively Working in the Background", async() => {
    resetStashValues();

    // Create a group with a child to POST
    let groupKey = "3bCbeLkdV6AocC5DyHqPiR";
    let childKey = "P2Cz27KJwBjsWx1ogy5fcs";
    let groupRecord = {
      "blobType": "deviceInitializer",
      "deviceName": "Group Created with Worker Running",
      "description": "Creating a group with the worker running to confirm nothing gets lost",
      "tags": [],
      "publicKey": "",
      "children_key": ["P2Cz27KJwBjsWx1ogy5fcs"],
      "children_name": ["Child Record Created with Worker Running"],
      "hasParent": false,
      "isPublicKey": false
    };
    let childRecord = {
      "blobType": "deviceInitializer",
      "deviceName": "Child Record Created with Worker Running",
      "description": "Creating a child record with the worker running to confirm nothing gets lost",
      "tags": [],
      "children_key": "",
      "hasParent": true,
      "isPublicKey": false
    };

    // Create a few records to put in the offline queue
    let [queuedKey1, queuedFormData1] = await createRequest(
      "Queued Record 1",
      "First queued record to make sure worker does not affect the site"
    );
    let [queuedKey2, queuedFormData2] = await createRequest(
      "Queued Record 2",
      "Second queued record to make sure worker does not affect the site"
    );
    let [queuedKey3, queuedFormData3] = await createRequest(
      "Queued Record 3",
      "Third queued record to make sure worker does not affect the site"
    );
    let queuedRecord1 = JSON.parse(queuedFormData1.get("provenanceRecord") as string);
    let queuedRecord2 = JSON.parse(queuedFormData2.get("provenanceRecord") as string);
    let queuedRecord3 = JSON.parse(queuedFormData3.get("provenanceRecord") as string);

    mockFetch.mockImplementation(async () => { 
      // Mock fetch with a delay so that the queue doesn't empty instantly
      await new Promise((r) => setTimeout(r, 100));
      return {ok: true, status: 200, json: () => Promise.resolve(queuedRecord1)};
    })

    // Add multiple records to the queue and wait for the worker to create the first one
    localStorage.setItem("gdt-stash-queued",
      JSON.stringify([{
        key: queuedKey1,
        data: queuedRecord1,
        timestamp: 1797107555098
      }, {
        key: queuedKey2,
        data: queuedRecord2,
        timestamp: 1797107555099
      }, {
        key: queuedKey3,
        data: queuedRecord3,
        timestamp: 1797107555100
      }])
    );
    
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem('gdt-stash-queued') as string).length).toBe(2), { timeout: 20000, interval: 50 });
    expect(JSON.parse(localStorage.getItem('gdt-stash-queued') as string).length).toBeGreaterThan(0);

    // Attempt to POST and confirm it was successful
    try {
      // Mock fetch to successfully post the child
      mockFetch.mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve(childRecord)});

      let response = await postProvenance(childKey, childRecord, []);
      expect(response).toEqual(childRecord);

      // Mock fetch to successfully post the group
      mockFetch.mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve(groupRecord)});

      response = await postProvenance(groupKey, groupRecord, []);
      expect(response).toEqual(groupRecord);
    } catch (error) {
      console.log("offlineQueueConsumerWorker Test: postProvenance threw an error", error);
      expect.fail("Expected postProvenance to not throw an error");
    }

    mockFetch.mockImplementation(async () => { 
      // Mock fetch with a delay so that the queue doesn't empty instantly
      await new Promise((r) => setTimeout(r, 100));
      return {ok: true, status: 200, json: () => Promise.resolve(queuedRecord1)};
    })

    // Make sure the queue is not empty and that records are still being made
    expect(JSON.parse(localStorage.getItem('gdt-stash-queued') as string).length).toBeGreaterThan(0);

    // Attempt to GET the group/child and confirm it was successful
    try {
      // Mock fetch to return the posted child record
      mockFetch.mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve(
        [{"record": childRecord, "attachments": [], "timestamp": 1797107555098}]
      )});

      let response = await getProvenance(childKey);
      expect(response[0]?.record).toEqual(childRecord);

      // Mock fetch to return the posted group record
      mockFetch.mockResolvedValue({ok: true, status: 200, json: () => Promise.resolve(
        [{"record": groupRecord, "attachments": [], "timestamp": 1797107555099}]
      )});

      response = await getProvenance(groupKey);
      expect(response[0]?.record).toEqual(groupRecord);
    } catch (error) {
      console.log("offlineQueueConsumerWorker Test: getProvenance threw an error", error);
      expect.fail("Expected getProvenance to not throw an error");
    }

    // Confirm that some of the queued records were created to make sure the worker was running in the background
    expect(JSON.parse(localStorage.getItem('gdt-stash-queued') as string).length).toBeLessThan(3);
    expect(JSON.parse(localStorage.getItem('gdt-stash-queued') as string).length).toBeGreaterThan(0);
  }, 30000);
});
