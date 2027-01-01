import { afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createRouter, createMemoryHistory } from 'vue-router';
import { detectOffline } from '~/composables/detectOffline';
import { postProvenance, offlineQueueConsumerWorker, updateOfflineFeatureFlag } from '~/services/azureFuncs';
import OfflineEdits from '~/pages/offline-edits.vue';
import DeviceKey from '~/pages/history/[deviceKey].vue';
import Offline from '~/pages/history/offline.vue'; // Note: Need to import here for deviceKey mock to use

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

function resetStashValues(): void {
  // reset the values in localStorage to avoid overlap between tests
  localStorage.removeItem('gdt-stash-queued');
  localStorage.removeItem('gdt-stash-unverified');
  localStorage.removeItem('gdt-stash-failed');
  localStorage.removeItem('gdt-stash-fulfilled');
}

// Define a mock for fetch that can be modified later and set the offline feature flag to true
const mockFetch = vi.fn();
global.fetch = mockFetch;
updateOfflineFeatureFlag(true);

// Mock getProvenance to return a mocked response
vi.mock('~/services/azureFuncs', async (importOriginal) => {
    const actual = await importOriginal<typeof import('~/services/azureFuncs')>();
    return {
        ...actual,
        offlineModeFeatureFlag: true
    }
})

// Mock device key so that it can be updated later
const mocks = vi.hoisted(() => {
  return {
    params: { deviceKey: 'MckwyCegERDvBwNNQXbE78' },
  }
})

// Mock vue-router useRoute() for params, code, and token
vi.mock('vue-router', async (importOriginal) => {
    const actual = await importOriginal<typeof import('vue-router')>()
    return {
        ...actual,
        useRoute: vi.fn(() => ({
            params: mocks.params,
            query: { code: '12345' , token: '67890' }
        }))
    }
})

// Create mock $router paths/pages
let router: any
beforeEach(async () => {
    router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: '/offline-edits', component: OfflineEdits },
            { path: '/history/MckwyCegERDvBwNNQXbE78', component: DeviceKey}
        ]
    })
    await router.push('/history/MckwyCegERDvBwNNQXbE78')
    await router.isReady();
    resetStashValues();
})
afterEach(() => {
    vi.restoreAllMocks();
});

// Start the offline worker in the background
offlineQueueConsumerWorker();
await vi.waitFor(() => expect(localStorage.getItem('gdt-offline-worker-active')).toBe('true'), { timeout: 20000, interval: 50 });

describe("Test History Page Offline Mode", () => {
    it("Create a record + blank entry offline and open them in the history page", async() => {
        // Make sure the worker is running and mock fetch to be offline
        expect(localStorage.getItem('gdt-offline-worker-active')).toBe('true');
        mockFetch.mockResolvedValue(undefined);

        // Attempt to post a record, confirm it was moved to the queue
        let [key, data] = await createRequest(
        'History Page Offline Test',
        'Test to make sure the history page is still accessible while offline'
        );
        let provenanceRecord = JSON.parse(data.get('provenanceRecord') as string);

        try {
            await postProvenance(key, provenanceRecord, []);
            expect.fail("1. Expected postProvenance to fail offline to test offline mode features");
        } catch (error) {
            expect(error).toEqual(new Error('Status 202: User is offline but the record has been stashed'));
        }

        expect(JSON.parse(localStorage.getItem("gdt-stash-queued") || '[]')[0].key).toBe(key);
        expect(JSON.parse(localStorage.getItem("gdt-stash-queued") || '[]')[0].data).toEqual(provenanceRecord);

        // Wait a few seconds so the records don't have the same timestamp
        await new Promise((r) => setTimeout(r, 200));

        // Attempt to post a blank entry, confirm it was moved to the queue
        const recordEntry = {
            blobType: 'deviceRecord',
            description: '',
            tags: [],
            children_key: '',
        };

        try {
            await postProvenance(key, recordEntry, []);
            expect.fail("2. Expected postProvenance to fail offline to test offline mode features");
        } catch (error) {
            expect(error).toEqual(new Error('Status 202: User is offline but the record has been stashed'));
        }

        expect(JSON.parse(localStorage.getItem("gdt-stash-queued") || '[]')[1].key).toBe(key);
        expect(JSON.parse(localStorage.getItem("gdt-stash-queued") || '[]')[1].data).toEqual(recordEntry);

        // Use the key we just made for the history page
        mocks.params = { deviceKey: key };

        // Mount [deviceKey].vue page with our new key and confirm it loads, even though we're offline
        const deviceKeyWrapper = mount(DeviceKey, {
            data() {
                return {
                    recordKeyFound: true,
                    displayOfflineBannerBoolean: detectOffline(),
                }
            },
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        });

        await flushPromises();

        // Confirm that the history page is showing the queued record
        expect(deviceKeyWrapper.find('.asset-history-key').text()).toBe(`Record Key: ${key}`);
        expect(deviceKeyWrapper.find('#createdDevicePoint').text()).toBe('Created Record: History Page Offline Test');
        expect(deviceKeyWrapper.find('#asset-history-description').text()).toBe('Test to make sure the history page is still accessible while offline');

        // Confirm that the history page is showing the queued record entry
        expect(deviceKeyWrapper.find('.asset-history-entry').text()).toBe('');
        expect(deviceKeyWrapper.find('.tag-container').text()).toBe('');

        // Wait for all promises to end to prevent leaking into future tests
        await new Promise((resolve) => setTimeout(resolve, 100));
    });

    it("Create a record + detailed entry offline and open them in the history page", async() => {
        // Make sure the worker is running and mock fetch to be offline
        expect(localStorage.getItem('gdt-offline-worker-active')).toBe('true');
        mockFetch.mockResolvedValue(undefined);

        // Attempt to post a record, confirm it was moved to the queue
        let [key, data] = await createRequest(
        'History Page Offline Test',
        'Test to make sure the history page is still accessible while offline'
        );
        let provenanceRecord = JSON.parse(data.get('provenanceRecord') as string);

        try {
            await postProvenance(key, provenanceRecord, []);
            expect.fail("1. Expected postProvenance to fail offline to test offline mode features");
        } catch (error) {
            expect(error).toEqual(new Error('Status 202: User is offline but the record has been stashed'));
        }

        expect(JSON.parse(localStorage.getItem("gdt-stash-queued") || '[]')[0].key).toBe(key);
        expect(JSON.parse(localStorage.getItem("gdt-stash-queued") || '[]')[0].data).toEqual(provenanceRecord);

        // Wait a few seconds so the records don't have the same timestamp
        await new Promise((r) => setTimeout(r, 200));

        // Attempt to post an entry, confirm it was moved to the queue
        const recordEntry = {
            blobType: 'deviceRecord',
            description: 'Test to make sure we can add entries on the history page',
            tags: ['test_tag'],
            children_key: '',
        };

        try {
            await postProvenance(key, recordEntry, []);
            expect.fail("2. Expected postProvenance to fail offline to test offline mode features");
        } catch (error) {
            expect(error).toEqual(new Error('Status 202: User is offline but the record has been stashed'));
        }

        expect(JSON.parse(localStorage.getItem("gdt-stash-queued") || '[]')[1].key).toBe(key);
        expect(JSON.parse(localStorage.getItem("gdt-stash-queued") || '[]')[1].data).toEqual(recordEntry);

        // Use the key we just made for the history page
        mocks.params = { deviceKey: key };

        // Mount [deviceKey].vue page with our new key and confirm it loads, even though we're offline
        const deviceKeyWrapper = mount(DeviceKey, {
            data() {
                return {
                    recordKeyFound: true,
                    displayOfflineBannerBoolean: detectOffline(),
                }
            },
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        });

        await flushPromises();

        // Confirm that the history page is showing the queued record
        expect(deviceKeyWrapper.find('.asset-history-key').text()).toBe(`Record Key: ${key}`);
        expect(deviceKeyWrapper.find('#createdDevicePoint').text()).toBe('Created Record: History Page Offline Test');
        expect(deviceKeyWrapper.find('#asset-history-description').text()).toBe('Test to make sure the history page is still accessible while offline');

        // Confirm that the history page is showing the queued record entry
        expect(deviceKeyWrapper.find('.asset-history-entry').text()).toBe('Test to make sure we can add entries on the history page');
        expect(deviceKeyWrapper.find('.tag-container').text()).toBe('test_tag');

        // Wait for all promises to end to prevent leaking into future tests
        await new Promise((resolve) => setTimeout(resolve, 100));
    });
}, 30000);