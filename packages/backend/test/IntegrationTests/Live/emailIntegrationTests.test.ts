import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import * as z from "zod";

import { containerClient } from '../../../src/functions/httpTrigger'
import { subscribeToNotifications } from '../../../src/functions/emailNotificationUtils'

/* ========================= The Test ============================ */

// TODO: Test for nonexistent key, ie, getprov before

// Note: no need to delete the enclosing describe block
// Note: it("", async () => {})

const context = console
const api_url = process.env['api_url']

describe('Live integration tests for the Email Notification System', async () => {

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
})