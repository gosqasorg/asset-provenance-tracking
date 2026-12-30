/*
Intended for cyclically running individual tests for rapid development before
relocating developed tests into the suite. 

Code is not to be kept here. This is a whiteboard. Erase and add your own
as needed. 
*/


// Do not remove. Vitest Requirement
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import * as z from "zod";
// Do not remove. Vitest Requirement

/* ================================================================= * 
   README: If you are reading this, you may delete what's here.
   That being said, I used what was here previously as an example.
   It was useful. What's left here was done in the hopes it may be.

   This working "development-driven testing" environment is, I find,
   massively useful for dev.

   To run it, ./cycle-microtest.sh to initiate the test loop. Once 
   the loop is active, vitest tests this directory every 5 seconds.

   To use it, detach the terminal and leave it running where it's at
   least partially in view.

   To stop it, simply hit ctrl + c. 

   Then, code away. 
   If you hit an error, you know immediately. 
   Once it's solved, you know immediately. 

   Code tends to originate here, and migrate elsewhere in two types:
   * Utilities / functions / non-test code, and
   * You get at least one test out of it for free. That test is
     set up and ready to be slotted into place. 
 * ================================================================= */


/* ------ Actual Imports -------- */



/* ================= Utility Functions Supporting The Test ======== */



/* ================== Function Under Development ================= */

import { containerClient } from '../../src/functions/httpTrigger'
import { subscribeToNotifications } from '../../src/functions/emailNotificationUtils'

/* ========================= The Test ============================ */

// TODO: Test for nonexistent key, ie, getprov before

// Note: no need to delete the enclosing describe block
// Note: it("", async () => {})

const context = console
const api_url = process.env['api_url']

describe('MicroTestLand', async () => {

  it("200 Success + 304 Already Subscribed", async () => {

    const formData = new FormData()
    formData.append('provenanceRecord', JSON.stringify({"deviceName":"Record Title","description":"Record Description","children_key":""}))

    let recordResponse = await fetch(`${api_url}/createRecord`, {
      method: 'POST',
      body: formData
    })

    let responseJson = await recordResponse.json()

    let recordUrl = responseJson['recordUrl']
    let theRecordKey = recordUrl.split('/').reverse()[0]

    // Step 2: Try to subscribe to it, get 200
    let testCases = [
      [200, [theRecordKey, 'foo@bar.com', []]],    // 200: Allegedly signed up (futher testing to come)
      [304, [theRecordKey, 'foo@bar.com', []]],    // 304: Same record already signed up with these settings
    ]

    let response, testCase, testResult

    for(let [testResult, testCase] of testCases) { 
      console.log(testResult, testCase)
      response = await subscribeToNotifications(containerClient, ...testCase, console)
      expect(response.status).toBe(testResult)
    }
  })

});   // End of describe()



/*
describe('Unrelated discoveries: records', async () => {
  it('createRecord fails without children_key field', async () => {
    const formData = new FormData()
    formData.append('provenanceRecord', JSON.stringify({"deviceName":"Record Title","description":"Record Description"}))

    let recordResponse = await fetch(`${api_url}/createRecord`, {
      method: 'POST',
      body: formData
    })

    let responseJson = await recordResponse.json()
  })

  it('createRecord succeeds when children_key field is replaced', async () => {
    const formData = new FormData()
    formData.append('provenanceRecord', JSON.stringify({"deviceName":"Record Title","description":"Record Description","children_key":""}))

    let recordResponse = await fetch(`${api_url}/createRecord`, {
      method: 'POST',
      body: formData
    })

    let responseJson = await recordResponse.json()
  })
})



describe('Unrelated Discoveries: groups', async () => {

  it('Create Group succeeds when number of children is 1', async () => {
    const groupPayload = {
      deviceName: "group_record_with_public_key",
      title: "group_record_with_public_key",
      description: "group record with a public key integration test",
      number_of_children: 1,
      //hasPublicKey: true,
      tags: [],
    };

    const formData = new FormData();
    formData.append("provenanceRecord", JSON.stringify(groupPayload));
    const groupResponse = await fetch(`${api_url}/createGroup`, {
        method: "POST",
        body: formData,
    });

    const body = await groupResponse.json();
  })

  it('Create Group succeeds when number of children is 0', async () => {
    const groupPayload = {
      deviceName: "group_record_with_public_key",
      title: "group_record_with_public_key",
      description: "group record with a public key integration test",
      number_of_children: 0,
      //hasPublicKey: true,
      tags: [],
    };

    const formData = new FormData();
    formData.append("provenanceRecord", JSON.stringify(groupPayload));
    const groupResponse = await fetch(`${api_url}/createGroup`, {
        method: "POST",
        body: formData,
    });

    const body = await groupResponse.json();
  }, 5000)

  it('Create Group failing when number of children is 10 and hasPublicKey is missing', async () => {
    const groupPayload = {
      deviceName: "group_record_with_public_key",
      title: "group_record_with_public_key",
      description: "group record with a public key integration test",
      number_of_children: 10,
      //hasPublicKey: true,
      tags: [],
    };

    const formData = new FormData();
    formData.append("provenanceRecord", JSON.stringify(groupPayload));
    const groupResponse = await fetch(`${api_url}/createGroup`, {
        method: "POST",
        body: formData,
    });

    const body = await groupResponse.json();
  }, 10000)

  it('Create Group succeeding when number of children is missing', async () => {
      const groupPayload = {
      deviceName: "group_record_with_public_key",
      title: "group_record_with_public_key",
      description: "group record with a public key integration test",
      //number_of_children: 10,
      //hasPublicKey: true,
      tags: [],
    };

    const formData = new FormData();
    formData.append("provenanceRecord", JSON.stringify(groupPayload));
    const groupResponse = await fetch(`${api_url}/createGroup`, {
        method: "POST",
        body: formData,
    });

    const body = await groupResponse.json();
  }, 10000)

  it('Create Group succeeding when hasPublicKey is true, when number of children is 0', async () => {
    const groupPayload = {
      deviceName: "group_record_with_public_key",
      title: "group_record_with_public_key",
      description: "group record with a public key integration test",
      number_of_children: 0,
      hasPublicKey: true,
      tags: [],
    };

    const formData = new FormData();
    formData.append("provenanceRecord", JSON.stringify(groupPayload));
    const groupResponse = await fetch(`${api_url}/createGroup`, {
        method: "POST",
        body: formData,
    });

    const body = await groupResponse.json();
  }, 5000)

  it('Create Group succeeding when hasPublicKey is false, when number of children is 10', async () => {
        const groupPayload = {
      deviceName: "group_record_with_public_key",
      title: "group_record_with_public_key",
      description: "group record with a public key integration test",
      number_of_children: 10,
      hasPublicKey: false,
      tags: [],
    };

    const formData = new FormData();
    formData.append("provenanceRecord", JSON.stringify(groupPayload));
    const groupResponse = await fetch(`${api_url}/createGroup`, {
        method: "POST",
        body: formData,
    });

    const body = await groupResponse.json();
  }, 5000)

  it('Create Group succeeding when hasPublicKey is true, when number of children is 10', async () => {
        const groupPayload = {
      deviceName: "group_record_with_public_key",
      title: "group_record_with_public_key",
      description: "group record with a public key integration test",
      number_of_children: 10,
      hasPublicKey: false,
      tags: [],
    };

    const formData = new FormData();
    formData.append("provenanceRecord", JSON.stringify(groupPayload));
    const groupResponse = await fetch(`${api_url}/createGroup`, {
        method: "POST",
        body: formData,
    });

    const body = await groupResponse.json();
  }, 5000)

  it('Create Group succeeding when hasPublicKey is missing, when number of children is 10', async () => {
        const groupPayload = {
      deviceName: "group_record_with_public_key",
      title: "group_record_with_public_key",
      description: "group record with a public key integration test",
      number_of_children: 10,
      hasPublicKey: false,
      tags: [],
    };

    const formData = new FormData();
    formData.append("provenanceRecord", JSON.stringify(groupPayload));
    const groupResponse = await fetch(`${api_url}/createGroup`, {
        method: "POST",
        body: formData,
    });

    const body = await groupResponse.json();
  }, 5000)

  it('Create Group succeeding with exactly the same test as the initial failure', async () => {
    const groupPayload = {
      deviceName: "group_record_with_public_key",
      title: "group_record_with_public_key",
      description: "group record with a public key integration test",
      number_of_children: 10,
      //hasPublicKey: true,
      tags: [],
    };

    const formData = new FormData();
    formData.append("provenanceRecord", JSON.stringify(groupPayload));
    const groupResponse = await fetch(`${api_url}/createGroup`, {
        method: "POST",
        body: formData,
    });

    const body = await groupResponse.json();
  }, 10000)
  
})
*/



