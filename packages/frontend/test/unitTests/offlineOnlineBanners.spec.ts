import { afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createRouter, createMemoryHistory } from 'vue-router';
import { detectOffline } from '~/composables/detectOffline';
import OfflineEdits from '~/pages/offline-edits.vue';
import CreateDevice from '~/components/Forms/CreateDevice.vue';
import CreateContainer from '~/components/Forms/CreateContainer.vue';
import CreateRecord from '~/components/Provenance/CreateRecord.vue';
import DeviceKey from '~/pages/history/[deviceKey].vue';
import Offline from '~/pages/history/offline.vue';

// Mock getProvenance to get a mocked response
vi.mock('~/services/azureFuncs', async (importOriginal) => {
    const actual = await importOriginal<typeof import('~/services/azureFuncs')>();
    return {
        ...actual,
        offlineModeFeatureFlag: true,
        getProvenance: vi.fn(() => Promise.resolve([{record:{"blobType":"deviceInitializer","deviceName":"sdfsa","description":"dfsadf","tags":[],"children_key":"","hasParent":false,"isPublicKey":false},"attachments":[],"deviceID":"fdb7f0f492cc2ab9cd43f5cb9738cdd34dd88f6e538060023847fb9d7168dd4b","timestamp":1795644353836}]))
    }
})

// Mock vue-router for useRoute() for params, code, and token
vi.mock('vue-router', async (importOriginal) => {
    const actual = await importOriginal<typeof import('vue-router')>()
    return {
        ...actual,
        useRoute: vi.fn(() => ({
            params: { deviceKey: 'MckwyCegERDvBwNNQXbE78' },
            query: { code : '12345' , token: '67890' }
        })),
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
})
afterEach(() => {
    vi.restoreAllMocks();
});

describe("Offline and Online Banners Tests", () => {

    // Seed the localStorage variable that toggles the 'X' button to quit the online banner on the offline-edits page
    localStorage.setItem('xToggle', '');
    // Seed localStorage queued stash
    localStorage.setItem('gdt-stash-queued', JSON.stringify('testKey'))

    it("Display Offline Banners", async() => {

        // Mount components and pages
        const createDeviceWrapper = mount(CreateDevice, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        })
        const createContainerWrapper = mount(CreateContainer, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        })
        const offlineWrapper = mount(Offline, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        })
        const offlineEditsWrapper = mount(OfflineEdits, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        })
        const createRecordWrapper = mount(CreateRecord, {
            props: {
                recordKey: "mockKey",
                deviceRecord: {
                    blobType: 'deviceRecord',
                    description: "Mock Description",
                    tags: [],
                    children_key: '',
                }
            },
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        })

        // Simulate offline
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        window.dispatchEvent(new Event('offline'))

        // Test to see if offline
        expect(navigator.onLine).toBe(false)

        // Mount [deviceKey].vue page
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

        // createDevice: Offline banner
        expect(createDeviceWrapper.find('#offline-banner').exists()).toBe(true);
        // createDevice: Second offline banner
        expect(createDeviceWrapper.find('#offline-banner-history-page-link').exists()).toBe(true);
        // createDevice: Online banner should not be present
        expect(createRecordWrapper.find('#online-banner').exists()).toBe(false)

        // createContainter: First bottom offline banner
        expect(createContainerWrapper.find('#offline-banner').exists()).toBe(true);
        // createContainter: Second bottom offline banner
        expect(createContainerWrapper.find('#offline-banner-history-page-link').exists()).toBe(true)
        // createContainter: Online banner should not be present
        expect(createContainerWrapper.find('#online-banner').exists()).toBe(false);

        // createRecord: Offline banner
        expect(createRecordWrapper.find('#offline-banner-bottom').exists()).toBe(true);
        // createRecord: Online banner should not be present
        expect(createRecordWrapper.find('#online-banner').exists()).toBe(false);

        // [deviceKey].vue: First top offline banner
        expect(deviceKeyWrapper.find('#offline-banner').exists()).toBe(true);
        // [deviceKey].vue: Second top offline banner
        expect(deviceKeyWrapper.find('#offline-banner-create-page-link').exists()).toBe(true);
        // [deviceKey].vue: Online banner should not be present
        expect(deviceKeyWrapper.find('#online-banner').exists()).toBe(false);

        // offline-edits: Offline banner
        expect(offlineEditsWrapper.find('#offline-banner').exists()).toBe(true);
        // offline-edits: Online banner should not be present
        expect(offlineEditsWrapper.find('#online-banner').exists()).toBe(false);

        // history/offline: Offline banner
        expect(offlineWrapper.find('#offline-banner').exists()).toBe(true)
        // history/offline: Online banner should not be present
        expect(offlineWrapper.find('#online-banner').exists()).toBe(false)
    });

    it("Display Online Banners", async() => {

        // Switch from offline to online
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
        window.dispatchEvent(new Event('online'))

        // Mount components and pages
        const createContainerWrapper = mount(CreateContainer, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        })
        const offlineWrapper = mount(Offline, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        })
        const offlineEditsWrapper = mount(OfflineEdits, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        })
        const createRecordWrapper = mount(CreateRecord, {
            props: {
                recordKey: "mockKey",
                deviceRecord: {
                    blobType: 'deviceRecord',
                    description: "Mock Description",
                    tags: [],
                    children_key: '',
                }
            },
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        })
        const createDeviceWrapper = mount(CreateDevice, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        })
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

        // Offline-edits: Online banner should not have the closing 'X' on top right corner of banner
        expect(offlineEditsWrapper.find('#closeOnlineBanner').exists()).toBe(false)

        await flushPromises();
        await nextTick();

        // Test to see if online
        expect(navigator.onLine).toBe(true);

        // createDevice: Online banner
        expect(createDeviceWrapper.find('#online-banner').exists()).toBe(true);
        // createDevice: Closing 'X' should not be visible on online banner
        expect(createDeviceWrapper.find('#closeOnlineBanner').exists()).toBe(false);
        // createDevice: Offline banner should not be visible
        expect(createDeviceWrapper.find('#offline-banner').exists()).toBe(false);

        // createContainer: Online banner
        expect(createContainerWrapper.find('#online-banner').exists()).toBe(true);
        // createContainer: Closing 'X' should not be visible on online banner
        expect(createContainerWrapper.find('#closeOnlineBanner').exists()).toBe(false);
        // createContainer: Offline banner should not be visible
        expect(createContainerWrapper.find('#offline-banner').exists()).toBe(false);

        // createRecord: Online banner
        expect(createRecordWrapper.find('#online-banner)').exists()).toBe(true);
        // createRecord: Closing 'X' should not be visible on online banner
        expect(createRecordWrapper.find('#closeOnlineBanner').exists()).toBe(false);
        // createRecord: Offline banner should not be visible
        expect(createRecordWrapper.find('offline-banner').exists()).toBe(false);

        // [deviceKey].vue: Online banner
        expect(deviceKeyWrapper.find('#online-banner').exists()).toBe(true);
        // [deviceKey].vue: Closing 'X' should not be visible on online banner
        expect(deviceKeyWrapper.find('#closeOnlineBanner').exists()).toBe(false);
        // [deviceKey].vue: Offline banner should not be visible
        expect(deviceKeyWrapper.find('#offline-banner').exists()).toBe(false);

        // history/offline: Online banner
        expect(offlineWrapper.find('#online-banner').exists()).toBe(true);
        // history/offline: Closing 'X' should not be visible on online banner
        expect(offlineWrapper.find('#closeOnlineBanner').exists()).toBe(false);
        // history/offline: Offline banner should not be visible
        expect(offlineWrapper.find('#offline-banner').exists()).toBe(false);

        // Offline-edits: Online banner
        expect(offlineEditsWrapper.find('#online-banner').exists()).toBe(true);
        // Offline-edits: Offline banner should not be visisble
        expect(offlineEditsWrapper.find('#offline-banner').exists()).toBe(false);
    });

    it("Click on 'View my offline edits' Link and Confirm Online Banner on Offline-Edits Page With Closing \"X\" Present", async() => {

        // Test to see if online
        expect(navigator.onLine).toBe(true);

        // Mount createDevice component
        const createDeviceWrapper = mount(CreateDevice, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        })

        // Check that 'View my offline edits' link on online banner exists
        expect(createDeviceWrapper.find('.banner-link').exists()).toBe(true);

        // Click on offline-edits link on online banner
        await createDeviceWrapper.find('.banner-link').trigger('click');
        
        const offlineEditsWrapper = (mount(OfflineEdits, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        }))
        await nextTick()

        // Check that online banner on offline-edits page exists
        expect(offlineEditsWrapper.find('#online-banner').exists()).toBe(true);

        // Check the closing 'X' on the online banner exists after clicking on link from online banner in Create Device Page
        expect(offlineEditsWrapper.find('#closeOnlineBanner').exists()).toBe(true);
    });

    it("Click on Closing \"X\" to Close Online Banners Then Simulate Offline And Back Online", async() => {

        // Mount createDevice component
        let createDeviceWrapper = mount(CreateDevice, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        })
        
        // Click on offline-edits link on online banner
        await createDeviceWrapper.find('.banner-link').trigger('click');

        // Mount offline-edits page
        let offlineEditsWrapper = mount(OfflineEdits, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        })

        // Check that online banner on offline-edits page exists
        expect(offlineEditsWrapper.find('#online-banner').exists()).toBe(true);

        // Check the closing 'X' on the online banner exists after clicking on link from online banner in Create Device Page
        expect(offlineEditsWrapper.find('#closeOnlineBanner').exists()).toBe(true);

        // Click on the 'X' in the top right corner of online banner
        await offlineEditsWrapper.find('#closeOnlineBanner').trigger('click');

        await nextTick();

        // Make sure the close online banner confirmation window pops up
        expect(offlineEditsWrapper.find('#dismiss-online-banner-popup').exists()).toBe(true);

        // localStorage variable to keep online banners off when 'X' is clicked should be empty string
        expect(localStorage.getItem('xToggle')).toBe('')

        // offline-edits offline banner toggle should be true
        expect(offlineEditsWrapper.vm.dismissOnlineBannerPopUp).toBe(true);

        // Click on the 'X' to display confirmation window
        await offlineEditsWrapper.find('#closeOnlineBanner').trigger('click');
        await flushPromises();

        // Check for online banner closing window existence
        expect(offlineEditsWrapper.find('#dismiss-online-banner-popup').exists()).toBe(true);
        // Check 'Dismiss online banner' button exists on confirmation window
        expect(offlineEditsWrapper.find('#dismiss-online-banner-for-sure').exists()).toBe(true);
        // Check 'Go back' button exists on confirmation window
        expect(offlineEditsWrapper.find('#dismiss-online-banner-go-back').exists()).toBe(true);

        // Click on 'Dismiss online banner' button
        await offlineEditsWrapper.find('#dismiss-online-banner-for-sure').trigger('click');

        // offline-edits offline banner toggle variable should change to false
        expect(offlineEditsWrapper.vm.dismissOnlineBannerPopUp).toBe(false);

        // localStorage variable to keep online banners off when 'X' is clicked should be set to 'ON'
        expect(localStorage.getItem('xToggle')).toBe('ON');

        // Unmount and remount offline-edits page to render newly updated variables
        offlineEditsWrapper.unmount();
        offlineEditsWrapper = mount(OfflineEdits, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        });

        // Mount other pages to check for online banner presence
        createDeviceWrapper = mount(CreateDevice, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        })
        let createContainerWrapper = mount(CreateContainer, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        });
        let createRecordWrapper = mount(CreateRecord, {
            props: {
                recordKey: "mockKey",
                deviceRecord: {
                    blobType: 'deviceRecord',
                    description: "Mock Description",
                    tags: [],
                    children_key: '',
                }
            },
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        });
        let offlineWrapper = mount(Offline, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        });
        let deviceKeyWrapper = mount(DeviceKey, {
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

        // Online banners should disappear
        expect(offlineEditsWrapper.find('#online-banner').exists()).toBe(false);
        expect(createDeviceWrapper.find('#online-banner').exists()).toBe(false);
        expect(createContainerWrapper.find('#online-banner').exists()).toBe(false);
        expect(createRecordWrapper.find('#online-banner').exists()).toBe(false);
        expect(deviceKeyWrapper.find('#online-banner').exists()).toBe(false);
        expect(offlineWrapper.find('#online-wrapper').exists()).toBe(false);

        /// Simulate user currently online then goes offline ///

        // Switch from online to offline
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        window.dispatchEvent(new Event('offline'));

        await nextTick();
        await flushPromises();

        deviceKeyWrapper.unmount();
        await flushPromises();

        // Re-create router path to remount [deviceKey] page because only one instance can be used in same it test
        let router2 = createRouter({
            history: createMemoryHistory(),
            routes: [
                { path: '/history/MckwyCegERDvBwNNQXbE78', component: DeviceKey}
            ]
        })
        await router2.push('/history/MckwyCegERDvBwNNQXbE78')
        await router2.isReady();

        deviceKeyWrapper = mount(DeviceKey, {
            data() {
                return {
                    recordKeyFound: true,
                    displayOfflineBannerBoolean: detectOffline(),
                }
            },
            global: {
                plugins: [ router2 ],
                stubs: ['router-link', 'router-view'],
            }
        });  

        await flushPromises();
        await nextTick();

        // Offline banners should appear
        expect(offlineEditsWrapper.find('#offline-banner').exists()).toBe(true);
        expect(createDeviceWrapper.find('#offline-banner').exists()).toBe(true);
        expect(createContainerWrapper.find('#offline-banner').exists()).toBe(true);
        expect(createRecordWrapper.find('#offline-banner-bottom').exists()).toBe(true);
        expect(offlineWrapper.find('#offline-banner').exists()).toBe(true);
        expect(deviceKeyWrapper.find('#offline-banner').exists()).toBe(true);
        expect(deviceKeyWrapper.find('#offline-banner-create-page-link').exists()).toBe(true);

        // Online banners should not be present
        expect(offlineEditsWrapper.find('#online-banner').exists()).toBe(false);
        expect(createDeviceWrapper.find('#online-banner').exists()).toBe(false);
        expect(createContainerWrapper.find('#online-banner').exists()).toBe(false);
        expect(createRecordWrapper.find('#online-banner').exists()).toBe(false);
        expect(deviceKeyWrapper.find('#online-banner').exists()).toBe(false);
        expect(offlineWrapper.find('#online-wrapper').exists()).toBe(false);

        /// Simulate user is currently offline and goes back online ///

        // Switch back online to display online banners without the 'X' at the top right corner
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
        window.dispatchEvent(new Event('online'));

        // Set back to false because on default it is set to false on createDevice component so that users coming back online will not have the closing 'X' on banner
        createDeviceWrapper.vm.closingXOnBanner = false;

        await nextTick();
        await flushPromises();

        let createDeviceWrapper2 = mount(CreateDevice, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        });
        let offlineEditsWrapper2 = mount(OfflineEdits, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        });
        let createContainerWrapper2 = mount(CreateContainer, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        });
        let createRecordWrapper2 = mount(CreateRecord, {
            props: {
                recordKey: "mockKey",
                deviceRecord: {
                    blobType: 'deviceRecord',
                    description: "Mock Description",
                    tags: [],
                    children_key: '',
                }
            },
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        });
        let offlineWrapper2 = mount(Offline, {
            global: {
                plugins: [ router ],
                stubs: ['router-link', 'router-view'],
            }
        });

        await flushPromises();
        await nextTick();

        // Variable xToggle to display the 'X' on online banners should be reset after switching from offline to online
        expect(localStorage.getItem('xToggle')).toBe('')
   
        // Online Banners should appear without the 'X' on the top right corner
        expect(offlineEditsWrapper2.find('#online-banner').exists()).toBe(true);
        // offline-edits: Closing 'X' should not be visible on online banner
        expect(offlineEditsWrapper2.find('#closeOnlineBanner').exists()).toBe(false);
        expect(createDeviceWrapper2.find('#online-banner').exists()).toBe(true);
        // createDevice: Closing 'X' should not be visible on online banner
        expect(createDeviceWrapper2.find('#closeOnlineBanner').exists()).toBe(false);
        expect(createContainerWrapper2.find('#online-banner').exists()).toBe(true);
        // createContainer: Closing 'X' should not be visible on online banner
        expect(createContainerWrapper2.find('#closeOnlineBanner').exists()).toBe(false);
        expect(createRecordWrapper2.find('#online-banner').exists()).toBe(true);
        // createRecord: Closing 'X' should not be visible on online banner
        expect(createRecordWrapper2.find('#closeOnlineBanner').exists()).toBe(false);
        expect(offlineWrapper2.find('#online-banner').exists()).toBe(true);
        // offline: Closing 'X' should not be visible on online banner
        expect(offlineWrapper2.find('#closeOnlineBanner').exists()).toBe(false);

        deviceKeyWrapper.unmount();
        await flushPromises();

        // Re-create router path to remount [deviceKey] page because only one instance can be used in the same it test
        let router3 = createRouter({
            history: createMemoryHistory(),
            routes: [
                { path: '/history/MckwyCegERDvBwNNQXbE78', component: DeviceKey}
            ]
        })
        await router3.push('/history/MckwyCegERDvBwNNQXbE78')
        await router3.isReady();

        deviceKeyWrapper = mount(DeviceKey, {
            data() {
                return {
                    recordKeyFound: true,
                    displayOfflineBannerBoolean: detectOffline(),
                }
            },
            global: {
                plugins: [ router3 ],
                stubs: ['router-link', 'router-view'],
            }
        });  

        await flushPromises();
        await nextTick();

        // Online banner on [deviceKey].vue page should appear
        expect(deviceKeyWrapper.find('#online-banner').exists()).toBe(true);
        // [deviceKey].vue: Closing 'X' should not be visible on online banner
        expect(deviceKeyWrapper.find('#closeOnlineBanner').exists()).toBe(false);

    }) 
})
